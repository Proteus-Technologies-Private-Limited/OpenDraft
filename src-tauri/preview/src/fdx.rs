//! Final Draft, read by the rules of frontend/src/utils/fdxParser.ts.

use crate::model::{Align, Block, Element, Kind, Run, Script};
use crate::title_page::{append, TitlePage};
use regex_lite::Regex;
use roxmltree::Node;

pub fn parse(root: Node) -> Script {
    let mut script = Script::default();
    if let Some(page) = child(root, "TitlePage").and_then(|page| child(page, "Content")) {
        title_page(page).apply(&mut script);
    }
    let Some(content) = child(root, "Content") else { return script };
    for node in content.children() {
        match node.tag_name().name() {
            "Paragraph" => script.blocks.extend(paragraph(node).map(Block::Single)),
            "DualDialogue" => {
                let speeches: Vec<Element> = node.children().filter(|n| n.has_tag_name("Paragraph")).filter_map(paragraph).collect();
                let cues: Vec<usize> = (0..speeches.len()).filter(|&i| speeches[i].kind == Kind::Character).collect();
                match cues[..] {
                    [_, second, ..] => {
                        let mut left = speeches;
                        let right = left.split_off(second);
                        script.blocks.push(Block::Dual(left, right));
                    }
                    _ => script.blocks.extend(speeches.into_iter().map(Block::Single)),
                }
            }
            _ => {}
        }
    }
    script
}

fn child<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    node.children().find(|n| n.has_tag_name(name))
}

/// None for Final Draft's outline, which belongs to its Beat Board.
fn paragraph(node: Node) -> Option<Element> {
    let kind = match node.attribute("Type").unwrap_or("General") {
        "Outline 1" | "Outline 2" | "Outline 3" | "Outline 4" | "Outline Body" | "Summary" | "Note" => return None,
        "Scene Heading" | "Slug" => Kind::SceneHeading,
        "Action" | "Scene Action" => Kind::Action,
        "Character" => Kind::Character,
        "Dialogue" | "Dialog" => Kind::Dialogue,
        "Parenthetical" => Kind::Parenthetical,
        "Transition" => Kind::Transition,
        "Shot" => Kind::Shot,
        "New Act" => Kind::NewAct,
        "End of Act" => Kind::EndOfAct,
        "Lyrics" | "Singing" => Kind::Lyrics,
        "Show/Episode" => Kind::ShowEpisode,
        "Cast List" => Kind::CastList,
        "Sound Effect" | "SoundEffect" | "SFX" | "Music Cue" | "MusicCue" | "Stage Direction" | "StageDirection"
        | "Scene Characters" | "Text Message" => Kind::Custom,
        _ => Kind::General,
    };
    let runs = node.children().filter(|n| n.has_tag_name("Text")).filter_map(run).collect();
    let mut element = Element::new(kind, runs);
    element.align = node.attribute("Alignment").and_then(Align::from_name);
    element.starts_new_page = node.attribute("StartsNewPage") == Some("Yes");
    if kind == Kind::SceneHeading {
        element.scene_number = node.attribute("Number").filter(|n| !n.is_empty()).map(str::to_string);
    }
    Some(element)
}

fn run(node: Node) -> Option<Run> {
    let text = text_of(node);
    if text.is_empty() {
        return None;
    }
    let has = |name: &str| node.attribute("Style").unwrap_or("").split('+').any(|style| style.trim() == name);
    Some(Run { text, bold: has("Bold"), italic: has("Italic"), underline: has("Underline") })
}

fn text_of(node: Node) -> String {
    let text: String = node.descendants().filter(|n| n.is_text()).filter_map(|n| n.text()).collect();
    text.replace("\r\n", "\n").replace('\r', "\n")
}

/// Final Draft names no title-page fields, so each line is known by its look.
fn title_page(content: Node) -> TitlePage {
    let lines: Vec<String> = content
        .descendants()
        .filter(|n| n.has_tag_name("Paragraph"))
        .filter_map(|p| p.descendants().find(|n| n.has_tag_name("Text")))
        .map(|text| text_of(text).trim().to_string())
        .filter(|text| !text.is_empty())
        .collect();
    let pattern = |source| Regex::new(source).unwrap();
    let credit = pattern(r"(?i)^(written\s+by|by)$");
    let genre = pattern(r"(?i)\b(play|comedy|drama|tragedy|tragicomedy|musical|farce|melodrama|opera|operetta|revue|monologue|thriller|satire|romance|fantasy|mystery|pantomime|in\s+(one|two|three|four|five|\d+)\s+acts?)\b");
    let source = pattern(r"(?i)^(based\s+on|from)");
    let contact = pattern(r"(?i)@|\.com|phone|\d{3}[-.)\s]\d{3}");

    let mut page = TitlePage { title: lines.first().cloned().unwrap_or_default(), ..TitlePage::default() };
    let mut i = 1;
    while i < lines.len() {
        let line = &lines[i];
        let next = lines.get(i + 1);
        if i == 1 && next.is_some_and(|l| credit.is_match(l)) && genre.is_match(line) {
            page.genre = line.clone();
        } else if let Some(author) = next.filter(|_| credit.is_match(line)) {
            page.author = author.clone();
            i += 1;
        } else if source.is_match(line) {
            page.based_on = line.clone();
        } else if line.contains('©') || line.to_lowercase().contains("copyright") {
            page.copyright = line.clone();
        } else if line.to_lowercase().contains("draft") {
            page.draft = line.clone();
        } else if contact.is_match(line) {
            append(&mut page.contact, line);
        }
        i += 1;
    }
    page
}
