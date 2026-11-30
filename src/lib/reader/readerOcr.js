import {
  ocrClipboardImage,
  ocrFilePath,
  getModifierFlags,
  isOcrModifierActive,
  normalizeOcrError,
} from "../ocr/ocrClient.js";
import { isSupportedImage } from "../utils.js";

function insertedMessage(count, failed) {
  const base = count === 1 ? "Image inserted" : `${count} images inserted`;
  return failed > 0 ? `${base} (${failed} failed)` : base;
}

const SUPPORTED_EXTS = [
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "tiff",
  "tif",
  "bmp",
  "heic",
  "heif",
];

export function createReaderOcr({
  invoke,
  getAppSettings,
  getEditorComponent,
  getActiveNotePath,
  showStatus,
  setIsDragging,
  setIsOcrLoading,
  getIsOcrLoading,
}) {
  async function handleOcrClipboard() {
    if (getIsOcrLoading()) return;
    setIsOcrLoading(true);
    showStatus("Extracting text…", "info", 1500);
    try {
      const result = await ocrClipboardImage({ invoke });
      if (!result?.text) {
        showStatus("No text recognized", "error", 2400);
        return;
      }
      const success = getEditorComponent()?.insertPlainText(result.text);
      if (success) {
        showStatus("Text extracted", "success", 1500);
      } else {
        showStatus("Failed to insert text", "error", 2400);
      }
    } catch (err) {
      showStatus(normalizeOcrError(err), "error", 2400);
    } finally {
      setIsOcrLoading(false);
    }
  }

  async function insertDroppedImages(paths, position) {
    const imagePaths = paths.filter((path) => isSupportedImage(path));
    if (imagePaths.length === 0) {
      showStatus("No supported image files found", "error", 2400);
      return;
    }

    const notePath = getActiveNotePath?.() ?? null;
    if (!notePath) {
      showStatus("Open a note to insert images", "error", 2400);
      return;
    }

    // Capture the target before any await: the user may scroll or switch
    // notes while images are being saved. wry reports window points on
    // macOS, so the position is used as-is (no devicePixelRatio division).
    const editor = getEditorComponent();
    const target = editor?.captureDropTarget?.(position?.x ?? 0, position?.y ?? 0) ?? {
      blockEl: null,
    };

    const images = [];
    let failed = 0;
    for (const filePath of imagePaths) {
      try {
        const result = await invoke("save_image", { filePath });
        images.push({
          markdown: result.markdown,
          filename: result.filename,
          previewDataUrl: result.preview_data_url ?? "",
        });
      } catch {
        failed++;
      }
    }

    if (images.length === 0) {
      showStatus("Failed to insert images", "error", 2400);
      return;
    }

    if ((getActiveNotePath?.() ?? null) !== notePath) {
      showStatus(
        images.length === 1
          ? "Image saved, but the note changed – not inserted"
          : "Images saved, but the note changed – not inserted",
        "error",
        3200,
      );
      return;
    }

    const inserted = getEditorComponent()?.insertImageBlocks?.(images, target);
    if (inserted) {
      showStatus(insertedMessage(images.length, failed), "success", 1500);
    } else {
      showStatus("Failed to insert images", "error", 2400);
    }
  }

  async function handleDragDropEvent(event) {
    const payload = event?.payload;
    if (!payload) return;

    if (payload.type === "enter" || payload.type === "over") {
      setIsDragging(true);
      return;
    }

    if (payload.type === "leave") {
      setIsDragging(false);
      return;
    }

    if (payload.type === "drop") {
      setIsDragging(false);
      const paths = payload.paths;
      if (!Array.isArray(paths) || paths.length === 0) return;

      const modifierFlags = await getModifierFlags({ invoke });
      const appSettings = getAppSettings();
      const isOcr = isOcrModifierActive(modifierFlags, appSettings?.ocr_drag_modifier);

      if (!isOcr) {
        await insertDroppedImages(paths, payload.position);
        return;
      }

      if (getIsOcrLoading()) return;

      const imagePaths = paths.filter((path) => {
        const ext = path.split(".").pop()?.toLowerCase();
        return SUPPORTED_EXTS.includes(ext);
      });

      if (imagePaths.length === 0) {
        showStatus("No supported image files found", "error", 2400);
        return;
      }

      setIsOcrLoading(true);
      try {
        showStatus("Extracting text…", "info", 1500);
        const ocrTexts = [];
        let failedCount = 0;
        for (const filePath of imagePaths) {
          try {
            const res = await ocrFilePath(filePath, { invoke });
            if (res?.text) {
              ocrTexts.push(res.text);
            } else {
              failedCount++;
            }
          } catch {
            failedCount++;
          }
        }
        if (ocrTexts.length === 0) {
          showStatus("No text recognized", "error", 2400);
          return;
        }
        const combinedText = ocrTexts.join("\n\n");
        const success = getEditorComponent()?.insertPlainText(combinedText);
        if (success) {
          showStatus(
            failedCount > 0
              ? `Text extracted (${failedCount} image${failedCount > 1 ? "s" : ""} failed)`
              : "Text extracted",
            "success",
            1500,
          );
        } else {
          showStatus("Failed to insert text", "error", 2400);
        }
      } finally {
        setIsOcrLoading(false);
      }
    }
  }

  return {
    handleOcrClipboard,
    handleDragDropEvent,
  };
}
