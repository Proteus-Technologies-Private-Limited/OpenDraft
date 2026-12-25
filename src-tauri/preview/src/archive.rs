//! The formats that are zip archives: Fade In, Highland, WriterDuet and Celtx.

use crate::{celtx, fountain, parse_xml, writer_duet, PreviewError, Script, MAX_BYTES};
use std::io::{Cursor, Read};

type Zip<'a> = zip::ZipArchive<Cursor<&'a [u8]>>;

pub fn parse(bytes: &[u8]) -> Result<Script, PreviewError> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| PreviewError("unreadable archive"))?;
    let named = |name: &'static str| move |entry: &str| entry.eq_ignore_ascii_case(name);

    if let Some(text) = read(&mut zip, named("document.xml")) {
        return parse_xml(text.trim_start());
    }
    if let Some(text) = read(&mut zip, named("script.json")) {
        return writer_duet::parse(&text);
    }
    if let Some(text) = read(&mut zip, named("text.fountain"))
        .or_else(|| read(&mut zip, |e| ["text.markdown", "text.md", "text.txt"].contains(&e.to_ascii_lowercase().as_str())))
        .or_else(|| read(&mut zip, |e| e.to_ascii_lowercase().ends_with(".fountain")))
    {
        return Ok(fountain::parse(&text));
    }
    let listed = read(&mut zip, named("project.rdf")).map(|rdf| celtx::script_files(&rdf)).unwrap_or_default();
    listed
        .iter()
        .find_map(|file| read(&mut zip, |entry| entry == file))
        .or_else(|| {
            read(&mut zip, |entry| {
                let entry = entry.to_ascii_lowercase();
                entry.starts_with("script-") && (entry.ends_with(".html") || entry.ends_with(".htm"))
            })
        })
        .map(|html| celtx::parse(&html))
        .ok_or(PreviewError("not a screenplay"))
}

/// The matching entry nearest the top of the archive: an older copy of the
/// script can sit in a folder further down. `matches` gets the file name.
fn read(zip: &mut Zip, matches: impl Fn(&str) -> bool) -> Option<String> {
    let name = zip
        .file_names()
        .filter(|path| !path.split('/').any(|part| part == "__MACOSX" || part.starts_with("._")))
        .filter(|path| matches(path.rsplit('/').next().unwrap_or("")))
        .min_by_key(|path| (path.split('/').count(), path.to_string()))?
        .to_string();
    let mut bytes = Vec::new();
    // Counted while unpacking: the size an archive declares is only a claim.
    zip.by_name(&name).ok()?.take(MAX_BYTES as u64 + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() <= MAX_BYTES).then(|| crate::decode_text(&bytes))
}
