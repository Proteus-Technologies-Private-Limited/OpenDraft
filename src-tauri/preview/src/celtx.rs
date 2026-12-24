//! Celtx's desktop projects: a script-*.html of one paragraph per element,
//! read by the rules of frontend/src/utils/celtxParser.ts.

use crate::model::{Block, Element, Kind, Run, Script};
use crate::title_page::TitlePage;
use regex_lite::Regex;
use std::collections::HashMap;

/// The script documents project.rdf lists, in order.
pub fn script_files(rdf: &str) -> Vec<String> {
    let document = Regex::new(r"(?s)<cx:Document\b([^>]*)>(.*?)</cx:Document>").unwrap();
    document
        .captures_iter(rdf)
        .filter(|m| m[2].contains("ScriptDocument"))
        .filter_map(|m| attributes(&m[1]).get("cx:localfile").map(|file| decode(file)))
        .collect()
}

pub fn parse(html: &str) -> Script {
    let body_at = Regex::new(r"(?i)<body\b").unwrap().find(html).map_or(0, |m| m.start());
    let (head, body) = html.split_at(body_at);
    let mut script = Script::default();
    title_page(head).apply(&mut script);

    let block = Regex::new(r"(?is)<div\b([^>]*)>.*?</div>|<p\b([^>]*)>(.*?)</p\s*>").unwrap();
    let mut page_break = false;
    for m in block.captures_iter(body) {
        if let Some(div) = m.get(1) {
            page_break |= attributes(div.as_str()).get("class").is_some_and(|c| c.to_lowercase().contains("hardbreak"));
            continue;
        }
        let attrs = attributes(&m[2]);
        let class = attrs.get("class").map(|c| c.to_lowercase()).unwrap_or_default();
        let kind = kind_of(class.split_whitespace().next().unwrap_or(""));
        let mut element = Element::new(kind, inline(&m[3]));
        if element.text().trim().is_empty() {
            continue;
        }
        if kind == Kind::SceneHeading {
            element.scene_number = attrs.get("scenestr").map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
        }
        element.starts_new_page = std::mem::take(&mut page_break);
        script.blocks.push(Block::Single(element));
    }
    script
}

fn kind_of(class: &str) -> Kind {
    match class {
        "sceneheading" | "panel" => Kind::SceneHeading,
        "character" | "sound" | "voice" | "music" => Kind::Character,
        "dialog" | "dialogue" | "balloon" => Kind::Dialogue,
        "parenthetical" | "balloontype" => Kind::Parenthetical,
        "transition" => Kind::Transition,
        "shot" => Kind::Shot,
        "text" | "productionnote" => Kind::General,
        "act" | "page" => Kind::NewAct,
        _ => Kind::Action,
    }
}

fn title_page(head: &str) -> TitlePage {
    let mut page = TitlePage::default();
    if let Some(m) = Regex::new(r"(?is)<title\b[^>]*>(.*?)</title>").unwrap().captures(head) {
        let text = Regex::new(r"<[^>]*>").unwrap().replace_all(&m[1], "").into_owned();
        page.title = decode(&text).split_whitespace().collect::<Vec<_>>().join(" ");
    }
    for m in Regex::new(r"(?i)<meta\b([^>]*)>").unwrap().captures_iter(head) {
        let attrs = attributes(&m[1]);
        let field = match attrs.get("name").map(|n| n.to_lowercase()).as_deref() {
            Some("author") => &mut page.author,
            Some("dc.source") => &mut page.based_on,
            Some("dc.rights") => &mut page.copyright,
            Some("cx.contact") => &mut page.contact,
            Some("cx.byline") => &mut page.credit,
            _ => continue,
        };
        *field = decode(attrs.get("content").map_or("", String::as_str)).replace("\r\n", "\n").trim().to_string();
    }
    page
}

/// A paragraph's text. Only `<br>` breaks a line; other whitespace collapses.
fn inline(html: &str) -> Vec<Run> {
    let token = Regex::new(r"<(/?)([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)").unwrap();
    let style_of = |tag: &str, attrs: &str, outer: &Run| {
        let css = attributes(attrs).get("style").map(|s| s.to_lowercase().replace(' ', "")).unwrap_or_default();
        Run {
            text: String::new(),
            bold: outer.bold || matches!(tag, "b" | "strong") || css.contains("font-weight:bold"),
            italic: outer.italic || matches!(tag, "i" | "em") || css.contains("font-style:italic"),
            underline: outer.underline || tag == "u" || css.contains("underline"),
        }
    };
    let mut stack = vec![(String::new(), Run::default())];
    let mut runs: Vec<Run> = Vec::new();
    // Whether the next space would start a line or follow another space.
    let mut at_space = true;
    for m in token.captures_iter(html) {
        if let Some(text) = m.get(4) {
            let mut run = stack.last().unwrap().1.clone();
            for c in decode(text.as_str()).chars() {
                let space = c.is_ascii_whitespace();
                if !(space && at_space) {
                    run.text.push(if space { ' ' } else { c });
                }
                at_space = space;
            }
            runs.push(run);
            continue;
        }
        let tag = m[2].to_ascii_lowercase();
        if tag == "br" {
            trim_end(&mut runs, &[' ']);
            runs.push(Run::plain("\n"));
            at_space = true;
        } else if !m[1].is_empty() {
            if let Some(at) = stack.iter().rposition(|(open, _)| *open == tag).filter(|&at| at > 0) {
                stack.truncate(at);
            }
        } else if !m[3].trim_end().ends_with('/') {
            let style = style_of(&tag, &m[3], &stack.last().unwrap().1);
            stack.push((tag, style));
        }
    }
    trim_end(&mut runs, &[' ', '\n']);
    let start = runs.iter().position(|run| !run.text.trim_matches(['\n']).is_empty()).unwrap_or(runs.len());
    runs.drain(..start);
    runs
}

/// Drop trailing `chars`, and the runs left empty by it.
fn trim_end(runs: &mut Vec<Run>, chars: &[char]) {
    while let Some(last) = runs.last_mut() {
        last.text.truncate(last.text.trim_end_matches(chars).len());
        if !last.text.is_empty() {
            break;
        }
        runs.pop();
    }
}

/// Lower-cased attribute names and their raw values.
fn attributes(source: &str) -> HashMap<String, String> {
    let pattern = Regex::new(r#"([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))"#).unwrap();
    pattern
        .captures_iter(source)
        .map(|m| {
            let value = m.get(2).or(m.get(3)).or(m.get(4)).map_or("", |v| v.as_str());
            (m[1].to_lowercase(), value.to_string())
        })
        .collect()
}

fn decode(text: &str) -> String {
    let entity = Regex::new(r"&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);").unwrap();
    entity
        .replace_all(text, |m: &regex_lite::Captures| {
            let name = &m[1];
            let code = match name.strip_prefix('#') {
                Some(hex) if hex.starts_with(['x', 'X']) => u32::from_str_radix(&hex[1..], 16).ok(),
                Some(decimal) => decimal.parse().ok(),
                None => named_entity(&name.to_lowercase()).map(u32::from),
            };
            code.filter(|&code| code > 0).and_then(char::from_u32).map_or_else(|| m[0].to_string(), String::from)
        })
        .into_owned()
}

fn named_entity(name: &str) -> Option<char> {
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => '\u{a0}',
        "mdash" => '—',
        "ndash" => '–',
        "hellip" => '…',
        "copy" => '©',
        "lsquo" => '‘',
        "rsquo" => '’',
        "ldquo" => '“',
        "rdquo" => '”',
        _ => return None,
    })
}
