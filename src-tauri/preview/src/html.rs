use crate::model::{Align, Block, Element, Kind, Script};
use std::fmt::Write;

/// Indents are shares of the text block, so the layout holds in a narrow
/// preview column as well as in the full Quick Look window.
const STYLE: &str = "
:root { color-scheme: light dark; }
body { margin: 0; padding: 2.5em 4em; background: #fff; color: #111;
  font: 14px/1.2 'Courier Prime', 'Courier New', Courier, monospace; }
main { max-width: 60ch; margin: 0 auto; }
p { margin: 0; white-space: pre-wrap; overflow-wrap: break-word; box-sizing: border-box; position: relative; min-height: 1.2em; }
header { text-align: center; padding: 3em 0 4em; }
header p { margin-bottom: 1.2em; }
header p:first-child { font-weight: bold; margin-bottom: 2.4em; }
hr { border: 0; border-top: 1px solid #8886; margin: 2em 0; }
.number { position: absolute; inset-inline-end: calc(100% + 1ch); font-weight: normal; white-space: nowrap; }
.dual { display: grid; grid-template-columns: 1fr 1fr; gap: 2ch; margin-top: 1.2em; }
.dual p { margin: 0; padding: 0; }
.dual .character { padding-inline-start: 25%; }
.dual .parenthetical { padding-inline-start: 12%; }
.dual .character:not(:first-child) { margin-top: 1.2em; }
@media (max-width: 480px) { body { padding: 1em; font-size: 11px; } .number { position: static; } }
@media (prefers-color-scheme: dark) { body { background: #1e1e1e; color: #ddd; } }
";

pub fn to_html(script: &Script) -> String {
    let mut out = String::from(
        "<!DOCTYPE html><html><head><meta charset=\"utf-8\">\
         <meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">\
         <meta name=\"viewport\" content=\"width=device-width\"><style>",
    );
    out.push_str(STYLE);
    for kind in Kind::ALL {
        kind_style(&mut out, kind);
    }
    out.push_str("main > :first-child { margin-top: 0; }</style></head><body><main>");

    if !script.title_page.is_empty() {
        out.push_str("<header>");
        for line in &script.title_page {
            out.push_str("<p dir=\"auto\">");
            escape(&mut out, line);
            out.push_str("</p>");
        }
        out.push_str("</header><hr>");
    }
    for block in &script.blocks {
        match block {
            Block::Single(element) => push_element(&mut out, element),
            Block::Dual(left, right) => {
                out.push_str("<div class=\"dual\">");
                for column in [left, right] {
                    out.push_str("<div>");
                    column.iter().for_each(|element| push_element(&mut out, element));
                    out.push_str("</div>");
                }
                out.push_str("</div>");
            }
        }
    }
    out.push_str("</main></body></html>");
    out
}

fn kind_style(out: &mut String, kind: Kind) {
    let layout = kind.layout();
    let share = |columns: u32| f64::from(columns) * 100.0 / 60.0;
    let _ = write!(
        out,
        ".{} {{ margin-top: {:.1}em; padding-inline: {:.1}% {:.1}%; text-align: {};{}{}{} }}\n",
        kind.id(),
        f64::from(layout.lines_before) * 1.2,
        share(layout.left),
        share(60 - layout.right),
        align_name(layout.align),
        if kind.is_uppercase() { " text-transform: uppercase;" } else { "" },
        if kind.is_bold() { " font-weight: bold;" } else { "" },
        if kind == Kind::Lyrics { " font-style: italic;" } else { "" },
    );
}

fn align_name(align: Align) -> &'static str {
    match align {
        Align::Start => "start",
        Align::Center => "center",
        Align::End => "end",
    }
}

fn push_element(out: &mut String, element: &Element) {
    if element.starts_new_page {
        out.push_str("<hr>");
    }
    let _ = write!(out, "<p dir=\"auto\" class=\"{}\"", element.kind.id());
    if let Some(align) = element.align {
        let _ = write!(out, " style=\"text-align: {}\"", align_name(align));
    }
    out.push('>');
    if let Some(number) = &element.scene_number {
        out.push_str("<span class=\"number\">");
        escape(out, number);
        out.push_str(" </span>");
    }
    for run in &element.runs {
        let tags = [(run.bold, "b"), (run.italic, "i"), (run.underline, "u")];
        let tags = || tags.iter().filter(|(on, _)| *on).map(|(_, tag)| tag);
        tags().for_each(|tag| { let _ = write!(out, "<{tag}>"); });
        escape(out, &run.text);
        tags().rev().for_each(|tag| { let _ = write!(out, "</{tag}>"); });
    }
    out.push_str("</p>");
}

fn escape(out: &mut String, text: &str) {
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(c),
        }
    }
}
