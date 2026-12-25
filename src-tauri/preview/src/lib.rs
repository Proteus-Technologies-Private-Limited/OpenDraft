//! Reads any screenplay file OpenDraft opens and lays it out for the system's
//! file preview: HTML for Quick Look on macOS, RTF for Explorer on Windows.
//!
//! The file is untrusted and the system asks for a preview the moment it is
//! selected, so every size is capped and nothing here touches the network,
//! the disk or the app.

mod archive;
mod celtx;
mod fdx;
mod fountain;
mod html;
mod model;
mod odraft;
mod osf;
mod rtf;
mod title_page;
mod writer_duet;
#[cfg(target_os = "windows")]
mod windows_handler;

pub use html::to_html;
pub use model::{Align, Block, Element, Kind, Run, Script};
pub use rtf::to_rtf;

/// Largest file read, and the most any archive entry may unpack to. An
/// `.odraft` carries its pictures, so this is far above any script's text.
pub const MAX_BYTES: usize = 128 * 1024 * 1024;

/// Most elements laid out: about five times a feature script.
const MAX_BLOCKS: usize = 20_000;

#[derive(Debug, PartialEq, Eq)]
pub struct PreviewError(pub &'static str);

/// Read a screenplay. The format is told from the bytes, not the file name:
/// Explorer hands over a stream that need not have one.
pub fn parse(bytes: &[u8]) -> Result<Script, PreviewError> {
    if bytes.len() > MAX_BYTES {
        return Err(PreviewError("too large"));
    }
    let mut script = if bytes.starts_with(b"PK") {
        archive::parse(bytes)?
    } else {
        parse_text(&decode_text(bytes))?
    };
    script.blocks.truncate(MAX_BLOCKS);
    Ok(script)
}

fn parse_text(text: &str) -> Result<Script, PreviewError> {
    let start = text.trim_start();
    // Only an .odraft starts with a brace. A damaged one says so rather than
    // falling through to Fountain and showing its JSON as a screenplay.
    if start.starts_with('{') {
        return odraft::parse(start).map_err(|_| PreviewError("damaged .odraft"));
    }
    if start.starts_with("<?xml") || start.starts_with("<FinalDraft") || start.starts_with("<document") {
        return parse_xml(start);
    }
    if text.contains('\0') {
        return Err(PreviewError("not a screenplay"));
    }
    Ok(fountain::parse(text))
}

/// Deepest XML nesting read. Screenplay files go about ten deep; the parser
/// recurses, so thousands of nested tags would overflow the stack, which
/// `catch_unwind` cannot stop.
const MAX_XML_DEPTH: usize = 256;

pub(crate) fn parse_xml(text: &str) -> Result<Script, PreviewError> {
    if xml_depth(text) > MAX_XML_DEPTH {
        return Err(PreviewError("nested too deeply"));
    }
    let doc = roxmltree::Document::parse(text).map_err(|_| PreviewError("malformed XML"))?;
    let root = doc.root_element();
    match root.tag_name().name() {
        "FinalDraft" => Ok(fdx::parse(root)),
        name if name.eq_ignore_ascii_case("document") => Ok(osf::parse(root)),
        _ => Err(PreviewError("not a screenplay")),
    }
}

/// How deep the elements nest, counted from the tags alone, before any
/// parsing. Comments, CDATA, processing instructions and declarations are
/// skipped; it may count high on malformed XML, which is refused anyway.
fn xml_depth(text: &str) -> usize {
    let bytes = text.as_bytes();
    let (mut depth, mut deepest, mut i) = (0usize, 0usize, 0usize);
    let skip_to = |from: usize, end: &[u8]| -> usize {
        bytes[from..].windows(end.len()).position(|w| w == end).map_or(bytes.len(), |p| from + p + end.len())
    };
    while let Some(p) = bytes[i..].iter().position(|&b| b == b'<') {
        let at = i + p;
        let rest = &bytes[at..];
        i = if rest.starts_with(b"<!--") {
            skip_to(at, b"-->")
        } else if rest.starts_with(b"<![CDATA[") {
            skip_to(at, b"]]>")
        } else if rest.starts_with(b"<?") {
            skip_to(at, b"?>")
        } else if rest.starts_with(b"<!") {
            skip_to(at, b">")
        } else {
            let end = skip_to(at, b">");
            if rest.starts_with(b"</") {
                depth = depth.saturating_sub(1);
            } else if !bytes[at..end].ends_with(b"/>") {
                depth += 1;
                deepest = deepest.max(depth);
            }
            end
        };
    }
    deepest
}

/// UTF-8 or byte-order-marked UTF-16; anything else is read as Latin-1 rather
/// than refused, since old Fountain files are plain text of any origin.
fn decode_text(bytes: &[u8]) -> String {
    let utf16 = |unit: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = bytes[2..].chunks_exact(2).map(|c| unit([c[0], c[1]])).collect();
        String::from_utf16_lossy(&units)
    };
    match bytes {
        [0xFF, 0xFE, ..] => utf16(u16::from_le_bytes),
        [0xFE, 0xFF, ..] => utf16(u16::from_be_bytes),
        _ => match std::str::from_utf8(bytes) {
            Ok(text) => text.trim_start_matches('\u{FEFF}').to_string(),
            Err(_) => bytes.iter().map(|&b| b as char).collect(),
        },
    }
}

/// The preview as HTML, for the Quick Look extension (macos/PreviewProvider.m).
/// Returns null when the file cannot be previewed; free the result with
/// [`opendraft_preview_free`].
///
/// # Safety
/// `bytes` must point to `len` readable bytes and `out_len` to a writable `usize`.
#[no_mangle]
pub unsafe extern "C" fn opendraft_preview_html(bytes: *const u8, len: usize, out_len: *mut usize) -> *mut u8 {
    if bytes.is_null() || out_len.is_null() {
        return std::ptr::null_mut();
    }
    let input = std::slice::from_raw_parts(bytes, len);
    let html = std::panic::catch_unwind(|| parse(input).map(|script| to_html(&script)));
    let Ok(Ok(html)) = html else {
        return std::ptr::null_mut();
    };
    let html = html.into_bytes().into_boxed_slice();
    *out_len = html.len();
    Box::into_raw(html) as *mut u8
}

/// # Safety
/// `html` and `len` must come from one call of [`opendraft_preview_html`].
#[no_mangle]
pub unsafe extern "C" fn opendraft_preview_free(html: *mut u8, len: usize) {
    if !html.is_null() {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(html, len)));
    }
}
