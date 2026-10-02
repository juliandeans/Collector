// Entries share the CommandPalette note shape ({ name, relative_path, path });
// `path` is only the list key, `folder` is what save_as_note receives
// (null = the configured Notes Folder, "" = vault root).
export function buildFolderEntries(folders = [], notesFolder = "") {
    const entries = [];
    const defaultFolder = (notesFolder ?? "").trim().replace(/\/+$/, "");

    if (defaultFolder) {
        entries.push({
            name: "Notes Folder (default)",
            relative_path: defaultFolder,
            path: ":default",
            folder: null,
        });
    }

    entries.push({ name: "Vault root", relative_path: "/", path: ":root", folder: "" });

    for (const folder of folders) {
        entries.push({
            name: folder.split("/").pop(),
            relative_path: folder,
            path: `dir:${folder}`,
            folder,
        });
    }

    return entries;
}
