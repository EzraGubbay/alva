//! Reading and writing documents, and the few other things a document may reach on disk: the Markdown files it
//! links to and the images it shows.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use base64::Engine;
use serde::{Deserialize, Serialize};

const BOM: &[u8] = b"\xEF\xBB\xBF";
const IMAGE_LIMIT: u64 = 40 * 1024 * 1024;

/// A file as the page receives it. `text` keeps the file's own line endings; the byte-order mark is taken off and
/// remembered, so saving can put it back.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    pub path: String,
    pub text: String,
    pub bom: bool,
    /// The file is not valid UTF-8. It is shown with replacement characters and must not be saved over.
    pub read_only: bool,
    /// When the file last changed on disk, in milliseconds.
    pub modified: f64,
}

/// What identifies a version of a file on disk: its modification time and size.
pub fn stamp(path: &Path) -> Option<(f64, u64)> {
    let meta = fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs_f64() * 1000.0;
    Some((modified, meta.len()))
}

pub fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"))
}

pub fn read(path: &Path) -> io::Result<Document> {
    // One name per file, however it was reached, so the same file is never opened twice.
    let path = fs::canonicalize(path)?;
    let bytes = fs::read(&path)?;
    let bom = bytes.starts_with(BOM);
    let body = if bom { &bytes[BOM.len()..] } else { &bytes[..] };
    let (text, read_only) = match std::str::from_utf8(body) {
        Ok(text) => (text.to_owned(), false),
        Err(_) => (String::from_utf8_lossy(body).into_owned(), true),
    };
    Ok(Document {
        path: path.to_string_lossy().into_owned(),
        text,
        bom,
        read_only,
        modified: stamp(&path).map_or(0.0, |(modified, _)| modified),
    })
}

/// Writes a file so that a crash or a full disk never leaves half of it: the bytes go to a temporary file next to
/// it, which then takes its place. The file keeps its permissions.
pub fn write(path: &Path, text: &str, bom: bool) -> io::Result<f64> {
    // Write through a link to the file it points at, not over the link.
    let target = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let dir = target.parent().ok_or_else(|| io::Error::other("the file has no folder"))?;
    let name = target.file_name().ok_or_else(|| io::Error::other("the file has no name"))?;
    let temp = dir.join(format!(".{}.alva-{}", name.to_string_lossy(), std::process::id()));
    let result = (|| {
        let mut file = fs::File::create(&temp)?;
        if bom {
            file.write_all(BOM)?;
        }
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        if let Ok(existing) = fs::metadata(&target) {
            fs::set_permissions(&temp, existing.permissions())?;
        }
        fs::rename(&temp, &target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result?;
    Ok(stamp(&target).map_or(0.0, |(modified, _)| modified))
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = |b: u8| (b as char).to_digit(16);
        match (bytes[i], bytes.get(i + 1).copied().and_then(hex), bytes.get(i + 2).copied().and_then(hex)) {
            (b'%', Some(high), Some(low)) => {
                out.push((high * 16 + low) as u8);
                i += 3;
            }
            (byte, _, _) => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The file a relative or absolute address in `document` points at, without its `#fragment` or `?query`.
fn target_of(document: &Path, address: &str) -> Option<PathBuf> {
    let end = address.find(['#', '?']).unwrap_or(address.len());
    let decoded = percent_decode(&address[..end]);
    if decoded.is_empty() {
        return None;
    }
    let relative = Path::new(&decoded);
    Some(if relative.is_absolute() { relative.to_path_buf() } else { document.parent()?.join(relative) })
}

/// The Markdown file a link in `document` leads to, if it exists.
pub fn resolve_link(document: &Path, href: &str) -> Option<PathBuf> {
    let target = fs::canonicalize(target_of(document, href)?).ok()?;
    (target.is_file() && is_markdown(&target)).then_some(target)
}

/// `[[Name]]` is `Name.md` in the document's own folder, if it exists.
pub fn resolve_wiki(document: &Path, name: &str) -> Option<PathBuf> {
    if name.contains(['/', '\\']) || name.starts_with('.') {
        return None;
    }
    let target = fs::canonicalize(document.parent()?.join(format!("{name}.md"))).ok()?;
    target.is_file().then_some(target)
}

fn image_type(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "tif" | "tiff" => "image/tiff",
        "heic" => "image/heic",
        _ => return None,
    })
}

/// An image a document shows, as a `data:` address. Only image files are ever read this way.
pub fn read_image(document: &Path, src: &str) -> Result<String, String> {
    let target = target_of(document, src).ok_or("no image address")?;
    let kind = image_type(&target).ok_or("not an image file")?;
    let size = fs::metadata(&target).map_err(|err| err.to_string())?.len();
    if size > IMAGE_LIMIT {
        return Err(String::from("the image is too large"));
    }
    let bytes = fs::read(&target).map_err(|err| err.to_string())?;
    Ok(format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("alva-files-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_text_with_its_own_line_endings_and_remembers_the_byte_order_mark() {
        let dir = scratch("read");
        let path = dir.join("a.md");
        fs::write(&path, b"\xEF\xBB\xBFone\r\ntwo\n").unwrap();
        let doc = read(&path).unwrap();
        assert_eq!(doc.text, "one\r\ntwo\n");
        assert!(doc.bom && !doc.read_only);
        assert!(doc.modified > 0.0);
    }

    #[test]
    fn a_file_that_is_not_utf8_is_read_only() {
        let dir = scratch("latin");
        let path = dir.join("a.md");
        fs::write(&path, b"caf\xE9").unwrap();
        let doc = read(&path).unwrap();
        assert!(doc.read_only);
        assert_eq!(doc.text, "caf\u{FFFD}");
    }

    #[test]
    fn writing_what_was_read_gives_back_the_same_bytes() {
        let dir = scratch("roundtrip");
        for (name, bytes) in [
            ("lf.md", &b"a\nb\n"[..]),
            ("crlf.md", b"a\r\nb\r\n"),
            ("bom.md", b"\xEF\xBB\xBFa\nb"),
            ("mixed.md", b"a\r\nb\nc\rd"),
            ("empty.md", b""),
            ("hebrew.md", "שלום\n".as_bytes()),
        ] {
            let path = dir.join(name);
            fs::write(&path, bytes).unwrap();
            let doc = read(&path).unwrap();
            write(&path, &doc.text, doc.bom).unwrap();
            assert_eq!(fs::read(&path).unwrap(), bytes, "{name}");
        }
    }

    #[test]
    fn writing_keeps_permissions_and_leaves_no_temporary_file() {
        use std::os::unix::fs::PermissionsExt;
        let dir = scratch("perm");
        let path = dir.join("a.md");
        fs::write(&path, "old").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o640)).unwrap();
        write(&path, "new", false).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "new");
        assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o640);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    }

    #[test]
    fn writing_through_a_link_keeps_the_link() {
        let dir = scratch("link");
        let real = dir.join("real.md");
        let link = dir.join("link.md");
        fs::write(&real, "old").unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        write(&link, "new", false).unwrap();
        assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(&real).unwrap(), "new");
    }

    #[test]
    fn links_resolve_from_the_documents_folder_to_markdown_files_only() {
        let dir = scratch("links");
        fs::create_dir_all(dir.join("sub")).unwrap();
        let doc = dir.join("a.md");
        fs::write(&doc, "").unwrap();
        fs::write(dir.join("sub/b c.md"), "").unwrap();
        fs::write(dir.join("secret.txt"), "").unwrap();
        fs::write(dir.join("Note.md"), "").unwrap();
        let name = |p: Option<PathBuf>| p.and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()));
        assert_eq!(name(resolve_link(&doc, "sub/b%20c.md#part")).as_deref(), Some("b c.md"));
        assert_eq!(name(resolve_link(&doc, "./Note.md")).as_deref(), Some("Note.md"));
        assert_eq!(resolve_link(&doc, "secret.txt"), None);
        assert_eq!(resolve_link(&doc, "missing.md"), None);
        assert_eq!(name(resolve_wiki(&doc, "Note")).as_deref(), Some("Note.md"));
        assert_eq!(resolve_wiki(&doc, "Missing"), None);
        assert_eq!(resolve_wiki(&doc, "../Note"), None);
    }

    #[test]
    fn only_image_files_can_be_read_as_images() {
        let dir = scratch("images");
        let doc = dir.join("a.md");
        fs::write(&doc, "").unwrap();
        fs::write(dir.join("p.png"), b"\x89PNG").unwrap();
        fs::write(dir.join("secret.txt"), "s").unwrap();
        assert_eq!(read_image(&doc, "p.png?raw=1").unwrap(), "data:image/png;base64,iVBORw==");
        assert!(read_image(&doc, "secret.txt").is_err());
        assert!(read_image(&doc, "missing.png").is_err());
    }
}
