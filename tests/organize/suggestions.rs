use super::*;

fn evidence(kind: VerifiedKind, title: Option<&str>, filename: Option<&str>, text: Option<&str>, facts: MediaFacts) -> FileEvidence {
    FileEvidence {
        verified_kind: kind,
        title: title.map(str::to_owned),
        filename: filename.map(str::to_owned),
        text: text.map(str::to_owned),
        facts,
    }
}

#[test]
fn offline_fixtures_make_distinct_grounded_suggestions() {
    let poem = suggest(&evidence(VerifiedKind::Text, None, Some("morning-notes.txt"), Some("Rain taps the sill\nThe kettle answers softly\n\nA pale street opens\nFootsteps cross the shining road"), MediaFacts::default()));
    assert_eq!(poem.collection.value, "Poetry");
    assert!(poem.description.value.contains("2-stanza poem"));
    assert!(poem.description.value.contains("Rain taps the sill"));

    let painting = suggest(&evidence(VerifiedKind::Image, Some("Blue Orchard"), Some("blue_orchard_painting.png"), None, MediaFacts { image_dimensions: Some((1600, 1200)), duration_seconds: None }));
    assert_eq!(painting.collection.value, "Digital Paintings");
    assert_eq!(painting.description.value, "Blue Orchard is an image (1600 × 1200 px) in Digital Paintings.");

    let recording = suggest(&evidence(VerifiedKind::Audio, Some("Rain on Tin"), None, None, MediaFacts { image_dimensions: None, duration_seconds: Some(74) }));
    assert_eq!(recording.collection.value, "Audio Recordings");
    assert_eq!(recording.description.value, "Rain on Tin is a 1:14 recording in Audio Recordings.");
    assert!(recording.description.provenance.evidence.contains(&"measured duration".into()));
}

#[test]
fn sparse_metadata_produces_factual_copy_without_invented_subjects() {
    let result = suggest(&evidence(VerifiedKind::Image, None, None, None, MediaFacts::default()));
    assert_eq!(result.collection.value, "Images");
    assert_eq!(result.description.value, "Untitled work is an image in Images.");
    assert!(!result.description.value.contains("landscape"));
}

#[test]
fn two_prose_paragraphs_do_not_count_as_verse_structure() {
    let result = suggest(&evidence(VerifiedKind::Text, Some("Studio note"), None, Some("This is one complete paragraph of prose.\n\nThis is another complete paragraph of prose."), MediaFacts::default()));
    assert_eq!(result.collection.value, "Writing");
    assert!(result.description.value.contains("begins"));
}

#[test]
fn refreshing_suggestions_keeps_user_overrides_and_provenance_is_separate() {
    let initial = evidence(VerifiedKind::Audio, Some("Field recording"), None, None, MediaFacts { image_dimensions: None, duration_seconds: Some(31) });
    let mut piece = EditablePiece { suggestions: suggest(&initial), overrides: UserOverrides { collection: Some("Sound studies".into()), description: Some("My own caption".into()) } };
    let updated = evidence(VerifiedKind::Audio, Some("Field recording"), None, None, MediaFacts { image_dimensions: None, duration_seconds: Some(49) });
    piece.refresh(&updated);
    assert_eq!(piece.effective_collection(), "Sound studies");
    assert_eq!(piece.effective_description(), "My own caption");
    assert_eq!(piece.suggestions.description.value, "Field recording is a 0:49 recording in Audio Recordings.");
    assert_eq!(piece.suggestions.description.provenance.rule, "description.audio-facts");
}

#[test]
fn layout_choice_is_deterministic_for_same_content_mix() {
    let mix = ContentMix { poems_or_texts: 2, images: 4, recordings: 1 };
    assert_eq!(suggest_layout(mix), suggest_layout(mix));
    assert_eq!(suggest_layout(mix).value, Layout::GalleryGrid);
    assert_eq!(suggest_layout(ContentMix { poems_or_texts: 1, images: 1, recordings: 0 }).value, Layout::MinimalList);
}
