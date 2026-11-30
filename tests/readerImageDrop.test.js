import test from "node:test";
import assert from "node:assert/strict";
import { createReaderOcr } from "../src/lib/reader/readerOcr.js";

function setup({ modifiers = {}, activeNote = "Notes/a.md", noteAfterSave = null, saveFails = [] } = {}) {
    const calls = { save: [], insert: [], status: [], target: [] };
    let currentNote = activeNote;
    const invoke = async (cmd, args) => {
        if (cmd === "get_modifier_flags") {
            return { alt: false, shift: false, ctrl: false, meta: false, ...modifiers };
        }
        if (cmd === "save_image") {
            calls.save.push(args.filePath);
            // Simulates the user switching notes while the image is saving.
            if (noteAfterSave !== null) currentNote = noteAfterSave;
            if (saveFails.includes(args.filePath)) throw new Error("disk full");
            const name = args.filePath.split("/").pop().replace(/\.\w+$/, ".jpg");
            return {
                markdown: `![[${name}]]`,
                saved_path: `/vault/att/${name}`,
                filename: name,
                preview_data_url: `data:image/jpeg;base64,${name}`,
            };
        }
        if (cmd === "ocr_image_file") return { text: "ocr text" };
        throw new Error(`unexpected ${cmd}`);
    };
    const editor = {
        captureDropTarget(x, y) {
            calls.target.push([x, y]);
            return { blockEl: "BLOCK" };
        },
        insertImageBlocks(images, target) {
            calls.insert.push({ images, target });
            return true;
        },
        insertPlainText() {
            return true;
        },
    };
    const ocr = createReaderOcr({
        invoke,
        getAppSettings: () => ({ ocr_drag_modifier: "Option" }),
        getEditorComponent: () => editor,
        getActiveNotePath: () => currentNote,
        showStatus: (msg) => calls.status.push(msg),
        setIsDragging: () => {},
        setIsOcrLoading: () => {},
        getIsOcrLoading: () => false,
    });
    const drop = (paths, position = { x: 120, y: 340 }) =>
        ocr.handleDragDropEvent({ payload: { type: "drop", paths, position } });
    return { calls, drop };
}

test("drop without modifier saves images and inserts them at the drop point", async () => {
    const { calls, drop } = setup();
    await drop(["/tmp/a.png", "/tmp/doc.pdf", "/tmp/b.JPG"]);
    assert.deepEqual(calls.save, ["/tmp/a.png", "/tmp/b.JPG"]);
    assert.deepEqual(calls.target, [[120, 340]]);
    assert.equal(calls.insert.length, 1);
    assert.deepEqual(calls.insert[0].images, [
        { markdown: "![[a.jpg]]", filename: "a.jpg", previewDataUrl: "data:image/jpeg;base64,a.jpg" },
        { markdown: "![[b.jpg]]", filename: "b.jpg", previewDataUrl: "data:image/jpeg;base64,b.jpg" },
    ]);
    assert.deepEqual(calls.insert[0].target, { blockEl: "BLOCK" });
    assert.deepEqual(calls.status, ["2 images inserted"]);
});

test("single image reports singular message", async () => {
    const { calls, drop } = setup();
    await drop(["/tmp/a.webp"]);
    assert.deepEqual(calls.status, ["Image inserted"]);
});

test("no supported image saves nothing", async () => {
    const { calls, drop } = setup();
    await drop(["/tmp/doc.pdf", "/tmp/scan.heic"]);
    assert.deepEqual(calls.save, []);
    assert.deepEqual(calls.status, ["No supported image files found"]);
});

test("no open note saves nothing", async () => {
    const { calls, drop } = setup({ activeNote: null });
    await drop(["/tmp/a.png"]);
    assert.deepEqual(calls.save, []);
    assert.deepEqual(calls.insert, []);
    assert.deepEqual(calls.status, ["Open a note to insert images"]);
});

test("note switched while saving does not insert", async () => {
    const { calls, drop } = setup({ noteAfterSave: "Notes/b.md" });
    await drop(["/tmp/a.png"]);
    assert.deepEqual(calls.save, ["/tmp/a.png"]);
    assert.deepEqual(calls.insert, []);
    assert.deepEqual(calls.status, ["Image saved, but the note changed – not inserted"]);
});

test("partial failure inserts the rest and counts failures", async () => {
    const { calls, drop } = setup({ saveFails: ["/tmp/b.png"] });
    await drop(["/tmp/a.png", "/tmp/b.png"]);
    assert.equal(calls.insert[0].images.length, 1);
    assert.deepEqual(calls.status, ["Image inserted (1 failed)"]);
});

test("all saves failing inserts nothing", async () => {
    const { calls, drop } = setup({ saveFails: ["/tmp/a.png"] });
    await drop(["/tmp/a.png"]);
    assert.deepEqual(calls.insert, []);
    assert.deepEqual(calls.status, ["Failed to insert images"]);
});

test("drop with OCR modifier keeps the OCR path", async () => {
    const { calls, drop } = setup({ modifiers: { alt: true } });
    await drop(["/tmp/a.png"]);
    assert.deepEqual(calls.save, []);
    assert.deepEqual(calls.insert, []);
    assert.deepEqual(calls.status, ["Extracting text…", "Text extracted"]);
});
