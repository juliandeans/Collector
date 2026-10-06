<script>
    import { tick } from "svelte";
    import Section from "./Section.svelte";
    import Checkbox from "./Checkbox.svelte";
    import FieldIssue from "./FieldIssue.svelte";
    import {
        getReaderIconComponent,
        readerIconOptions,
    } from "../reader-icons.js";
    import { normalizePinnedNotes } from "./pinned-notes.js";
    import { filterPaletteNotes } from "../reader/paletteLogic.js";

    let {
        settings = $bindable(),
        validation = {},
        onChange = () => {},
        vaultNotes = []
    } = $props();

    let notePickerOpen = $state(false);
    let pickerQuery = $state("");
    let pickerIndex = $state(0);
    let pickerInputRef = $state();

    function getFilename(path) {
        return (
            path.replace(/\\/g, "/").split("/").pop()?.replace(/\.md$/i, "") ||
            path
        );
    }

    let pickerResultsRef = $state();

    let filteredPickerNotes = $derived(filterPaletteNotes(vaultNotes, pickerQuery, 20));

    function ensurePickerItemVisible() {
        if (!pickerResultsRef) return;
        const active = pickerResultsRef.querySelector(".picker-item.selected");
        if (!active) return;

        const itemTop = active.offsetTop;
        const itemBottom = itemTop + active.offsetHeight;
        const viewTop = pickerResultsRef.scrollTop;
        const viewBottom = viewTop + pickerResultsRef.clientHeight;

        if (itemTop < viewTop) {
            pickerResultsRef.scrollTop = itemTop;
        } else if (itemBottom > viewBottom) {
            pickerResultsRef.scrollTop = itemBottom - pickerResultsRef.clientHeight;
        }
    }

    $effect.pre(() => {
        if (notePickerOpen && filteredPickerNotes.length > 0 && pickerIndex >= 0) {
            void tick().then(ensurePickerItemVisible);
        }
    });

    function openNotePicker() {
        pickerQuery = "";
        pickerIndex = 0;
        notePickerOpen = true;
    }

    $effect.pre(() => {
        if (notePickerOpen) {
            void tick().then(() => pickerInputRef?.focus());
        }
    });

    function closeNotePicker() {
        notePickerOpen = false;
        pickerInputRef?.blur();
    }

    function pickNote(note) {
        const existing = normalizePinnedNotes(settings.pinned_notes);
        const existingByPath = new Set(existing.map((n) => n.path));

        if (!existingByPath.has(note.relative_path)) {
            settings.pinned_notes = [
                ...existing,
                { path: note.relative_path, label: getFilename(note.relative_path), icon: "" },
            ];
            settings = { ...settings };
            onChange();
        }

        closeNotePicker();
    }

    function handlePickerKeydown(event) {
        if (event.key === "ArrowDown") {
            event.preventDefault();
            pickerIndex = Math.min(pickerIndex + 1, filteredPickerNotes.length - 1);
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            pickerIndex = Math.max(pickerIndex - 1, 0);
        } else if (event.key === "Enter") {
            event.preventDefault();
            const note = filteredPickerNotes[pickerIndex];
            if (note) pickNote(note);
        } else if (event.key === "Escape") {
            event.preventDefault();
            closeNotePicker();
        }
    }

    function removePinnedNote(pathToRemove) {
        settings.pinned_notes = normalizePinnedNotes(settings.pinned_notes).filter(
            (note) => note.path !== pathToRemove,
        );
        settings = { ...settings };
        onChange();
    }

    function movePinnedNote(index, offset) {
        const notes = normalizePinnedNotes(settings.pinned_notes);
        const targetIndex = index + offset;
        if (targetIndex < 0 || targetIndex >= notes.length) return;

        const next = [...notes];
        [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
        settings.pinned_notes = next;
        settings = { ...settings };
        onChange();
    }

    function updatePinnedNote(pathToUpdate, field, value) {
        settings.pinned_notes = normalizePinnedNotes(settings.pinned_notes).map(
            (note) =>
                note.path === pathToUpdate
                    ? {
                          ...note,
                          [field]: value,
                      }
                    : note,
        );
        settings = { ...settings };
        onChange();
    }
</script>

<div class="settings-panel">
    <Section title="Window Size">
        <div class="field-row">
            <div class="field">
                <label for="reader_width">Width (px)</label>
                <input
                    type="number"
                    id="reader_width"
                    bind:value={settings.reader_width}
                    min="200"
                    max="800"
                    disabled={settings.remember_reader_geometry}
                />
                <FieldIssue issue={validation.reader_width} />
            </div>
            <div class="field">
                <label for="reader_height">Height (px)</label>
                <input
                    type="number"
                    id="reader_height"
                    bind:value={settings.reader_height}
                    min="200"
                    max="1200"
                    disabled={settings.remember_reader_geometry}
                />
                <FieldIssue issue={validation.reader_height} />
            </div>
        </div>
        <div class="field">
            <Checkbox bind:checked={settings.remember_reader_geometry}>
                Remember size and position
            </Checkbox>
            <small>
                Uses wherever you last moved/resized the reader window
                instead of the values above.
            </small>
        </div>
    </Section>

    <Section title="Pinned Notes">
        <div class="field">
            <Checkbox bind:checked={settings.reader_show_daily_note}>
                Show Daily Note
            </Checkbox>
            <small>Uncheck to hide the daily note tab in the reader window.</small>
        </div>
        {#if normalizePinnedNotes(settings.pinned_notes).length > 0}
            <div class="note-list">
                {#each normalizePinnedNotes(settings.pinned_notes) as note, index}
                    <div class="note-list-item">
                        <div class="note-list-copy">
                            <div class="note-list-editors">
                                <input
                                    class="pinned-note-label"
                                    type="text"
                                    value={note.label}
                                    placeholder={getFilename(note.path)}
                                    oninput={(event) =>
                                        updatePinnedNote(
                                            note.path,
                                            "label",
                                            event.currentTarget.value,
                                        )}
                                />
                            </div>
                            <div class="pinned-note-icons">
                                {#each readerIconOptions as iconOption}
                                    <button
                                        class="icon-choice"
                                        class:selected={note.icon === iconOption.id}
                                        type="button"
                                        title={iconOption.label}
                                        aria-label={iconOption.label}
                                        onclick={() =>
                                            updatePinnedNote(
                                                note.path,
                                                "icon",
                                                iconOption.id,
                                            )}
                                    >
                                        {#if iconOption.component}
                                            {@const SvelteComponent = getReaderIconComponent(
                                                    iconOption.id,
                                                )}
                                            <SvelteComponent
                                                size={14}
                                                strokeWidth={1.9}
                                            />
                                        {:else}
                                            <span class="icon-choice-none">-</span>
                                        {/if}
                                    </button>
                                {/each}
                            </div>
                            <small>{note.path}</small>
                        </div>
                        <div class="pinned-note-actions">
                            <div class="pinned-note-reorder">
                                <button
                                    class="pinned-reorder-button"
                                    type="button"
                                    title="Move note up"
                                    aria-label="Move note up"
                                    disabled={index === 0}
                                    onclick={() => movePinnedNote(index, -1)}
                                >
                                    ↑
                                </button>
                                <button
                                    class="pinned-reorder-button"
                                    type="button"
                                    title="Move note down"
                                    aria-label="Move note down"
                                    disabled={
                                        index ===
                                        normalizePinnedNotes(settings.pinned_notes).length - 1
                                    }
                                    onclick={() => movePinnedNote(index, 1)}
                                >
                                    ↓
                                </button>
                            </div>
                            <button
                                class="remove-note"
                                type="button"
                                onclick={() => removePinnedNote(note.path)}
                            >
                                ✕
                            </button>
                        </div>
                    </div>
                {/each}
            </div>
        {:else}
            <div class="empty-note-list">No pinned notes selected.</div>
        {/if}

        <small>
            Optional icon and label only affect the reader tab display, not the
            actual Markdown file.
        </small>
        <FieldIssue issue={validation.pinned_notes} />
        <button class="secondary" type="button" onclick={openNotePicker}
            >+ Add Note</button
        >
    </Section>

    {#if notePickerOpen}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="picker-backdrop" onclick={closeNotePicker}>
            <div
                class="picker-panel"
                role="dialog"
                aria-modal="true"
                tabindex="-1"
                onclick={(event) => event.stopPropagation()}
                onkeydown={handlePickerKeydown}
            >
                <input
                    bind:this={pickerInputRef}
                    bind:value={pickerQuery}
                    class="picker-input"
                    placeholder="Search vault notes..."
                    spellcheck="false"
                    oninput={() => {
                        pickerIndex = 0;
                    }}
                    onkeydown={handlePickerKeydown}
                />
                <div class="picker-results" bind:this={pickerResultsRef}>
                    {#if filteredPickerNotes.length === 0}
                        <div class="picker-empty">No matching notes</div>
                    {:else}
                        {#each filteredPickerNotes as note, idx}
                            <button
                                class="picker-item"
                                class:selected={idx === pickerIndex}
                                type="button"
                                onclick={() => pickNote(note)}
                                onpointermove={() => {
                                    pickerIndex = idx;
                                }}
                            >
                                <span class="picker-name">{note.name}</span>
                                <span class="picker-path">{note.relative_path}</span>
                            </button>
                        {/each}
                    {/if}
                </div>
            </div>
        </div>
    {/if}

    <Section title="Content Filters">
        <div class="field">
            <Checkbox bind:checked={settings.reader_hide_frontmatter}>
                Hide YAML Frontmatter
            </Checkbox>
            <small>Hides the --- metadata block at the top of notes</small>
        </div>

        <div class="field">
            <Checkbox bind:checked={settings.reader_hide_dataview}>
                Hide Code Blocks (Dataview, JS, etc.)
            </Checkbox>
            <small>Hides all ```language ... ``` code blocks</small>
        </div>

        <div class="field">
            <Checkbox bind:checked={settings.reader_hide_obsidian_comments}>
                Hide Obsidian Comments
            </Checkbox>
            <small>Hides %% ... %% comment blocks</small>
        </div>

        <div class="field">
            <Checkbox bind:checked={settings.reader_hide_inline_fields}>
                Hide Inline Fields (Dataview)
            </Checkbox>
            <small>Hides key:: value fields from note text</small>
        </div>

        <div class="field">
            <Checkbox bind:checked={settings.reader_hide_html}>
                Hide HTML Blocks
            </Checkbox>
            <small>Hides raw &lt;div&gt;, &lt;span&gt; and other HTML tags</small>
        </div>

        <div class="field">
            <Checkbox bind:checked={settings.reader_hide_callouts}>
                Hide Callouts
            </Checkbox>
        </div>
    </Section>
</div>

<style>
    .field-row {
        display: flex;
        gap: var(--space-12);
    }

    .field-row .field {
        flex: 1;
    }

    .note-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
        margin: var(--space-10) 0 var(--space-12);
    }

    .note-list-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-10) var(--space-12);
        border-radius: 10px;
        background: rgba(128, 128, 128, 0.06);
        border: 1px solid var(--settings-border, rgba(0, 0, 0, 0.06));
    }

    .note-list-copy {
        min-width: 0;
    }

    .note-list-editors {
        display: block;
    }

    .pinned-note-label {
        width: 100%;
        font-weight: 600;
    }

    .pinned-note-icons {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-6);
        margin-top: var(--space-8);
    }

    .icon-choice {
        width: 30px;
        height: 30px;
        padding: 0;
        border-radius: 8px;
        border: 1px solid var(--settings-border, rgba(0, 0, 0, 0.08));
        background: var(--settings-surface, rgba(255, 255, 255, 0.72));
        color: var(--settings-text-secondary, #6b7280);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: none;
    }

    .icon-choice:hover {
        color: var(--settings-nav-text, #374151);
        border-color: rgba(139, 92, 246, 0.22);
        background: rgba(139, 92, 246, 0.08);
        transform: none;
    }

    .icon-choice.selected {
        color: var(--settings-accent, #7c3aed);
        border-color: rgba(124, 58, 237, 0.28);
        background: rgba(139, 92, 246, 0.14);
    }

    .icon-choice-none {
        font-size: var(--font-size-lg);
        line-height: 1;
    }

    .note-list-copy small {
        display: block;
        margin-top: 3px;
        color: var(--settings-text-secondary, #6b7280);
        overflow-wrap: anywhere;
    }

    .empty-note-list {
        margin: var(--space-10) 0 var(--space-12);
        padding: var(--space-12);
        border-radius: 10px;
        background: rgba(128, 128, 128, 0.06);
        border: 1px dashed var(--settings-border, rgba(0, 0, 0, 0.08));
        color: var(--settings-text-secondary, #6b7280);
        font-size: var(--font-size-md);
    }

    .pinned-note-actions {
        display: flex;
        align-items: center;
        gap: var(--space-4);
        flex-shrink: 0;
    }

    .pinned-note-reorder {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
    }

    .pinned-reorder-button {
        width: 22px;
        height: 15px;
        padding: 0;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: var(--settings-section-title, #9ca3af);
        font-size: var(--font-size-sm);
        line-height: 1;
        cursor: pointer;
        transition:
            background 0.2s ease,
            color 0.2s ease;
    }

    .pinned-reorder-button:hover:not(:disabled) {
        background: rgba(139, 92, 246, 0.1);
        color: var(--settings-accent, #7c3aed);
    }

    .pinned-reorder-button:disabled {
        opacity: 0.3;
        cursor: default;
    }

    .remove-note {
        flex-shrink: 0;
        width: 28px;
        height: 28px;
        border: none;
        border-radius: 8px;
        background: transparent;
        color: var(--settings-section-title, #9ca3af);
        cursor: pointer;
        transition:
            background 0.2s ease,
            color 0.2s ease;
    }

    .remove-note:hover {
        background: rgba(239, 68, 68, 0.1);
        color: var(--color-danger-text);
    }

    @media (max-width: 860px) {
        .field-row {
            flex-direction: column;
            gap: 0;
        }
    }

    .picker-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1000;
        background: rgba(0, 0, 0, 0.22);
        display: flex;
        align-items: flex-start;
        justify-content: center;
        padding-top: 60px;
    }

    .picker-panel {
        width: min(calc(100% - 28px), 480px);
        max-height: 420px;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        border-radius: 12px;
        background: var(--settings-bg, #f2f2f2);
        border: 1px solid var(--settings-border, rgba(0, 0, 0, 0.08));
        box-shadow: var(--overlay-shadow);
    }

    .picker-input {
        width: 100%;
        padding: var(--space-12) var(--space-14);
        border: 0;
        border-bottom: 1px solid var(--settings-border, rgba(0, 0, 0, 0.08));
        background: transparent;
        color: var(--settings-text, inherit);
        font: inherit;
        font-size: var(--font-size-lg);
        outline: none;
        box-sizing: border-box;
    }

    .picker-input::placeholder {
        color: var(--settings-text-secondary, #6b7280);
    }

    .picker-results {
        flex: 1;
        overflow-y: auto;
        max-height: 360px;
    }

    .picker-item {
        border: 0;
        border-bottom: 1px solid var(--settings-border, rgba(0, 0, 0, 0.06));
        background: transparent;
        color: var(--settings-text, inherit);
        font: inherit;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        width: 100%;
        padding: var(--space-8) var(--space-14);
        cursor: pointer;
        text-align: left;
        transition: background 0.1s ease;
    }

    .picker-item:last-child {
        border-bottom: 0;
    }

    .picker-item.selected,
    .picker-item:hover {
        background: color-mix(in srgb, var(--settings-accent, #8b5cf6) 14%, transparent);
    }

    .picker-name {
        font-weight: 500;
        font-size: var(--font-size-base);
    }

    .picker-path {
        font-size: var(--font-size-sm);
        color: var(--settings-text-secondary, #6b7280);
    }

    .picker-empty {
        padding: 18px var(--space-14);
        color: var(--settings-text-secondary, #6b7280);
        text-align: center;
        font-size: var(--font-size-base);
    }

    .picker-results::-webkit-scrollbar {
        width: 6px;
    }

    .picker-results::-webkit-scrollbar-track {
        background: transparent;
    }

    .picker-results::-webkit-scrollbar-thumb {
        background: rgba(0, 0, 0, 0.12);
        border-radius: 3px;
    }
</style>
