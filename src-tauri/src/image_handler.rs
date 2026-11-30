use image::{DynamicImage, ImageFormat};
use serde::Serialize;
use std::fs;
use std::io::Cursor;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::capture::render_datetime_template;
use crate::log_safety::{redact_path, summarize_bytes};
use crate::settings::Settings;
use crate::vault_paths::{build_image_data_url, normalize_path};

/// Result of saving an image
#[derive(Debug)]
pub struct SavedImage {
    /// Full path where the image was saved
    #[allow(dead_code)]
    pub full_path: PathBuf,
    /// Filename only (for Markdown link)
    pub filename: String,
    /// Final file size in bytes
    #[allow(dead_code)]
    pub size_bytes: usize,
}

#[derive(Debug, Serialize)]
pub struct ProcessedImage {
    pub markdown: String,
    pub saved_path: String,
    pub filename: String,
    pub preview_data_url: String,
}

/// Serializes "pick a free name + write" so concurrent saves in the same
/// second never pick the same filename.
static IMAGE_SAVE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Save and compress an image
/// Returns the relative path for use in Markdown link
pub fn save_image(source_path: &Path, settings: &Settings) -> Result<SavedImage, String> {
    let img = image::open(source_path).map_err(|e| format!("Failed to open image: {}", e))?;

    let filename = generate_filename(&settings.image_filename);

    let output_dir = resolve_screenshot_output_dir(settings)?;

    fs::create_dir_all(&output_dir)
        .map_err(|e| format!("Failed to create screenshot directory: {}", e))?;

    // ponytail: one global lock for all image saves; per-folder locks if
    // saving ever becomes a throughput bottleneck.
    let _save_guard = IMAGE_SAVE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let output_path = unique_output_path(&output_dir, &filename);

    let final_path = compress_and_save(&img, &output_path, settings.compression_max_kb)?;
    let size_bytes = fs::metadata(&final_path)
        .map_err(|e| format!("Failed to inspect saved image: {}", e))?
        .len() as usize;
    let filename = final_path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| "Failed to determine saved image filename".to_string())?
        .to_string();

    log::info!(
        "Image saved (file={}, size={})",
        redact_path(&final_path),
        summarize_bytes(size_bytes)
    );

    Ok(SavedImage {
        full_path: final_path,
        filename,
        size_bytes,
    })
}

fn resolve_screenshot_output_dir(settings: &Settings) -> Result<PathBuf, String> {
    let vault_root = normalize_path(Path::new(&settings.vault_path))?;
    let screenshot_path = normalize_path(Path::new(&settings.screenshot_path))?;
    let output_dir = if screenshot_path.is_absolute() {
        screenshot_path
    } else {
        vault_root.join(screenshot_path)
    };
    let output_dir = normalize_path(&output_dir)?;

    if output_dir.starts_with(&vault_root) {
        Ok(output_dir)
    } else {
        Err(
            "Screenshot folder is outside the vault. Please check the screenshot folder path in Settings."
                .to_string(),
        )
    }
}

/// Compress image to target size and save
fn compress_and_save(
    img: &DynamicImage,
    output_path: &Path,
    max_size_kb: u32,
) -> Result<PathBuf, String> {
    let max_size_bytes = (max_size_kb * 1024) as usize;

    // Resize if too large (max 1920px width)
    let img = if img.width() > 1920 {
        log::info!(
            "Resizing image from {}x{} to max 1920px width",
            img.width(),
            img.height()
        );
        let ratio = 1920.0 / img.width() as f32;
        let new_height = (img.height() as f32 * ratio) as u32;
        img.resize(1920, new_height, image::imageops::FilterType::Lanczos3)
    } else {
        img.clone()
    };

    // Determine output format based on extension
    let extension = output_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_lowercase();

    // For PNG files, try to save directly first
    if extension == "png" {
        let mut buffer = Vec::new();
        img.write_to(&mut Cursor::new(&mut buffer), ImageFormat::Png)
            .map_err(|e| format!("Failed to encode PNG: {}", e))?;

        // If PNG is small enough, save it
        if buffer.len() <= max_size_bytes {
            fs::write(output_path, &buffer).map_err(|e| format!("Failed to write image: {}", e))?;
            return Ok(output_path.to_path_buf());
        }
        // Otherwise, fall through to JPEG compression
    }

    // JPEG compression with quality reduction loop
    let mut quality = 85u8;
    loop {
        let mut buffer = Vec::new();

        // Convert to RGB for JPEG (remove alpha channel)
        let rgb_img = img.to_rgb8();
        let dynamic_img = DynamicImage::ImageRgb8(rgb_img);

        // Create JPEG encoder with current quality
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buffer, quality);

        encoder
            .encode_image(&dynamic_img)
            .map_err(|e| format!("Failed to encode JPEG: {}", e))?;

        log::debug!(
            "Compressed to {}KB at quality {}",
            buffer.len() / 1024,
            quality
        );

        // Check if we've reached target size or minimum quality
        if buffer.len() <= max_size_bytes || quality < 30 {
            // Change extension to .jpg since we're saving as JPEG
            let jpg_path = output_path.with_extension("jpg");

            fs::write(&jpg_path, &buffer).map_err(|e| format!("Failed to write image: {}", e))?;

            return Ok(jpg_path);
        }

        // Reduce quality for next iteration
        quality = quality.saturating_sub(5);
    }
}

/// Returns `dir/filename`, or `dir/<stem>-N.<ext>` with the smallest N >= 1
/// when that name is taken. A name counts as taken if `<stem>.<ext>` or
/// `<stem>.jpg` exists, because compress_and_save may switch to JPEG.
pub(crate) fn unique_output_path(dir: &Path, filename: &str) -> PathBuf {
    let path = Path::new(filename);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("image")
        .to_string();
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("jpg")
        .to_string();
    let is_taken = |candidate_stem: &str| {
        dir.join(format!("{}.{}", candidate_stem, ext)).exists()
            || dir.join(format!("{}.jpg", candidate_stem)).exists()
    };
    if !is_taken(&stem) {
        return dir.join(format!("{}.{}", stem, ext));
    }
    let mut n: u32 = 1;
    loop {
        let candidate = format!("{}-{}", stem, n);
        if !is_taken(&candidate) {
            return dir.join(format!("{}.{}", candidate, ext));
        }
        n += 1;
    }
}

/// Generate filename from template
/// Supports the same date/time tokens as note filename templates.
fn generate_filename(template: &str) -> String {
    let filename = render_datetime_template(template);

    // Add extension if not present
    if !filename.contains('.') {
        format!("{}.jpg", filename)
    } else {
        filename
    }
}

/// Get supported image extensions
pub fn is_supported_image(path: &Path) -> bool {
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase());

    matches!(
        extension.as_deref(),
        Some("png" | "jpg" | "jpeg" | "webp" | "gif")
    )
}

/// Process a dropped file
/// Returns the markdown link to insert
/// Process a dropped file
/// Returns the markdown link to insert
pub fn process_dropped_file(
    file_path: &str,
    settings: &Settings,
) -> Result<ProcessedImage, String> {
    let source_path = Path::new(file_path);

    // Check if it's a supported image
    if !is_supported_image(source_path) {
        return Err("Unsupported file type. Supported: PNG, JPG, JPEG, WebP, GIF".to_string());
    }

    // Save and compress the image (KEIN vault_path mehr!)
    let saved = save_image(source_path, settings)?;

    // Generate Obsidian wikilink
    // Format: ![[filename.jpg]]
    let markdown_link = build_markdown_link(&saved.filename, settings);
    let preview_data_url = build_image_data_url(&saved.full_path).unwrap_or_default();
    Ok(ProcessedImage {
        markdown: markdown_link,
        saved_path: saved.full_path.to_string_lossy().to_string(),
        filename: saved.filename,
        preview_data_url,
    })
}

/// Process a dropped file from bytes (when file.path is not available)
/// Saves bytes to temp file first, then processes it
pub fn process_dropped_file_from_bytes(
    bytes: Vec<u8>,
    original_filename: &str,
    settings: &Settings,
) -> Result<ProcessedImage, String> {
    let temp_dir = std::env::temp_dir();
    let temp_path = temp_dir.join(build_temp_import_name(original_filename));

    let mut file =
        fs::File::create(&temp_path).map_err(|e| format!("Failed to create temp file: {}", e))?;
    file.write_all(&bytes)
        .map_err(|e| format!("Failed to write temp file: {}", e))?;
    drop(file);

    let source_path = Path::new(&temp_path);
    if !is_supported_image(source_path) {
        let _ = fs::remove_file(&temp_path);
        return Err("Unsupported file type. Supported: PNG, JPG, JPEG, WebP, GIF".to_string());
    }

    let saved = save_image(source_path, settings);
    let _ = fs::remove_file(&temp_path);
    let saved = saved?;

    let markdown_link = build_markdown_link(&saved.filename, settings);
    let preview_data_url = build_image_data_url(&saved.full_path).unwrap_or_default();
    Ok(ProcessedImage {
        markdown: markdown_link,
        saved_path: saved.full_path.to_string_lossy().to_string(),
        filename: saved.filename,
        preview_data_url,
    })
}

fn build_markdown_link(filename: &str, settings: &Settings) -> String {
    let width = settings.default_image_width.trim();
    if width.is_empty() {
        format!("![[{}]]", filename)
    } else {
        format!("![[{}|{}]]", filename, width)
    }
}

fn build_temp_import_name(original_filename: &str) -> String {
    let basename = Path::new(original_filename)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.trim().is_empty())
        .unwrap_or("clipboard-image.png");
    let unique_suffix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or(0);

    format!("tauri_drop_{}_{}", unique_suffix, basename)
}

/// Get the Obsidian vault path from settings
/// Tries common vault locations on macOS
#[allow(dead_code)]
pub fn find_vault_path(vault_name: &str) -> Result<PathBuf, String> {
    // Common Obsidian vault locations on macOS
    let home = dirs::home_dir().ok_or_else(|| "Could not find home directory".to_string())?;

    let possible_locations = vec![
        home.join("Documents").join(vault_name),
        home.join("Documents").join("Obsidian").join(vault_name),
        home.join(vault_name),
        home.join("Obsidian").join(vault_name),
        home.join("Library")
            .join("Mobile Documents")
            .join("iCloud~md~obsidian")
            .join("Documents")
            .join(vault_name),
    ];

    for path in possible_locations {
        if path.exists() && path.is_dir() {
            // Check if it's an Obsidian vault (has .obsidian folder)
            if path.join(".obsidian").exists() {
                log::info!("Found vault at: {}", redact_path(&path));
                return Ok(path);
            }
        }
    }

    // If not found, return the default location (user can configure)
    let default_path = home.join("Documents").join(vault_name);
    log::warn!(
        "Vault not found, using default path: {}",
        redact_path(&default_path)
    );
    Ok(default_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_generate_filename() {
        let filename = generate_filename("screenshot-YYYY-MM-DD-HHmmss");
        assert!(filename.contains("-"));
        assert!(filename.ends_with(".jpg"));
    }

    #[test]
    fn test_is_supported_image() {
        assert!(is_supported_image(Path::new("test.png")));
        assert!(is_supported_image(Path::new("test.jpg")));
        assert!(is_supported_image(Path::new("test.JPEG")));
        assert!(!is_supported_image(Path::new("test.pdf")));
        assert!(!is_supported_image(Path::new("test.txt")));
    }

    fn temp_dir_for(name: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("collector-unique-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn unique_output_path_keeps_free_name() {
        let dir = temp_dir_for("free");
        assert_eq!(unique_output_path(&dir, "shot.jpg"), dir.join("shot.jpg"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn unique_output_path_adds_suffix_when_taken() {
        let dir = temp_dir_for("taken");
        std::fs::write(dir.join("shot.jpg"), b"x").unwrap();
        std::fs::write(dir.join("shot-1.jpg"), b"x").unwrap();
        assert_eq!(unique_output_path(&dir, "shot.jpg"), dir.join("shot-2.jpg"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn unique_output_path_treats_jpg_fallback_as_taken() {
        // compress_and_save may turn "shot.png" into "shot.jpg"
        let dir = temp_dir_for("fallback");
        std::fs::write(dir.join("shot.jpg"), b"x").unwrap();
        assert_eq!(unique_output_path(&dir, "shot.png"), dir.join("shot-1.png"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
