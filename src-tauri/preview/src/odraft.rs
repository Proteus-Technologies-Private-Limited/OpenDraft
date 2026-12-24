//! OpenDraft's own .odraft: JSON holding the editor's document.

use crate::model::{Align, Block, Element, Kind, Run, Script};
use crate::PreviewError;
use serde::Deserialize;
use serde_json::Value;

/// Only what a preview shows; the embedded pictures are skipped unread.
#[derive(Deserialize)]
struct File {
    format: Option<String>,
    content: Value,
    /// A crash backup of an early version is the bare document.
    #[serde(rename = "type")]
    node_type: Option<String>,
    #[serde(rename = "_sceneNumbersVisible")]
    bare_numbers: Option<bool>,
}

pub fn parse(text: &str) -> Result<Script, PreviewError> {
    let file: File = serde_json::from_str(text).map_err(|_| PreviewError("malformed JSON"))?;
    let (nodes, numbered) = if file.format.as_deref() == Some("opendraft-script") {
        (&file.content["content"], file.content["_sceneNumbersVisible"].as_bool())
    } else if file.node_type.as_deref() == Some("doc") {
        (&file.content, file.bare_numbers)
    } else {
        return Err(PreviewError("not a screenplay"));
    };

    let mut script = Script::default();
    for node in children(nodes) {
        read_block(node, &mut script);
    }
    if numbered != Some(true) {
        for block in &mut script.blocks {
            if let Block::Single(element) = block {
                element.scene_number = None;
            }
        }
    }
    Ok(script)
}

fn children(nodes: &Value) -> impl Iterator<Item = &Value> {
    nodes.as_array().into_iter().flatten()
}

fn type_of(node: &Value) -> &str {
    node["type"].as_str().unwrap_or("")
}

fn read_block(node: &Value, script: &mut Script) {
    match type_of(node) {
        "titlePage" => {
            let text = element(Kind::General, node).text();
            if !text.trim().is_empty() {
                script.title_page.push(text.trim().to_string());
            }
        }
        "section" | "note" | "screenplayImage" => {}
        "dualDialogue" => {
            let mut columns = children(&node["content"]).map(|column| {
                children(&column["content"])
                    .map(|speech| element(Kind::from_id(type_of(speech)).unwrap_or(Kind::Dialogue), speech))
                    .collect()
            });
            let (left, right) = (columns.next().unwrap_or_default(), columns.next().unwrap_or_default());
            script.blocks.push(Block::Dual(left, right));
        }
        kind => match Kind::from_id(kind) {
            Some(kind) => script.blocks.push(Block::Single(element(kind, node))),
            // A container this does not know, such as an AV table: its text in order.
            None => {
                let inline = children(&node["content"]).any(|child| matches!(type_of(child), "text" | "hardBreak"));
                if inline {
                    script.blocks.push(Block::Single(element(Kind::General, node)));
                } else {
                    children(&node["content"]).for_each(|child| read_block(child, script));
                }
            }
        },
    }
}

fn element(kind: Kind, node: &Value) -> Element {
    let runs = children(&node["content"])
        .filter_map(|inline| {
            if type_of(inline) == "hardBreak" {
                return Some(Run::plain("\n"));
            }
            let marked = |name: &str| children(&inline["marks"]).any(|mark| type_of(mark) == name);
            Some(Run {
                text: inline["text"].as_str()?.to_string(),
                bold: marked("bold"),
                italic: marked("italic"),
                underline: marked("underline"),
            })
        })
        .collect();
    let attrs = &node["attrs"];
    let mut element = Element::new(kind, runs);
    element.align = attrs["textAlign"].as_str().and_then(Align::from_name);
    element.starts_new_page = attrs["startsNewPage"].as_bool() == Some(true);
    element.scene_number = match &attrs["sceneNumber"] {
        Value::String(number) if !number.is_empty() => Some(number.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    };
    element
}
