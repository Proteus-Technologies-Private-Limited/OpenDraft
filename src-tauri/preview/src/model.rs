/// The elements a printed script is made of. Sections and notes are never
/// printed, so they are not here; readers leave them out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    SceneHeading,
    Action,
    Character,
    Dialogue,
    Parenthetical,
    Transition,
    General,
    Shot,
    NewAct,
    EndOfAct,
    Lyrics,
    ShowEpisode,
    CastList,
    /// A script format's own element (sound effect, text message…).
    Custom,
}

impl Kind {
    pub const ALL: [Kind; 14] = [
        Kind::SceneHeading, Kind::Action, Kind::Character, Kind::Dialogue, Kind::Parenthetical,
        Kind::Transition, Kind::General, Kind::Shot, Kind::NewAct, Kind::EndOfAct, Kind::Lyrics,
        Kind::ShowEpisode, Kind::CastList, Kind::Custom,
    ];

    /// The element's name in an OpenDraft document.
    pub fn id(self) -> &'static str {
        match self {
            Kind::SceneHeading => "sceneHeading",
            Kind::Action => "action",
            Kind::Character => "character",
            Kind::Dialogue => "dialogue",
            Kind::Parenthetical => "parenthetical",
            Kind::Transition => "transition",
            Kind::General => "general",
            Kind::Shot => "shot",
            Kind::NewAct => "newAct",
            Kind::EndOfAct => "endOfAct",
            Kind::Lyrics => "lyrics",
            Kind::ShowEpisode => "showEpisode",
            Kind::CastList => "castList",
            Kind::Custom => "customElement",
        }
    }

    pub fn from_id(id: &str) -> Option<Kind> {
        Kind::ALL.into_iter().find(|kind| kind.id() == id)
    }

    /// Part of a speech: the elements a dual-dialogue column holds.
    pub fn is_speech(self) -> bool {
        matches!(self, Kind::Character | Kind::Dialogue | Kind::Parenthetical | Kind::Lyrics)
    }

    pub fn is_uppercase(self) -> bool {
        matches!(
            self,
            Kind::SceneHeading | Kind::Character | Kind::Transition | Kind::Shot | Kind::NewAct
                | Kind::EndOfAct | Kind::ShowEpisode | Kind::CastList
        )
    }

    pub fn is_bold(self) -> bool {
        matches!(self, Kind::SceneHeading | Kind::NewAct | Kind::EndOfAct | Kind::ShowEpisode)
    }

    /// Left and right edges in characters of the 60-column text block, blank
    /// lines above, and alignment: the industry-standard format
    /// (frontend/src/stores/industryStandardTemplate.ts), at 10 characters an inch.
    pub fn layout(self) -> Layout {
        let layout = |left, right, lines_before, align| Layout { left, right, lines_before, align };
        match self {
            Kind::SceneHeading => layout(0, 60, 2, Align::Start),
            Kind::Character => layout(20, 60, 1, Align::Start),
            Kind::Dialogue | Kind::Lyrics => layout(10, 45, 0, Align::Start),
            Kind::Parenthetical => layout(15, 40, 0, Align::Start),
            Kind::Transition => layout(40, 60, 1, Align::End),
            Kind::NewAct | Kind::EndOfAct => layout(0, 60, 2, Align::Center),
            Kind::ShowEpisode => layout(0, 60, 1, Align::Center),
            Kind::General | Kind::CastList => layout(0, 60, 0, Align::Start),
            Kind::Action | Kind::Shot | Kind::Custom => layout(0, 60, 1, Align::Start),
        }
    }
}

pub struct Layout {
    pub left: u32,
    pub right: u32,
    pub lines_before: u32,
    pub align: Align,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Align {
    Start,
    Center,
    End,
}

impl Align {
    pub fn from_name(name: &str) -> Option<Align> {
        match name.to_ascii_lowercase().as_str() {
            "left" => Some(Align::Start),
            "center" => Some(Align::Center),
            "right" => Some(Align::End),
            _ => None,
        }
    }
}

/// Text in one style. Newlines in it are line breaks.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Run {
    pub text: String,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
}

impl Run {
    pub fn plain(text: impl Into<String>) -> Run {
        Run { text: text.into(), ..Run::default() }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Element {
    pub kind: Kind,
    pub runs: Vec<Run>,
    pub align: Option<Align>,
    pub scene_number: Option<String>,
    pub starts_new_page: bool,
}

impl Element {
    pub fn new(kind: Kind, runs: Vec<Run>) -> Element {
        Element { kind, runs, align: None, scene_number: None, starts_new_page: false }
    }

    pub fn text(&self) -> String {
        self.runs.iter().map(|run| run.text.as_str()).collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Block {
    Single(Element),
    /// Two speeches side by side.
    Dual(Vec<Element>, Vec<Element>),
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Script {
    /// The title page's lines from top to bottom, the title first.
    pub title_page: Vec<String>,
    pub blocks: Vec<Block>,
}

/// Leaves out a trailing empty paragraph, which most apps end a file with.
pub fn trim_trailing_empty(blocks: &mut Vec<Block>) {
    while matches!(blocks.last(), Some(Block::Single(e)) if e.text().trim().is_empty()) {
        blocks.pop();
    }
}
