import test from "node:test";
import assert from "node:assert/strict";
import {
    buildInitialAppSettings,
    applySettingsUpdate,
} from "../src/lib/app/settingsBridge.js";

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
