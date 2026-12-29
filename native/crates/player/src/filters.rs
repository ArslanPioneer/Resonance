use crate::{Result, Track, FORMATS};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Filters {
    pub formats: Vec<String>,
    pub lessons: bool,
}
impl Default for Filters {
    fn default() -> Self {
        Self {
            formats: ["mp3", "flac", "wav", "m4a"].map(str::to_owned).to_vec(),
            lessons: false,
        }
    }
}
impl Filters {
    pub fn load(db: &Connection) -> Result<Self> {
        db.query_row(
            "SELECT formats,lessons FROM search_preferences WHERE singleton=1",
            [],
            |r| {
                Ok(Self {
                    formats: r
                        .get::<_, String>(0)?
                        .split(',')
                        .map(str::to_owned)
                        .collect(),
                    lessons: r.get(1)?,
                })
            },
        )
        .optional()
        .map(|item| item.unwrap_or_default())
        .map_err(|e| e.to_string())
    }
    pub fn save(&self, db: &Connection) -> Result<()> {
        if self.formats.is_empty() || self.formats.iter().any(|s| !FORMATS.contains(&s.as_str())) {
            return Err("請至少選一種支援的音樂格式".into());
        }
        db.execute(
            "INSERT OR REPLACE INTO search_preferences VALUES (1,?,?)",
            params![self.formats.join(","), self.lessons],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }
}
#[derive(Serialize)]
pub struct Catalog {
    pub tracks: Vec<Track>,
    pub removed: Vec<Track>,
    pub filters: Filters,
    pub lesson_count: usize,
    pub total: usize,
}
pub fn is_lesson(path: &Path, album: &str, artist: &str, title: &str) -> bool {
    let text = format!("{} {album} {artist} {title}", path.display()).to_lowercase();
    [
        "雅思",
        "听力练习",
        "聽力練習",
        "听力音频",
        "聽力音頻",
        "ielts",
        "toefl",
        "托福",
        "英语听力",
        "英語聽力",
        "listening test",
        "listening practice",
    ]
    .iter()
    .any(|s| text.contains(s))
}
fn clean_tag(s: &str) -> Option<&str> {
    let s = s.trim();
    let lower = s.to_lowercase();
    let placeholder = matches!(
        lower.as_str(),
        "" | "no title"
            | "no artist"
            | "no album"
            | "unknown"
            | "unknown artist"
            | "unknown album"
            | "未知歌手"
            | "未知专辑"
            | "未知專輯"
            | "未知藝術家"
    );
    let url = lower.starts_with("www.") || lower.contains("://");
    // Some older ID3 tags contain GBK bytes interpreted as Latin-1.
    let mut run = 0;
    let broken = s.contains('�')
        || s.chars().any(|c| {
            if ('\u{80}'..='\u{ff}').contains(&c) {
                run += 1
            } else {
                run = 0
            };
            run >= 4
        });
    (!placeholder && !url && !broken).then_some(s)
}
impl Catalog {
    pub fn push(&mut self, mut track: Track) {
        self.total += 1;
        if is_lesson(&track.path, &track.album, &track.artist, &track.title) {
            self.lesson_count += 1;
            if !self.filters.lessons {
                return;
            }
        }
        let ext = track.path.extension().unwrap_or_default().to_string_lossy();
        if !self
            .filters
            .formats
            .iter()
            .any(|s| ext.eq_ignore_ascii_case(s))
        {
            return;
        }
        track.artist = clean_tag(&track.artist).unwrap_or_default().to_owned();
        track.title = clean_tag(&track.title)
            .map(str::to_owned)
            .unwrap_or_else(|| {
                track
                    .path
                    .file_stem()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned()
            });
        track.album = clean_tag(&track.album)
            .map(str::to_owned)
            .unwrap_or_else(|| {
                track
                    .path
                    .parent()
                    .and_then(Path::file_name)
                    .unwrap_or_default()
                    .to_string_lossy()
                    .into_owned()
            });
        self.tracks.push(track);
    }
}
