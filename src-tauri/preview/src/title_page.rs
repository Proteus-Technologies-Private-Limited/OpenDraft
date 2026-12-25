use crate::model::Script;

/// The fields a title page is filled in from, and the lines they print as:
/// `buildTitlePageBlocks` in frontend/src/utils/titlePageBlocks.ts.
#[derive(Default, Debug)]
pub struct TitlePage {
    pub title: String,
    pub genre: String,
    pub credit: String,
    pub author: String,
    pub based_on: String,
    pub draft: String,
    pub draft_date: String,
    pub contact: String,
    pub copyright: String,
    pub wga: String,
    pub notes: String,
}

impl TitlePage {
    pub fn into_lines(self) -> Vec<String> {
        let mut by_line = vec![self.genre.trim()];
        if !self.author.trim().is_empty() {
            let credit = self.credit.trim();
            by_line.push(if credit.is_empty() { "Written by" } else { credit });
            by_line.push(self.author.trim());
            by_line.push(self.based_on.trim());
        }
        let blocks = [
            self.title.trim().to_string(),
            join(&by_line, "\n"),
            join(&[self.draft.trim(), self.draft_date.trim()], " - "),
            self.contact.trim().to_string(),
            join(&[self.copyright.trim(), self.wga.trim()], "\n"),
            self.notes.trim().to_string(),
        ];
        blocks.into_iter().filter(|line| !line.is_empty()).collect()
    }

    pub fn apply(self, script: &mut Script) {
        script.title_page = self.into_lines();
    }
}

fn join(parts: &[&str], separator: &str) -> String {
    parts.iter().filter(|part| !part.is_empty()).copied().collect::<Vec<_>>().join(separator)
}

/// Add a line to a field that may already hold some.
pub fn append(field: &mut String, line: &str) {
    if !field.is_empty() {
        field.push('\n');
    }
    field.push_str(line);
}
