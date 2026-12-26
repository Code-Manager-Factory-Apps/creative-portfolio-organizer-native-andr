//! Offline, deterministic suggestions derived from inspected file evidence.
//!
//! This module deliberately stores generated values separately from user edits:
//! refreshing evidence may replace suggestions, but never an override.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum VerifiedKind {
    Image,
    Audio,
    Text,
    Pdf,
    Other,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct MediaFacts {
    /// Dimensions measured from the decoded image, not parsed from its name.
    pub image_dimensions: Option<(u32, u32)>,
    /// Duration measured by the local media inspector, in whole seconds.
    pub duration_seconds: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FileEvidence {
    /// A content/signature-verified kind. File extensions do not override it.
    pub verified_kind: VerifiedKind,
    pub title: Option<String>,
    pub filename: Option<String>,
    pub text: Option<String>,
    pub facts: MediaFacts,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SuggestionProvenance {
    pub rule: String,
    /// Short labels for the inspected evidence that led to this suggestion.
    pub evidence: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SuggestedField<T> {
    pub value: T,
    pub provenance: SuggestionProvenance,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PieceSuggestions {
    pub collection: SuggestedField<String>,
    pub description: SuggestedField<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct UserOverrides {
    pub collection: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EditablePiece {
    pub suggestions: PieceSuggestions,
    pub overrides: UserOverrides,
}

impl EditablePiece {
    pub fn effective_collection(&self) -> &str {
        self.overrides.collection.as_deref().unwrap_or(&self.suggestions.collection.value)
    }

    pub fn effective_description(&self) -> &str {
        self.overrides.description.as_deref().unwrap_or(&self.suggestions.description.value)
    }

    /// Replace generated values from current evidence and retain all user edits.
    pub fn refresh(&mut self, evidence: &FileEvidence) {
        self.suggestions = suggest(evidence);
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Layout {
    Editorial,
    GalleryGrid,
    MinimalList,
    Cinematic,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct ContentMix {
    pub poems_or_texts: usize,
    pub images: usize,
    pub recordings: usize,
}

/// Deterministic tie order: dominant content wins; mixed/small portfolios use a list.
pub fn suggest_layout(mix: ContentMix) -> SuggestedField<Layout> {
    let total = mix.poems_or_texts + mix.images + mix.recordings;
    let (value, rule) = if total == 0 {
        (Layout::MinimalList, "layout.empty")
    } else if mix.recordings > mix.images && mix.recordings > mix.poems_or_texts {
        (Layout::Cinematic, "layout.recordings-dominate")
    } else if mix.images > mix.recordings && mix.images > mix.poems_or_texts {
        (Layout::GalleryGrid, "layout.images-dominate")
    } else if mix.poems_or_texts > mix.images && mix.poems_or_texts > mix.recordings {
        (Layout::Editorial, "layout.text-dominates")
    } else if total >= 4 && mix.recordings > 0 && mix.images == 0 && mix.poems_or_texts == 0 {
        (Layout::Cinematic, "layout.recording-collection")
    } else {
        (Layout::MinimalList, "layout.mixed-or-sparse")
    };
    SuggestedField { value, provenance: SuggestionProvenance { rule: rule.into(), evidence: vec![format!("{} text", mix.poems_or_texts), format!("{} images", mix.images), format!("{} recordings", mix.recordings)] } }
}

pub fn suggest(evidence: &FileEvidence) -> PieceSuggestions {
    let (collection, collection_rule, collection_evidence) = collection_for(evidence);
    let (description, description_rule, description_evidence) = description_for(evidence, &collection);
    PieceSuggestions {
        collection: SuggestedField { value: collection, provenance: SuggestionProvenance { rule: collection_rule.into(), evidence: collection_evidence } },
        description: SuggestedField { value: description, provenance: SuggestionProvenance { rule: description_rule.into(), evidence: description_evidence } },
    }
}

fn collection_for(e: &FileEvidence) -> (String, &'static str, Vec<String>) {
    match e.verified_kind {
        VerifiedKind::Image => {
            let token = filename_tokens(e.filename.as_deref().unwrap_or(""));
            let is_art = ["painting", "paintings", "digital", "illustration", "artwork"].iter().any(|t| token.contains(t));
            (if is_art { "Digital Paintings" } else { "Images" }.into(), if is_art { "collection.image-art-cue" } else { "collection.verified-image" }, vec!["verified image".into(), if is_art { "art cue in filename" } else { "no art cue" }.into()])
        }
        VerifiedKind::Audio => ("Audio Recordings".into(), "collection.verified-audio", vec!["verified audio".into()]),
        VerifiedKind::Text => {
            let text = e.text.as_deref().unwrap_or("");
            if has_verse_structure(text) || lyric_cue(e.title.as_deref(), e.filename.as_deref()) {
                let rule = if has_verse_structure(text) { "collection.verse-structure" } else { "collection.poetry-title-cue" };
                ("Poetry".into(), rule, vec![format!("{} separated stanzas", stanza_count(text))])
            } else {
                ("Writing".into(), "collection.verified-text", vec!["verified text".into()])
            }
        }
        VerifiedKind::Pdf => ("Documents".into(), "collection.verified-pdf", vec!["verified PDF".into()]),
        VerifiedKind::Other => ("Other Work".into(), "collection.verified-other", vec!["verified file type".into()]),
    }
}

fn description_for(e: &FileEvidence, collection: &str) -> (String, &'static str, Vec<String>) {
    let title = clean_label(e.title.as_deref().filter(|s| !s.trim().is_empty()).or(e.filename.as_deref()).unwrap_or("Untitled work"));
    match e.verified_kind {
        VerifiedKind::Text => {
            let text = e.text.as_deref().unwrap_or("");
            let stanza_count = stanza_count(text);
            if has_verse_structure(text) || lyric_cue(e.title.as_deref(), e.filename.as_deref()) {
                let excerpt = opening_excerpt(text);
                let poem_kind = if stanza_count > 0 { format!("a {stanza_count}-stanza poem") } else { "a poem".into() };
                let structure = format!("{poem_kind}{}", if excerpt.is_empty() { String::new() } else { format!(" opening “{excerpt}”") });
                let line = if e.title.as_deref().is_some_and(|s| !s.trim().is_empty()) {
                    format!("{title} is {structure}.")
                } else {
                    format!("A work in {collection} is {structure}.")
                };
                (line, "description.poem-structure", vec!["stanza breaks".into(), if excerpt.is_empty() { "no readable opening line".into() } else { "opening text".into() }])
            } else {
                let excerpt = opening_excerpt(text);
                if excerpt.is_empty() {
                    (format!("{title} is a text piece in {collection}."), "description.text-facts", vec!["verified text".into()])
                } else {
                    (format!("{title} is text in {collection}; it begins “{excerpt}”."), "description.text-opening", vec!["verified text".into(), "opening text".into()])
                }
            }
        }
        VerifiedKind::Image => {
            let dimension_fact = e.facts.image_dimensions.map(|(w,h)| format!(" ({w} × {h} px)")).unwrap_or_default();
            (format!("{title} is an image{dimension_fact} in {collection}."), "description.image-facts", vec!["verified image".into(), if e.facts.image_dimensions.is_some() { "decoded dimensions".into() } else { "dimensions unavailable".into() }])
        }
        VerifiedKind::Audio => {
            let line = match e.facts.duration_seconds {
                Some(seconds) => format!("{title} is a {} recording in {collection}.", format_duration(seconds)),
                None => format!("{title} is an audio recording in {collection}."),
            };
            (line, "description.audio-facts", vec!["verified audio".into(), if e.facts.duration_seconds.is_some() { "measured duration".into() } else { "duration unavailable".into() }])
        }
        VerifiedKind::Pdf => (format!("{title} is a PDF document in {collection}."), "description.pdf-facts", vec!["verified PDF".into()]),
        VerifiedKind::Other => (format!("{title} is a file in {collection}."), "description.other-facts", vec!["verified file type".into()]),
    }
}

fn stanza_count(text: &str) -> usize {
    let mut count = 0;
    let mut in_stanza = false;
    for line in text.lines() {
        if line.trim().is_empty() { if in_stanza { count += 1; in_stanza = false; } }
        else { in_stanza = true; }
    }
    if in_stanza { count += 1; }
    count
}

fn has_verse_structure(text: &str) -> bool {
    let mut stanza_lines: Vec<usize> = Vec::new();
    let mut stanza_line_count = 0;
    let mut all_lines_are_verse_length = true;
    for line in text.lines() {
        if line.trim().is_empty() {
            if stanza_line_count > 0 {
                stanza_lines.push(stanza_line_count);
                stanza_line_count = 0;
            }
        } else {
            stanza_line_count += 1;
            all_lines_are_verse_length &= line.trim().chars().count() <= 100;
        }
    }
    if stanza_line_count > 0 { stanza_lines.push(stanza_line_count); }
    stanza_lines.len() >= 2 && stanza_lines.iter().all(|count| *count >= 2) && all_lines_are_verse_length
}

fn opening_excerpt(text: &str) -> String {
    let line = text.lines().find(|line| !line.trim().is_empty()).unwrap_or("").trim();
    let clean = clean_label(line);
    let chars: String = clean.chars().take(72).collect();
    if clean.chars().count() > 72 { format!("{chars}…") } else { chars }
}

fn clean_label(value: &str) -> String {
    value.trim().trim_end_matches(['.', '!', '?']).replace(['\n', '\r'], " ")
}

fn filename_tokens(value: &str) -> String {
    value.to_ascii_lowercase().replace(['-', '_', '.'], " ")
}

fn lyric_cue(title: Option<&str>, filename: Option<&str>) -> bool {
    [title.unwrap_or(""), filename.unwrap_or("")].iter().any(|s| {
        let tokens = filename_tokens(s);
        ["poem", "poetry", "verse"].iter().any(|cue| tokens.split_whitespace().any(|token| token == *cue))
    })
}

fn format_duration(seconds: u64) -> String {
    format!("{}:{:02}", seconds / 60, seconds % 60)
}

#[cfg(test)]
#[path = "../../../tests/organize/suggestions.rs"]
mod tests;

