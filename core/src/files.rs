//! Independent file envelopes for split persistence (see ADR-0005):
//! - `*.dmxpatch.json` (`kind = "dmx-patch"`)
//! - `*.dmxstage.json` (`kind = "dmx-stage"`)
//! - `*.dmxtimeline.json` (`kind = "dmx-timeline"`)

use crate::address::CoreError;
use crate::fixture::FixtureDefinition;
use crate::show::{Chase, FixtureGroup, PatchedFixture, Scene, ShowFile, SHOW_SCHEMA_VERSION};
use crate::timeline::{Cue, TimecodeFps, TimelineScope};
use serde::{Deserialize, Serialize};

pub const PATCH_FILE_KIND: &str = "dmx-patch";
pub const TIMELINE_FILE_KIND: &str = "dmx-timeline";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchFile {
    pub schema_version: u32,
    pub kind: String,
    pub name: String,
    pub fixture_library: Vec<FixtureDefinition>,
    pub patch: Vec<PatchedFixture>,
    pub groups: Vec<FixtureGroup>,
    pub scenes: Vec<Scene>,
    pub chases: Vec<Chase>,
}

impl PatchFile {
    pub fn from_show(show: &ShowFile) -> Self {
        Self {
            schema_version: SHOW_SCHEMA_VERSION,
            kind: PATCH_FILE_KIND.to_string(),
            name: show.name.clone(),
            fixture_library: show.fixture_library.clone(),
            patch: show.patch.clone(),
            groups: show.groups.clone(),
            scenes: show.scenes.clone(),
            chases: show.chases.clone(),
        }
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if self.schema_version != SHOW_SCHEMA_VERSION {
            return Err(CoreError::InvalidShow(format!(
                "unsupported patch schemaVersion {} (expected {SHOW_SCHEMA_VERSION})",
                self.schema_version
            )));
        }
        if self.kind != PATCH_FILE_KIND {
            return Err(CoreError::InvalidShow(format!(
                "invalid patch file kind '{}' (expected '{PATCH_FILE_KIND}')",
                self.kind
            )));
        }
        let temp = ShowFile {
            schema_version: self.schema_version,
            name: self.name.clone(),
            fixture_library: self.fixture_library.clone(),
            patch: self.patch.clone(),
            groups: self.groups.clone(),
            scenes: self.scenes.clone(),
            chases: self.chases.clone(),
            cues: Vec::new(),
            timeline_duration_ms: 60_000,
            timecode_fps: TimecodeFps::Fps30,
            stage: None,
            audio_file_name: None,
            audio_file_path: None,
            waveform_peaks: Vec::new(),
        };
        temp.validate()
    }

    pub fn to_json_pretty(&self) -> Result<String, CoreError> {
        serde_json::to_string_pretty(self).map_err(|e| CoreError::Json(e.to_string()))
    }

    pub fn from_json(json: &str) -> Result<Self, CoreError> {
        let file: Self = serde_json::from_str(json).map_err(|e| CoreError::Json(e.to_string()))?;
        file.validate()?;
        Ok(file)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineFile {
    pub schema_version: u32,
    pub kind: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_file_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_file_path: Option<String>,
    /// Normalized RMS amplitudes (`0.0..=1.0`) embedded directly in the timeline file.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub waveform_peaks: Vec<f32>,
    pub duration_ms: u64,
    pub timecode_fps: TimecodeFps,
    #[serde(default)]
    pub scope: TimelineScope,
    pub cues: Vec<Cue>,
}

impl TimelineFile {
    pub fn from_show(show: &ShowFile, name: Option<String>, audio_file_name: Option<String>) -> Self {
        Self {
            schema_version: SHOW_SCHEMA_VERSION,
            kind: TIMELINE_FILE_KIND.to_string(),
            name: name.unwrap_or_else(|| show.name.clone()),
            audio_file_name: audio_file_name.or_else(|| show.audio_file_name.clone()),
            audio_file_path: show.audio_file_path.clone(),
            waveform_peaks: show.waveform_peaks.clone(),
            duration_ms: show.timeline_duration_ms,
            timecode_fps: show.timecode_fps,
            scope: TimelineScope::default(),
            cues: show.cues.clone(),
        }
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if self.schema_version != SHOW_SCHEMA_VERSION {
            return Err(CoreError::InvalidShow(format!(
                "unsupported timeline schemaVersion {} (expected {SHOW_SCHEMA_VERSION})",
                self.schema_version
            )));
        }
        if self.kind != TIMELINE_FILE_KIND {
            return Err(CoreError::InvalidShow(format!(
                "invalid timeline file kind '{}' (expected '{TIMELINE_FILE_KIND}')",
                self.kind
            )));
        }
        Ok(())
    }

    pub fn to_json_pretty(&self) -> Result<String, CoreError> {
        serde_json::to_string_pretty(self).map_err(|e| CoreError::Json(e.to_string()))
    }

    pub fn from_json(json: &str) -> Result<Self, CoreError> {
        let file: Self = serde_json::from_str(json).map_err(|e| CoreError::Json(e.to_string()))?;
        file.validate()?;
        Ok(file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_patch_and_timeline_files_round_trip() {
        let show = ShowFile::default_club_show();
        let patch_file = PatchFile::from_show(&show);
        let patch_json = patch_file.to_json_pretty().unwrap();
        assert_eq!(PatchFile::from_json(&patch_json).unwrap(), patch_file);

        let mut show = ShowFile::default_club_show();
        show.audio_file_name = Some("intro.mp3".to_string());
        show.waveform_peaks = vec![0.1, 0.5, 0.95, 0.3];
        let tl_file = TimelineFile::from_show(&show, Some("開場曲".to_string()), None);
        let tl_json = tl_file.to_json_pretty().unwrap();
        assert_eq!(TimelineFile::from_json(&tl_json).unwrap(), tl_file);
    }

    #[test]
    fn bundled_example_timeline_is_valid_against_default_club_show() {
        let show = ShowFile::default_club_show();
        let json = include_str!("../../docs/examples/pay-money-to-my-pain-home.dmxtimeline.json");
        let tl = TimelineFile::from_json(json).expect("example timeline JSON should be valid");
        assert_eq!(tl.waveform_peaks.len(), 1200);
        assert!(tl.cues.len() >= 20);
        for cue in &tl.cues {
            assert!(
                show.find_scene(&cue.scene_id).is_some(),
                "cue {} references missing scene {}",
                cue.id,
                cue.scene_id
            );
            if let Some(cid) = &cue.chase_id {
                assert!(
                    show.find_chase(cid).is_some(),
                    "cue {} references missing chase {}",
                    cue.id,
                    cid
                );
            }
            for fx in cue.resolved_fx_layers() {
                for fid in &fx.target_fixture_ids {
                    assert!(
                        show.find_patched(fid).is_some(),
                        "cue {} references missing fixture {}",
                        cue.id,
                        fid
                    );
                }
            }
            if let Some(tc) = cue.timecode_ms {
                assert!(tc <= tl.duration_ms);
            }
        }
    }
}
