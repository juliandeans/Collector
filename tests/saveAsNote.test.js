import test from "node:test";
import assert from "node:assert/strict";
import {
    buildInitialAppSettings,
    applySettingsUpdate,
} from "../src/lib/app/settingsBridge.js";
import {
    prepareNewNote,
    saveAsNoteAction,
} from "../src/lib/capture/capture-actions.js";

test("new note settings reach the capture window", () => {
    const initial = buildInitialAppSettings({
        notes_folder: "Inbox",
        new_note_title_from_heading: false,
        new_note_choose_folder: true,
    });
    assert.equal(initial.notes_folder, "Inbox");
    assert.equal(initial.new_note_title_from_heading, false);
    assert.equal(initial.new_note_choose_folder, true);

    const defaults = buildInitialAppSettings({});
    assert.equal(defaults.notes_folder, "Notes");
    assert.equal(defaults.new_note_title_from_heading, true);
    assert.equal(defaults.new_note_choose_folder, false);

    const updated = applySettingsUpdate(initial, {
        notes_folder: "Other",
        new_note_title_from_heading: true,
        new_note_choose_folder: false,
    });
    assert.equal(updated.notes_folder, "Other");
    assert.equal(updated.new_note_title_from_heading, true);
    assert.equal(updated.new_note_choose_folder, false);
});

test("heading becomes title when enabled", () => {
    assert.deepEqual(prepareNewNote("# Groceries\n\n- milk", true), {
        title: "Groceries",
        body: "- milk",
        error: null,
    });
});

test("heading stays in body when disabled", () => {
    assert.deepEqual(prepareNewNote("# Groceries\n- milk", false), {
        title: null,
        body: "# Groceries\n- milk",
        error: null,
    });
});

test("heading without content is an error", () => {
    assert.equal(prepareNewNote("# Only title", true).error, "Add some content below the title");
});

test("hashtag without space is not a heading", () => {
    assert.equal(prepareNewNote("#tag text", true).title, null);
});

test("saveAsNoteAction passes folder and title to the backend", async () => {
    const calls = [];
    await saveAsNoteAction({
        content: "# T\nbody",
        useHeadingAsTitle: true,
        folder: "Projects",
        invoke: async (cmd, args) => calls.push([cmd, args]),
        showStatus: () => {},
        freeBlobUrls: () => {},
        resetCaptureState: () => {},
        deferHideCapture: () => {},
        setLoading: () => {},
    });
    assert.deepEqual(calls[0], ["save_as_note", { content: "body", title: "T", folder: "Projects" }]);
});

