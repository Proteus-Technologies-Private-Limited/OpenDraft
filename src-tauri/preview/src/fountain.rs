//! Fountain, read by the rules of frontend/src/utils/fountainParser.ts.

use crate::model::{Align, Block, Element, Kind, Run, Script};
use crate::title_page::{append, TitlePage};
use regex_lite::Regex;

pub fn parse(text: &str) -> Script {
    let lines = prepare_lines(text);
    let (mut i, title_page) = parse_title_page(&lines);
    let single_spaced = is_single_spaced(&lines);
    let mut parser = Parser { lines: &lines, single_spaced, page_break: false, items: Vec::new() };

    while i < lines.len() {
        i = parser.element(i);
    }

    let mut script = Script { blocks: pair_dual_dialogue(parser.items), ..Script::default() };
    title_page.apply(&mut script);
    script
}

/// Lines without the boneyard and the notes, neither of which is printed. A
/// line that held only a note goes altogether: left blank it would end the
/// speech around it.
fn prepare_lines(text: &str) -> Vec<String> {
    let text = text.replace("\r\n", "\n").replace(['\r', '\u{2028}', '\u{2029}', '\u{85}'], "\n");
    let text = remove_spans(&text, "/*", "*/", |body| body.chars().filter(|&c| c == '\n').collect());
    // A private-use character stands for each note until the lines are split.
    const NOTE: char = '\u{F8FF}';
    remove_spans(&text, "[[", "]]", |_| NOTE.to_string())
        .split('\n')
        .filter_map(|line| {
            if !line.contains(NOTE) {
                return Some(line.to_string());
            }
            let line = line.replace(NOTE, "");
            (!line.trim().is_empty()).then_some(line)
        })
        .collect()
}

/// Replace every `open…close`, delimiters included. An unclosed one is text.
fn remove_spans(text: &str, open: &str, close: &str, replace: impl Fn(&str) -> String) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find(open) {
        let body = &rest[start + open.len()..];
        let Some(end) = body.find(close) else { break };
        out.push_str(&rest[..start]);
        out.push_str(&replace(&body[..end]));
        rest = &body[end + close.len()..];
    }
    out + rest
}

fn parse_title_page(lines: &[String]) -> (usize, TitlePage) {
    let key_value = Regex::new(r"^([A-Za-z][A-Za-z ]*):\s*(.*)$").unwrap();
    let none = || (0, TitlePage::default());
    if !lines.first().is_some_and(|line| key_value.is_match(line)) {
        return none();
    }

    let mut page = TitlePage::default();
    let mut found = false;
    let mut key = String::new();
    let mut next = lines.len();
    for (i, line) in lines.iter().enumerate() {
        if line.trim().is_empty() {
            next = i + 1;
            break;
        }
        if let Some(m) = key_value.captures(line) {
            key = m[1].trim().to_ascii_lowercase();
            let value = m[2].trim();
            if key == "language" {
                // A tag such as "pt-BR"; anything else is a line of the script.
                found |= is_language_tag(value);
            } else if let Some(field) = title_field(&mut page, &key).filter(|_| !value.is_empty()) {
                *field = value.to_string();
                found = true;
            }
        } else if line.starts_with([' ', '\t']) && title_field(&mut page, &key).is_some() {
            append(title_field(&mut page, &key).unwrap(), line.trim());
            found = true;
        } else {
            return none();
        }
    }
    if found { (next, without_emphasis(page)) } else { none() }
}

fn title_field<'a>(page: &'a mut TitlePage, key: &str) -> Option<&'a mut String> {
    Some(match key {
        "title" => &mut page.title,
        "credit" => &mut page.credit,
        "genre" => &mut page.genre,
        "author" | "authors" | "written by" => &mut page.author,
        "source" => &mut page.based_on,
        "draft date" | "date" => &mut page.draft_date,
        "draft" => &mut page.draft,
        "contact" => &mut page.contact,
        "copyright" => &mut page.copyright,
        "notes" => &mut page.notes,
        "wga registration" => &mut page.wga,
        _ => return None,
    })
}

fn is_language_tag(value: &str) -> bool {
    let mut parts = value.split('-');
    let letters = |part: &str| part.bytes().all(|b| b.is_ascii_alphabetic());
    parts.next().is_some_and(|p| (2..=3).contains(&p.len()) && letters(p))
        && parts.all(|p| (2..=8).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_alphanumeric()))
}

/// `Title: **BIG FISH**` is common, and title-page lines are shown plain.
fn without_emphasis(mut page: TitlePage) -> TitlePage {
    for field in [&mut page.title, &mut page.credit, &mut page.author, &mut page.based_on] {
        *field = inline(field).into_iter().map(|run| run.text).collect();
    }
    page
}

/// An element, and whether it is a cue marked `^`: the right of a dual pair.
struct Item {
    element: Element,
    dual: bool,
}

struct Parser<'a> {
    lines: &'a [String],
    single_spaced: bool,
    page_break: bool,
    items: Vec<Item>,
}

impl Parser<'_> {
    /// Read the element at line `i` and return the line after it.
    fn element(&mut self, i: usize) -> usize {
        let line = &self.lines[i];
        let trimmed = line.trim();
        let after = i + 1;

        if trimmed.is_empty() {
            return after;
        }
        if trimmed.len() >= 3 && trimmed.bytes().all(|b| b == b'=') {
            self.page_break = true;
            return after;
        }
        // Sections and synopses are outline, not script.
        if trimmed.starts_with('#') || (trimmed.starts_with('=') && !trimmed.starts_with("==")) {
            return after;
        }
        if let Some(text) = trimmed.strip_prefix('!') {
            self.push(Kind::Action, &action_text(text));
        } else if let Some(text) = trimmed.strip_prefix('~') {
            self.push(Kind::Lyrics, text);
        } else if let Some(text) = forced_heading(trimmed) {
            self.push_heading(text.trim());
        } else if is_scene_heading(trimmed) {
            self.push_heading(trimmed);
        } else if trimmed.len() > 1 && trimmed.starts_with('>') && trimmed.ends_with('<') {
            self.push(Kind::Action, trimmed[1..trimmed.len() - 1].trim()).align = Some(Align::Center);
        } else if let Some(text) = trimmed.strip_prefix('>') {
            self.push(Kind::Transition, text.trim());
        } else if is_transition(trimmed) {
            self.push(Kind::Transition, trimmed);
        } else if let Some(name) = trimmed.strip_prefix('@') {
            return self.speech(name.trim(), after);
        } else if self.is_cue(i, trimmed) {
            return self.speech(trimmed, after);
        } else {
            self.push(Kind::Action, &action_text(line));
        }
        after
    }

    fn push(&mut self, kind: Kind, text: &str) -> &mut Element {
        let mut element = Element::new(kind, inline(text));
        element.starts_new_page = std::mem::take(&mut self.page_break);
        self.items.push(Item { element, dual: false });
        &mut self.items.last_mut().unwrap().element
    }

    fn push_heading(&mut self, text: &str) {
        let numbered = text.strip_suffix('#').and_then(|rest| {
            let (heading, number) = rest.rsplit_once('#')?;
            let valid = !number.is_empty() && number.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.');
            valid.then_some((heading.trim_end(), number))
        });
        let (heading, number) = numbered.map_or((text, None), |(h, n)| (h, Some(n.to_string())));
        self.push(Kind::SceneHeading, heading).scene_number = number;
    }

    /// A cue and the dialogue under it; `i` is the line after the cue.
    fn speech(&mut self, cue: &str, mut i: usize) -> usize {
        let (name, dual) = cue.strip_suffix('^').map_or((cue, false), |name| (name.trim_end(), true));
        self.push(Kind::Character, name);
        self.items.last_mut().unwrap().dual = dual;

        let first = i;
        while let Some(line) = self.lines.get(i) {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                // Two spaces on a blank line keep the speech going.
                if line.len() < 2 {
                    break;
                }
                self.push(Kind::Dialogue, "");
            } else if trimmed.starts_with('#') || (self.single_spaced && i > first && self.opens_element(i)) {
                break;
            } else if trimmed.starts_with('(') && trimmed.ends_with(')') {
                self.push(Kind::Parenthetical, trimmed);
            } else if let Some(text) = trimmed.strip_prefix('~') {
                self.push(Kind::Lyrics, text);
            } else {
                self.push(Kind::Dialogue, trimmed);
            }
            i += 1;
        }
        i
    }

    fn is_cue(&self, i: usize, trimmed: &str) -> bool {
        is_all_caps(without_caret(trimmed))
            && if self.single_spaced {
                looks_like_cue(trimmed) && self.next_line(i).is_some_and(|next| !opens_hard_element(next))
            } else {
                (i == 0 || self.lines[i - 1].trim().is_empty()) && self.next_line(i).is_some()
            }
    }

    /// In single-spaced text a speech ends where the next element begins.
    fn opens_element(&self, i: usize) -> bool {
        let trimmed = self.lines[i].trim();
        opens_hard_element(trimmed)
            || (is_all_caps(without_caret(trimmed)) && looks_like_cue(trimmed) && self.next_line(i).is_some())
    }

    fn next_line(&self, i: usize) -> Option<&str> {
        self.lines.get(i + 1).map(|line| line.trim()).filter(|line| !line.is_empty())
    }
}

fn without_caret(line: &str) -> &str {
    line.strip_suffix('^').map_or(line, str::trim_end)
}

fn without_parentheses(line: &str) -> String {
    match (line.find('('), line.rfind(')')) {
        (Some(open), Some(close)) if open < close => format!("{}{}", &line[..open], &line[close + 1..]),
        _ => line.to_string(),
    }
}

fn is_all_caps(line: &str) -> bool {
    let name = without_parentheses(line);
    name.bytes().any(|b| b.is_ascii_uppercase()) && name == name.to_uppercase()
}

fn looks_like_cue(line: &str) -> bool {
    let name = without_parentheses(line);
    let name = without_caret(name.trim()).trim();
    !name.is_empty() && name.encode_utf16().count() <= 45 && !name.ends_with(['.', ',', '!', '?', ';', ':', '—', '-'])
}

fn forced_heading(line: &str) -> Option<&str> {
    line.strip_prefix('.').filter(|rest| !rest.is_empty() && !rest.starts_with('.'))
}

fn is_scene_heading(line: &str) -> bool {
    let upper = line.to_uppercase();
    ["INT.", "EXT.", "EST.", "I/E."].iter().any(|opening| upper.starts_with(opening))
}

fn is_transition(line: &str) -> bool {
    line.strip_suffix("TO:").is_some_and(|rest| {
        !rest.is_empty() && rest.chars().all(|c| c.is_ascii_uppercase() || c.is_whitespace())
    })
}

fn opens_hard_element(line: &str) -> bool {
    line.is_empty()
        || line.starts_with(['!', '@', '>', '=', '#'])
        || forced_heading(line).is_some()
        || is_scene_heading(line)
        || is_transition(line)
}

fn is_single_spaced(lines: &[String]) -> bool {
    let filled = |line: &String| !line.trim().is_empty();
    match (lines.iter().position(filled), lines.iter().rposition(filled)) {
        (Some(first), Some(last)) => first < last && lines[first..=last].iter().all(filled),
        _ => false,
    }
}

/// Action keeps the writer's indentation, with tabs as four spaces.
fn action_text(line: &str) -> String {
    line.replace('\t', "    ").trim_end().to_string()
}

/// Put each cue marked `^` beside the speech before it.
fn pair_dual_dialogue(items: Vec<Item>) -> Vec<Block> {
    let mut blocks: Vec<Block> = Vec::new();
    let mut items = items.into_iter().peekable();
    while let Some(Item { element, dual }) = items.next() {
        if !dual {
            blocks.push(Block::Single(element));
            continue;
        }
        let mut right = vec![element];
        while let Some(next) = items.next_if(|next| next.element.kind.is_speech() && next.element.kind != Kind::Character) {
            right.push(next.element);
        }
        let speech = |block: &Block| matches!(block, Block::Single(e) if e.kind.is_speech());
        let start = blocks.iter().rposition(|block| !speech(block)).map_or(0, |last| last + 1);
        let left: Vec<Element> = blocks
            .drain(start..)
            .map(|block| match block {
                Block::Single(element) => element,
                Block::Dual(..) => unreachable!("only single blocks are speech"),
            })
            .collect();
        if left.is_empty() {
            blocks.extend(right.into_iter().map(Block::Single));
        } else {
            blocks.push(Block::Dual(left, right));
        }
    }
    blocks
}

/// Fountain's `*italic*`, `**bold**`, `***both***` and `_underline_`.
fn inline(text: &str) -> Vec<Run> {
    // Pairing delimiters is quadratic; no paragraph of a script is this long.
    if text.len() > 8_000 {
        return vec![Run::plain(text)];
    }
    // An escaped delimiter is held as a control character while pairs are found.
    let protected = text.replace("\\\\", "\u{13}").replace("\\*", "\u{11}").replace("\\_", "\u{12}");
    let mut runs = Vec::new();
    split_emphasis(&protected, Run::default(), &mut runs);
    for run in &mut runs {
        run.text = run.text.replace('\u{11}', "*").replace('\u{12}', "_").replace('\u{13}', "\\");
    }
    runs
}

fn split_emphasis(mut text: &str, style: Run, runs: &mut Vec<Run>) {
    while let Some((start, marker, inner)) = first_emphasis(text) {
        push_run(&text[..start], &style, runs);
        let mut inner_style = style.clone();
        inner_style.underline |= marker == "_";
        inner_style.bold |= marker.len() >= 2;
        inner_style.italic |= marker == "*" || marker == "***";
        split_emphasis(inner, inner_style, runs);
        text = &text[start + inner.len() + 2 * marker.len()..];
    }
    push_run(text, &style, runs);
}

fn push_run(text: &str, style: &Run, runs: &mut Vec<Run>) {
    if !text.is_empty() {
        runs.push(Run { text: text.to_string(), ..style.clone() });
    }
}

/// The leftmost well-formed run: its start, its delimiter and what it holds.
/// At one position the longest delimiter wins.
fn first_emphasis(text: &str) -> Option<(usize, &'static str, &str)> {
    ["***", "**", "*", "_"]
        .into_iter()
        .filter_map(|marker| emphasis(text, marker).map(|(start, inner)| (start, marker, inner)))
        .reduce(|best, next| if next.0 < best.0 { next } else { best })
}

fn emphasis<'a>(text: &'a str, marker: &str) -> Option<(usize, &'a str)> {
    // One closing search per call: with no closing delimiter after the first
    // opening one there is none after a later one either.
    for (start, _) in text.match_indices(&marker[..1]) {
        let Some(body) = text[start..].strip_prefix(marker) else { continue };
        if !body.starts_with(|c: char| !c.is_whitespace()) {
            continue;
        }
        let mut found_any = false;
        let first = body.chars().next().map_or(0, char::len_utf8);
        let mut at = first;
        while let Some(offset) = body[at..].find(marker) {
            found_any = true;
            let end = at + offset;
            if !body[..end].ends_with(char::is_whitespace) {
                return Some((start, &body[..end]));
            }
            at = end + 1;
        }
        if !found_any {
            return None;
        }
    }
    None
}
