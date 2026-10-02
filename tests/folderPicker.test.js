import test from "node:test";
import assert from "node:assert/strict";
import { buildFolderEntries } from "../src/lib/app/folderPicker.js";
import { createCaptureActions } from "../src/lib/app/captureActions.js";

test("default folder and vault root come first, keys unique", () => {
    const entries = buildFolderEntries(["Notes", "Projects/Alpha"], "Notes/");
    assert.deepEqual(
        entries.map((e) => [e.name, e.relative_path, e.folder]),
        [
            ["Notes Folder (default)", "Notes", null],
            ["Vault root", "/", ""],
            ["Notes", "Notes", "Notes"],
            ["Alpha", "Projects/Alpha", "Projects/Alpha"],
        ],
    );
    assert.equal(new Set(entries.map((e) => e.path)).size, entries.length);
});

test("no default entry when notes folder is empty", () => {
    assert.equal(buildFolderEntries([], "")[0].name, "Vault root");
});

function harness({ content, settings }) {
    const calls = { invokes: [], opened: 0, statuses: [] };
    const actions = createCaptureActions({
        invoke: async (cmd, args) => calls.invokes.push([cmd, args]),
        getContent: () => content,
        setContent: () => {},
        getIsLoading: () => false,
        setIsLoading: () => {},
        getIsOcrLoading: () => false,
        setIsOcrLoading: () => {},
        getCaptureModeActive: () => false,
        setCaptureModeActive: () => {},
        showStatus: (msg) => calls.statuses.push(msg),
        freeBlobUrls: () => {},
        resetCaptureState: () => {},
        getTextarea: () => null,
        tick: async () => {},
        getAppSettings: () => settings,
        setAppSettings: () => {},
        openFolderPicker: () => {
            calls.opened += 1;
        },
    });
    return { actions, calls };
}

test("choose-folder setting opens the picker instead of saving", async () => {
    const { actions, calls } = harness({
        content: "# T\nbody",
        settings: { new_note_choose_folder: true, new_note_title_from_heading: true },
    });
    await actions.handleSaveAsNote();
    assert.equal(calls.opened, 1);
    assert.equal(calls.invokes.length, 0);
});

test("heading-only content shows the error and does not open the picker", async () => {
    const { actions, calls } = harness({
        content: "# Only title",
        settings: { new_note_choose_folder: true, new_note_title_from_heading: true },
    });
    await actions.handleSaveAsNote();
    assert.equal(calls.opened, 0);
    assert.deepEqual(calls.statuses, ["Add some content below the title"]);
});

test("without choose-folder setting it saves directly to the default folder", async () => {
    const { actions, calls } = harness({
        content: "# T\nbody",
        settings: { new_note_choose_folder: false, new_note_title_from_heading: true },
    });
    await actions.handleSaveAsNote();
    assert.equal(calls.opened, 0);
    assert.deepEqual(calls.invokes[0], ["save_as_note", { content: "body", title: "T", folder: null }]);
});
