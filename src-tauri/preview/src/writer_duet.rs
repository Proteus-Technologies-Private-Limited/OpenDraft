//! WriterDuet's script.json, a log of edits to replay: read by the rules of
//! frontend/src/utils/writerDuetParser.ts, which describes the layout.

use crate::model::{Block, Element, Kind, Run, Script};
use crate::title_page::{append, TitlePage};
use crate::PreviewError;
use regex_lite::Regex;
use serde_json::{Map, Value};

type Object = Map<String, Value>;

pub fn parse(text: &str) -> Result<Script, PreviewError> {
    let file: Value = serde_json::from_str(text).map_err(|_| PreviewError("malformed JSON"))?;
    let (lines, title_lines) = match &file["b"] {
        Value::Object(branches) => (
            script_branch(branches).map(replay).unwrap_or_default(),
            branches.get("titlePage").map(replay).unwrap_or_default(),
        ),
        // Already a snapshot rather than a log.
        _ => (file.as_object().cloned().unwrap_or_default(), Object::new()),
    };
    let Some(Value::Object(lines)) = lines.get("data") else {
        return Err(PreviewError("not a screenplay"));
    };

    let mut script = Script::default();
    if let Some(Value::Object(lines)) = title_lines.get("data") {
        title_page(lines).apply(&mut script);
    }
    let mut page_break = false;
    for (kind, line) in ordered(lines) {
        page_break |= is_truthy(&line["pb"]);
        let Some(kind) = element_kind(kind) else { continue };
        let mut element = Element::new(kind, styled_runs(&line_text(line)));
        element.starts_new_page = std::mem::take(&mut page_break);
        script.blocks.push(Block::Single(element));
    }
    Ok(script)
}

/// None for what is not printed. An unknown type is Action.
fn element_kind(name: &str) -> Option<Kind> {
    Some(match name.trim().to_lowercase().as_str() {
        "note" | "outline" | "sequence" | "image" => return None,
        "slugline" | "scene heading" | "sceneheading" => Kind::SceneHeading,
        "character" | "editdialogname" => Kind::Character,
        "dialogue" | "dialog" | "editdialogcontent" => Kind::Dialogue,
        "parenthetical" | "editdialogparen" => Kind::Parenthetical,
        "transition" => Kind::Transition,
        "shot" => Kind::Shot,
        "text" | "general" => Kind::General,
        "lyrics" => Kind::Lyrics,
        "act" | "new act" => Kind::NewAct,
        "endact" | "end of act" => Kind::EndOfAct,
        _ => Kind::Action,
    })
}

fn is_truthy(value: &Value) -> bool {
    match value {
        Value::Null | Value::Bool(false) => false,
        Value::Number(n) => n.as_f64() != Some(0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

fn script_branch(branches: &Object) -> Option<&Value> {
    branches.get("-").or_else(|| {
        branches.iter().find_map(|(key, branch)| {
            let details = &branch["details"];
            let unused = is_truthy(&details["removed"]) || details["branchType"] == "empty";
            (key != "titlePage" && !unused && branch["h"].is_object()).then_some(branch)
        })
    })
}

/// Apply a branch's operations, whose keys sort in the order they were made.
fn replay(branch: &Value) -> Object {
    let mut state = Object::new();
    let Some(log) = branch["h"].as_object() else { return state };
    let mut keys: Vec<&String> = log.keys().collect();
    keys.sort();
    for key in keys {
        let Some(op) = log[key].as_object() else { continue };
        let value = match op.get("v") {
            Some(Value::String(text)) => serde_json::from_str(text).unwrap_or_else(|_| Value::String(text.clone())),
            other => other.cloned().unwrap_or(Value::Null),
        };
        let path = op.get("l").and_then(Value::as_str).unwrap_or("").trim_matches('/');
        let mut path: Vec<&str> = if path.is_empty() { Vec::new() } else { path.split('/').collect() };
        // A path ending in "." adds an entry, kept under the operation's key.
        if let Some(last) = path.last_mut().filter(|last| **last == ".") {
            *last = key;
        }
        match (op.get("a").and_then(Value::as_str), value) {
            (Some("u"), Value::Object(changes)) => {
                let target = object_at(&mut state, &path);
                changes.into_iter().for_each(|(key, value)| set(target, key, value));
            }
            (Some("u"), _) => {}
            (Some("s"), value) if path.is_empty() => state = value.as_object().cloned().unwrap_or_default(),
            (_, value) => {
                if let Some((last, parents)) = path.split_last() {
                    set(object_at(&mut state, parents), last.to_string(), value);
                }
            }
        }
    }
    state
}

fn set(target: &mut Object, key: String, value: Value) {
    if value.is_null() {
        target.shift_remove(&key);
    } else {
        target.insert(key, value);
    }
}

fn object_at<'a>(root: &'a mut Object, path: &[&str]) -> &'a mut Object {
    path.iter().fold(root, |at, key| {
        let next = at.entry(key.to_string()).or_insert(Value::Null);
        if !next.is_object() {
            *next = Value::Object(Object::new());
        }
        next.as_object_mut().unwrap()
    })
}

/// Live lines and their types, in reading order.
fn ordered(lines: &Object) -> Vec<(&str, &Value)> {
    let mut entries: Vec<(&String, &Value)> = lines.iter().collect();
    entries.sort_by_key(|(id, _)| *id);
    entries
        .into_iter()
        .filter(|(_, line)| !is_truthy(&line["removed"]) && !is_truthy(&line["deleted"]))
        .filter_map(|(_, line)| Some((line["type"].as_str()?, line)))
        .collect()
}

/// The text a line's change sets add up to, its style characters included.
fn line_text(line: &Value) -> String {
    if let Some(text) = line["text"].as_str() {
        return text.to_string();
    }
    let mut changes: Vec<&Value> = [&line["content"], &line[".c"]]
        .into_iter()
        .filter_map(Value::as_object)
        .flat_map(|field| field.values())
        .filter(|change| change.is_array())
        .collect();
    let time = |change: &Value| change[2].as_f64().unwrap_or(0.0);
    changes.sort_by(|a, b| time(a).total_cmp(&time(b)));

    // Positions count UTF-16 units, as JavaScript's do.
    let mut text: Vec<u16> = Vec::new();
    for op in changes.iter().filter_map(|change| change[1].as_array()).flatten() {
        let args = &op[1];
        let at = (args[2].as_f64().unwrap_or(0.0).max(0.0) as usize).min(text.len());
        match (op[0].as_str(), &args[3]) {
            (Some("i"), Value::String(added)) => {
                text.splice(at..at, added.encode_utf16());
            }
            (Some("d"), count) => {
                let count = count.as_f64().unwrap_or(0.0).max(0.0) as usize;
                text.drain(at..at.saturating_add(count).min(text.len()));
            }
            _ => {}
        }
    }
    String::from_utf16_lossy(&text)
}

/// Bold, italic and underline are pairs of control characters in the text.
fn styled_runs(text: &str) -> Vec<Run> {
    let mut runs = vec![Run::default()];
    for c in text.replace("\r\n", "\n").replace('\r', "\n").replace('\t', "    ").trim_end_matches('\n').chars() {
        let run = runs.last_mut().unwrap();
        if ('\u{1}'..='\u{6}').contains(&c) {
            let mut next = Run { text: String::new(), ..run.clone() };
            let on = c as u32 % 2 == 1;
            match c {
                '\u{1}' | '\u{2}' => next.bold = on,
                '\u{3}' | '\u{4}' => next.italic = on,
                _ => next.underline = on,
            }
            runs.push(next);
        } else if c == '\n' || c >= ' ' {
            run.text.push(c);
        }
    }
    runs.retain(|run| !run.text.is_empty());
    runs
}

/// The title page is free lines; each is known by the way it reads.
fn title_page(lines: &Object) -> TitlePage {
    let mut texts: Vec<(&str, String)> = ordered(lines)
        .into_iter()
        .map(|(kind, line)| (kind, styled_runs(&line_text(line)).into_iter().map(|run| run.text).collect::<String>()))
        .map(|(kind, text)| (kind, text.trim().to_string()))
        .filter(|(_, text)| !text.is_empty())
        .collect();
    let mut page = TitlePage::default();
    if texts.is_empty() {
        return page;
    }
    let title = texts.iter().position(|(kind, _)| kind.eq_ignore_ascii_case("title")).unwrap_or(0);
    page.title = texts.remove(title).1;

    let pattern = |source| Regex::new(source).unwrap();
    let credit_only = pattern(r"(?i)^(written|screenplay|story|teleplay|script|pilot)?\s*(by)$");
    let credit_and_name = pattern(r"(?i)^((?:written|screenplay|story|teleplay|script)\s+by|by)\s+(.+)$");
    let draft = pattern(r"(?i)\bdraft\b");
    let date = pattern(r"(?i)^(\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4})$");
    let copyright = pattern(r"(?i)©|\(c\)|\bcopyright\b");
    let wga = pattern(r"(?i)\bWGA\b");

    let mut rest = texts.into_iter().map(|(_, text)| text).peekable();
    while let Some(text) = rest.next() {
        let uncredited = page.author.is_empty();
        if uncredited && credit_only.is_match(&text) && rest.peek().is_some() {
            page.credit = text;
            page.author = rest.next().unwrap();
        } else if let Some(m) = credit_and_name.captures(&text).filter(|_| uncredited) {
            page.credit = m[1].to_string();
            page.author = m[2].to_string();
        } else if page.draft.is_empty() && draft.is_match(&text) {
            page.draft = text;
        } else if page.draft_date.is_empty() && date.is_match(&text) {
            page.draft_date = text;
        } else if page.copyright.is_empty() && copyright.is_match(&text) {
            page.copyright = text;
        } else if page.wga.is_empty() && wga.is_match(&text) {
            page.wga = text;
        } else {
            append(&mut page.contact, &text);
        }
    }
    page
}
