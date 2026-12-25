//! Open Screenplay Format, and Fade In's document.xml, which is the same
//! thing: read by the rules of frontend/src/utils/osfParser.ts. The revisions
//! of the format spell their attributes differently, so names match loosely.

use crate::model::{trim_trailing_empty, Align, Block, Element, Kind, Run, Script};
use crate::title_page::{append, TitlePage};
use regex_lite::Regex;
use roxmltree::Node;
use std::collections::HashMap;
use std::iter::Peekable;

const BASE_STYLE: [&str; 2] = ["basestylename", "basestyle"];

pub fn parse(root: Node) -> Script {
    // Before 2.0 the formatting is tags escaped into the text.
    let legacy = attr(root, &["version"]).and_then(|v| v.trim().parse::<u32>().ok()).is_none_or(|v| v < 20);
    let styles = Styles::read(root);
    let mut script = Script::default();
    title_page(root, legacy).apply(&mut script);

    let mut items = child(root, "paragraphs")
        .into_iter()
        .flat_map(|paragraphs| children(paragraphs, "para"))
        .map(|para| paragraph(para, &styles, legacy))
        .collect::<Vec<_>>()
        .into_iter()
        .peekable();

    // The cue marked dual is the left one; the speech after it goes beside it.
    while let Some((element, dual)) = items.next() {
        if !dual || element.kind != Kind::Character {
            script.blocks.push(Block::Single(element));
            continue;
        }
        let left = speech(element, &mut items);
        match items.next_if(|(next, _)| next.kind == Kind::Character) {
            Some((cue, _)) => script.blocks.push(Block::Dual(left, speech(cue, &mut items))),
            None => script.blocks.extend(left.into_iter().map(Block::Single)),
        }
    }
    trim_trailing_empty(&mut script.blocks);
    script
}

/// A cue and the parentheticals and dialogue after it.
fn speech(cue: Element, items: &mut Peekable<impl Iterator<Item = (Element, bool)>>) -> Vec<Element> {
    let mut elements = vec![cue];
    while let Some((next, _)) = items.next_if(|(e, _)| matches!(e.kind, Kind::Dialogue | Kind::Parenthetical)) {
        elements.push(next);
    }
    elements
}

fn children<'a, 'i: 'a>(node: Node<'a, 'i>, name: &'static str) -> impl Iterator<Item = Node<'a, 'i>> {
    node.children().filter(move |n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case(name))
}

fn child<'a, 'i: 'a>(node: Node<'a, 'i>, name: &'static str) -> Option<Node<'a, 'i>> {
    children(node, name).next()
}

fn attr<'a>(node: Node<'a, '_>, names: &[&str]) -> Option<&'a str> {
    names.iter().find_map(|name| node.attributes().find(|a| a.name().eq_ignore_ascii_case(name)).map(|a| a.value()))
}

fn is_true(node: Node, names: &[&str]) -> bool {
    attr(node, names).is_some_and(|v| v == "1" || v.eq_ignore_ascii_case("true"))
}

fn builtin(index: Option<&str>) -> Option<Kind> {
    const KINDS: [Kind; 8] = [
        Kind::General, Kind::SceneHeading, Kind::Action, Kind::Character,
        Kind::Parenthetical, Kind::Dialogue, Kind::Transition, Kind::Shot,
    ];
    KINDS.get(index?.trim().parse::<usize>().ok()?).copied()
}

/// Each style's built-in element, if it states one, and the style it extends.
struct Styles(HashMap<String, (Option<Kind>, Option<String>)>);

impl Styles {
    fn read(root: Node) -> Styles {
        let styles = child(root, "styles").into_iter().flat_map(|styles| children(styles, "style"));
        Styles(
            styles
                .filter_map(|style| {
                    let kind = builtin(attr(style, &["builtin_index", "builtInIndex"]));
                    let base = attr(style, &BASE_STYLE).map(str::to_lowercase);
                    Some((attr(style, &["name"])?.to_lowercase(), (kind, base)))
                })
                .collect(),
        )
    }

    fn kind(&self, name: &str) -> Kind {
        let mut name = name.to_lowercase();
        // As many steps as there are styles: one may extend itself in a circle.
        for _ in 0..=self.0.len() {
            let style = self.0.get(&name);
            if let Some(kind) = style.and_then(|(kind, _)| *kind).or_else(|| named_kind(&name)) {
                return kind;
            }
            let Some((_, Some(base))) = style else { break };
            name = base.clone();
        }
        Kind::Action
    }
}

fn named_kind(name: &str) -> Option<Kind> {
    Some(match name {
        "normal text" | "title" | "heading" | "left column" | "right column" => Kind::General,
        "scene heading" | "slug" | "slugline" => Kind::SceneHeading,
        "action" => Kind::Action,
        "character" => Kind::Character,
        "parenthetical" => Kind::Parenthetical,
        "dialogue" | "dialog" => Kind::Dialogue,
        "transition" => Kind::Transition,
        "shot" => Kind::Shot,
        "lyrics" | "lyric" => Kind::Lyrics,
        _ => return None,
    })
}

/// A paragraph, and whether it is marked as dual dialogue.
fn paragraph(para: Node, styles: &Styles, legacy: bool) -> (Element, bool) {
    let style = child(para, "style");
    let kind = style.map_or(Kind::Action, |style| {
        match attr(style, &BASE_STYLE).or_else(|| attr(style, &["name"])) {
            Some(name) => styles.kind(name),
            None => builtin(attr(style, &["builtin_index", "builtInIndex"])).unwrap_or(Kind::Action),
        }
    });

    let mut runs: Vec<Run> = children(para, "text").flat_map(|text| text_runs(text, legacy)).collect();
    if kind == Kind::Parenthetical {
        add_parentheses(&mut runs);
    }
    let mut element = Element::new(kind, runs);
    if kind == Kind::SceneHeading {
        element.scene_number =
            attr(para, &["scene_number", "sceneNumber", "number"]).filter(|n| !n.is_empty()).map(str::to_string);
    }
    let Some(style) = style else { return (element, false) };
    element.align = attr(style, &["align"]).and_then(Align::from_name);
    element.starts_new_page = is_true(style, &["pagebreakbefore"]);
    (element, is_true(style, &["dualdialogue"]))
}

/// The format stores "(excited)" without its brackets.
fn add_parentheses(runs: &mut [Run]) {
    let flat: String = runs.iter().map(|run| run.text.as_str()).collect();
    let flat = flat.trim();
    if flat.is_empty() || flat.starts_with('(') || flat.ends_with(')') {
        return;
    }
    if let Some(first) = runs.first_mut() {
        first.text.insert(0, '(');
    }
    if let Some(last) = runs.last_mut() {
        last.text.push(')');
    }
}

fn text_runs(node: Node, legacy: bool) -> Vec<Run> {
    let text: String = node.descendants().filter(|n| n.is_text()).filter_map(|n| n.text()).collect();
    let text = text.replace("\r\n", "\n").replace('\r', "\n");
    if legacy && text.contains('<') {
        return legacy_runs(&text);
    }
    if text.is_empty() {
        return Vec::new();
    }
    vec![Run {
        text,
        bold: is_true(node, &["bold"]),
        italic: is_true(node, &["italic"]),
        underline: is_true(node, &["underline"]),
    }]
}

fn legacy_runs(text: &str) -> Vec<Run> {
    let tag = Regex::new(r#"(?i)<(/?)(b|i|u|s|strike|br|font|size|bgcolor)(?:="[^"]*")?>"#).unwrap();
    let mut runs = Vec::new();
    let mut style = Run::default();
    let mut push = |text: &str, style: &Run| {
        if !text.is_empty() {
            runs.push(Run { text: text.to_string(), ..style.clone() });
        }
    };
    let mut at = 0;
    for m in tag.captures_iter(text) {
        let whole = m.get(0).unwrap();
        push(&text[at..whole.start()], &style);
        at = whole.end();
        let opening = m[1].is_empty();
        match m[2].to_ascii_lowercase().as_str() {
            "b" => style.bold = opening,
            "i" => style.italic = opening,
            "u" => style.underline = opening,
            "br" if opening => push("\n", &style),
            _ => {}
        }
    }
    push(&text[at..], &style);
    runs
}

fn title_page(root: Node, legacy: bool) -> TitlePage {
    let mut page = TitlePage::default();
    if let Some(info) = child(root, "info") {
        let value = |names: &[&str]| attr(info, names).unwrap_or("").trim().to_string();
        page.title = value(&["title"]);
        page.based_on = value(&["subtitle"]);
        page.author = value(&["written_by", "writtenBy"]);
        page.copyright = value(&["copyright"]);
        page.contact = value(&["contact"]);
        page.draft = value(&["drafts", "draft"]);
    }
    let Some(laid_out) = child(root, "titlepage") else { return page };

    let mut loose: Vec<String> = Vec::new();
    // Fade In writes the credit unmarked on the line above the author.
    let mut above: Option<String> = None;
    for para in children(laid_out, "para") {
        let text: String = children(para, "text").flat_map(|t| text_runs(t, legacy)).map(|run| run.text).collect();
        let text = text.trim();
        if text.is_empty() {
            continue;
        }
        let bookmark = attr(para, &["bookmark"]).unwrap_or("").to_lowercase();
        let is_author = matches!(bookmark.as_str(), "author" | "authors");
        if is_author && page.credit.is_empty() {
            page.credit = above.take().unwrap_or_default();
        }
        loose.extend(above.take());
        match bookmark.as_str() {
            "title" => append(&mut page.title, text),
            "subtitle" => append(&mut page.based_on, text),
            "credit" => append(&mut page.credit, text),
            "author" | "authors" => append(&mut page.author, text),
            "copyright" => append(&mut page.copyright, text),
            "draft" => append(&mut page.draft, text),
            "contact" => append(&mut page.contact, text),
            "notes" => append(&mut page.notes, text),
            _ => above = Some(text.to_string()),
        }
    }
    loose.extend(above);
    loose.retain(|line| !is_placeholder(line));

    let named = [
        &page.title, &page.based_on, &page.credit, &page.author, &page.copyright, &page.draft, &page.contact, &page.notes,
    ];
    let filled: Vec<&String> = named.into_iter().filter(|text| !text.is_empty()).collect();
    if filled.is_empty() && !loose.is_empty() {
        page.title = loose.remove(0);
    } else if filled.iter().all(|text| is_placeholder(text)) && loose.is_empty() {
        // The page every new Fade In document starts with, never filled in.
        return TitlePage::default();
    }
    if !loose.is_empty() {
        append(&mut page.notes, &loose.join("\n"));
    }
    page
}

const PLACEHOLDERS: [&str; 5] = ["title", "written by", "author's name", "draft information", "contact information"];

fn is_placeholder(text: &str) -> bool {
    let line = text.replace('\u{2019}', "'").split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase();
    PLACEHOLDERS.contains(&line.as_str())
        || line.strip_prefix("copyright (c) ").is_some_and(|year| year.len() == 4 && year.bytes().all(|b| b.is_ascii_digit()))
}
