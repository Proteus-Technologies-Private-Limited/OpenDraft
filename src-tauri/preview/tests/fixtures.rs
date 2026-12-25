//! Every fixture read here must give the listing the app's own importers give
//! for it: frontend/src/utils/systemPreviews.test.ts writes and checks them.

use opendraft_preview::{parse, to_html, to_rtf, Align, Block, Element, Run, Script};
use std::fs;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

const BLACK: (u8, u8, u8) = (0, 0, 0);
const WHITE: (u8, u8, u8) = (255, 255, 255);

fn tests_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests")
}

/// A file as it is; a folder zipped into the archive it stands for.
fn load(path: &Path) -> Vec<u8> {
    if path.is_file() {
        return fs::read(path).unwrap();
    }
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for entry in fs::read_dir(path).unwrap() {
        let entry = entry.unwrap();
        zip.start_file(entry.file_name().to_str().unwrap(), zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(&fs::read(entry.path()).unwrap()).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

fn fixtures() -> Vec<(String, Vec<u8>)> {
    let entries = fs::read_dir(tests_dir().join("fixtures")).unwrap().map(|entry| entry.unwrap());
    entries.map(|entry| (entry.file_name().into_string().unwrap(), load(&entry.path()))).collect()
}

fn inline(runs: &[Run]) -> String {
    let mut joined: Vec<(String, String)> = Vec::new();
    for run in runs {
        let styles = [(run.bold, 'b'), (run.italic, 'i'), (run.underline, 'u')];
        let style: String = styles.iter().filter(|(on, _)| *on).map(|(_, c)| c).collect();
        // A bare line break takes the style before it.
        let style = if run.text == "\n" { joined.last().map(|(s, _)| s.clone()).unwrap_or_default() } else { style };
        match joined.last_mut() {
            Some((last, text)) if *last == style => text.push_str(&run.text),
            _ => joined.push((style, run.text.clone())),
        }
    }
    let show = |(style, text): (String, String)| if style.is_empty() { text } else { format!("<{style}:{text}>") };
    joined.into_iter().map(show).collect::<String>().replace('\n', "\\n")
}

fn line(element: &Element, column: Option<&str>) -> String {
    let flags = [
        column.map(str::to_string),
        element.scene_number.as_ref().map(|number| format!("#{number}")),
        match element.align {
            Some(Align::Center) => Some("center".into()),
            Some(Align::End) => Some("right".into()),
            _ => None,
        },
        element.starts_new_page.then(|| "new-page".into()),
    ];
    let flags: String = flags.into_iter().flatten().map(|flag| format!(" [{flag}]")).collect();
    format!("{}{flags} | {}\n", element.kind.id(), inline(&element.runs))
}

fn listing(script: &Script) -> String {
    let mut out: String =
        script.title_page.iter().map(|text| format!("titlePage | {}\n", text.replace('\n', "\\n"))).collect();
    for block in &script.blocks {
        match block {
            Block::Single(element) => out += &line(element, None),
            Block::Dual(left, right) => {
                left.iter().for_each(|element| out += &line(element, Some("left")));
                right.iter().for_each(|element| out += &line(element, Some("right")));
            }
        }
    }
    out
}

#[test]
fn reads_every_format_as_the_app_does() {
    let mut read = 0;
    for (name, bytes) in fixtures() {
        let expected = fs::read_to_string(tests_dir().join(format!("expected/{name}.txt"))).unwrap();
        let script = parse(&bytes).unwrap_or_else(|error| panic!("{name}: {error:?}"));
        assert_eq!(listing(&script), expected.replace("\r\n", "\n"), "{name}");
        read += 1;
    }
    assert!(read >= 9);
}

#[test]
fn shows_an_emphasised_title_without_its_markup() {
    let script = parse(b"Title: _**BIG FISH**_\nAuthor: *A. Writer*\n\nFADE IN:").unwrap();
    assert_eq!(script.title_page, ["BIG FISH", "Written by\nA. Writer"]);
}

#[test]
fn html_escapes_the_script_and_loads_nothing() {
    let html = to_html(&parse(b"<img src=x onerror=alert(1)> & \"quotes\"").unwrap());
    assert!(html.contains("&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quotes&quot;"));
    assert!(html.contains("default-src 'none'"));
    assert!(!html.contains("<img"));
}

#[test]
fn rtf_escapes_the_script_and_scales_to_the_pane() {
    let script = parse("INT. A{B}\\C - DAY\n\nSAM\nCafé 🚂".as_bytes()).unwrap();
    let wide = to_rtf(&script, 20_000, BLACK, WHITE);
    assert!(wide.contains("A\\{B\\}\\\\C"), "{wide}");
    assert!(wide.contains("Caf\\u233? \\u-10179?\\u-8574?"), "{wide}");
    assert!(wide.contains("\\li1440\\ri2160"), "{wide}");
    assert!(to_rtf(&script, 4320, BLACK, WHITE).contains("\\li720\\ri0"));
}

/// The preview process belongs to the system; a damaged file must be refused
/// or half read, never take it down.
#[test]
fn survives_damaged_files() {
    for (name, bytes) in fixtures() {
        for i in 0..400 {
            let cut = bytes.len() * i / 400;
            let _ = parse(&bytes[..cut]).map(|script| (to_html(&script), to_rtf(&script, 3000, BLACK, WHITE)));
            let mut changed = bytes.clone();
            changed[cut] = changed[cut].wrapping_add(i as u8 | 1);
            if let Ok(script) = parse(&changed) {
                assert!(!to_html(&script).is_empty(), "{name}");
            }
        }
    }
}

#[test]
fn refuses_what_is_not_a_script() {
    assert!(parse(b"PK\x03\x04 not really").is_err());
    assert!(parse(b"<?xml version=\"1.0\"?><svg/>").is_err());
    assert!(parse(b"\x7fELF\0\0\0").is_err());
    assert!(parse(b"<?xml version=\"1.0\"?><!DOCTYPE a [<!ENTITY b \"c\">]><FinalDraft/>").is_err());
}

#[test]
fn says_a_damaged_odraft_cannot_be_previewed() {
    assert!(parse(br#"{"version": 1, "content": {"type": "doc", "content": ["#).is_err());
    assert!(parse(br#"{"title": "not a script"}"#).is_err());
}

#[test]
fn refuses_xml_nested_too_deeply_without_parsing_it() {
    let deep = format!("<?xml version=\"1.0\"?><FinalDraft>{}{}</FinalDraft>", "<a>".repeat(100_000), "</a>".repeat(100_000));
    assert!(parse(deep.as_bytes()).is_err());
    let shallow = format!(
        "<?xml version=\"1.0\"?><!-- <<<< --><FinalDraft><Content>{}<Paragraph Type=\"Action\"><Text>Fog.</Text></Paragraph></Content></FinalDraft>",
        "<x/>".repeat(1000)
    );
    assert!(parse(shallow.as_bytes()).is_ok());
}

#[test]
fn reads_other_encodings() {
    let text = "INT. CAFÉ - DAY";
    let utf16: Vec<u8> = [0xFEFF].into_iter().chain(text.encode_utf16()).flat_map(u16::to_le_bytes).collect();
    let latin1: Vec<u8> = text.chars().map(|c| c as u8).collect();
    let expected = parse(text.as_bytes()).unwrap();
    assert_eq!(parse(&utf16).unwrap(), expected);
    assert_eq!(parse(&latin1).unwrap(), expected);
}
