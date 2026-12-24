use crate::model::{Align, Block, Element, Kind, Layout, Script};
use std::fmt::Write;

const FULL_WIDTH: u32 = 8640; // 6 inches of text, in twips
const LINE: u32 = 240;
/// Below this, side-by-side dialogue is shown one speech after the other.
const SIDE_BY_SIDE_WIDTH: u32 = 5760;
/// The control draws a grid whatever `\brdrnone` says, so the lines are drawn in
/// the background's own colour.
const CELL: &str = "\\clbrdrt\\brdrs\\brdrw10\\brdrcf3\\clbrdrl\\brdrs\\brdrw10\\brdrcf3\
                    \\clbrdrb\\brdrs\\brdrw10\\brdrcf3\\clbrdrr\\brdrs\\brdrw10\\brdrcf3";

type Rgb = (u8, u8, u8);

/// The preview as RTF for a rich-text control `width` twips wide; a narrow
/// one gets the same layout with its indents scaled down.
pub fn to_rtf(script: &Script, width: u32, text_color: Rgb, background: Rgb) -> String {
    let width = width.min(FULL_WIDTH);
    let color = |(red, green, blue): Rgb| format!("\\red{red}\\green{green}\\blue{blue};");
    let (text, back) = (color(text_color), color(background));
    let mut out = format!(
        "{{\\rtf1\\ansi\\deff0{{\\fonttbl{{\\f0\\fmodern Courier New;}}}}\
         {{\\colortbl;{text}\\red128\\green128\\blue128;{back}}}\\uc1\\f0\\fs24\\cf1\n"
    );
    for (i, line) in script.title_page.iter().enumerate() {
        let before = if i == 0 { 4 * LINE } else { LINE };
        let _ = write!(out, "\\pard\\qc\\sb{before}{} ", if i == 0 { "\\b" } else { "" });
        escape(&mut out, line);
        out.push_str("\\b0\\par\n");
    }
    if !script.title_page.is_empty() {
        rule(&mut out);
    }
    for block in &script.blocks {
        match block {
            Block::Single(element) => {
                if element.starts_new_page {
                    rule(&mut out);
                }
                push_element(&mut out, element, element.kind.layout(), width, Place::Page);
            }
            Block::Dual(left, right) if width < SIDE_BY_SIDE_WIDTH => {
                for element in left.iter().chain(right) {
                    push_element(&mut out, element, element.kind.layout(), width, Place::Page);
                }
            }
            Block::Dual(left, right) => {
                let half = width / 2;
                let _ = write!(out, "\\trowd\\trgaph100{CELL}\\cellx{half}{CELL}\\cellx{width}\n");
                for column in [left, right] {
                    for (i, element) in column.iter().enumerate() {
                        if i > 0 {
                            out.push_str("\\par\n");
                        }
                        push_element(&mut out, element, dual_layout(element.kind), half, Place::Cell);
                    }
                    if column.is_empty() {
                        out.push_str("\\pard\\intbl ");
                    }
                    out.push_str("\\cell\n");
                }
                out.push_str("\\row\n");
            }
        }
    }
    out.push('}');
    out
}

/// A paragraph of the page ends itself; the last of a table cell must not.
#[derive(PartialEq)]
enum Place {
    Page,
    Cell,
}

fn dual_layout(kind: Kind) -> Layout {
    let left = match kind {
        Kind::Character => 15,
        Kind::Parenthetical => 8,
        _ => 0,
    };
    Layout { left, right: 60, lines_before: u32::from(kind == Kind::Character), align: Align::Start }
}

/// A page break, drawn as a short grey line: the control has no rule of its own.
fn rule(out: &mut String) {
    out.push_str("\\pard\\qc\\sb480\\sa240\\cf2 \\u8212?\\u8212?\\u8212?\\cf1\\par\n");
}

fn push_element(out: &mut String, element: &Element, layout: Layout, width: u32, place: Place) {
    let kind = element.kind;
    let rtl = is_rtl(&element.text());
    let align = match (element.align.unwrap_or(layout.align), rtl) {
        (Align::Center, _) => "\\qc",
        (Align::Start, false) | (Align::End, true) => "\\ql",
        (Align::End, false) | (Align::Start, true) => "\\qr",
    };
    let (mut left, mut right) = (layout.left * width / 60, (60 - layout.right) * width / 60);
    if place == Place::Page && width < SIDE_BY_SIDE_WIDTH {
        right = 0; // a narrow pane has no room for a right margin
    }
    if rtl {
        std::mem::swap(&mut left, &mut right);
    }
    let _ = write!(
        out,
        "\\pard{}{}{align}\\li{left}\\ri{right}\\sb{}\\plain\\f0\\fs24\\cf1",
        if place == Place::Cell { "\\intbl" } else { "" },
        if rtl { "\\rtlpar" } else { "" },
        layout.lines_before * LINE,
    );
    out.push(' ');
    if let Some(number) = &element.scene_number {
        out.push_str("{\\cf2 ");
        escape(out, number);
        out.push_str("  }");
    }
    for run in &element.runs {
        out.push('{');
        let styles = [
            (run.bold || kind.is_bold(), "\\b"),
            (run.italic || kind == Kind::Lyrics, "\\i"),
            (run.underline, "\\ul"),
        ];
        let styles: String = styles.iter().filter(|(on, _)| *on).map(|(_, style)| *style).collect();
        if !styles.is_empty() {
            out.push_str(&styles);
            out.push(' ');
        }
        if kind.is_uppercase() {
            escape(out, &run.text.to_uppercase());
        } else {
            escape(out, &run.text);
        }
        out.push('}');
    }
    if place == Place::Page {
        out.push_str("\\par\n");
    }
}

/// The first letter decides, as `dir="auto"` does in the HTML.
fn is_rtl(text: &str) -> bool {
    text.chars().find(|c| c.is_alphabetic()).is_some_and(|c| {
        matches!(c as u32, 0x0590..=0x08FF | 0xFB1D..=0xFDFF | 0xFE70..=0xFEFF)
    })
}

fn escape(out: &mut String, text: &str) {
    for c in text.chars() {
        match c {
            '\\' | '{' | '}' => {
                out.push('\\');
                out.push(c);
            }
            '\n' => out.push_str("\\line "),
            '\t' => out.push_str("\\tab "),
            ' '..='~' => out.push(c),
            _ if c.is_control() => {}
            _ => {
                for unit in c.encode_utf16(&mut [0; 2]) {
                    let _ = write!(out, "\\u{}?", *unit as i16);
                }
            }
        }
    }
}
