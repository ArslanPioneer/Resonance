use crate::{is_lesson, Catalog, Filters};
use lofty::{prelude::*, read_from_path};
use rusqlite::{params, Connection};
use serde::{Serialize, Serializer};
use std::path::{Path, PathBuf};
use walkdir::WalkDir;
mod art;
mod playlists;
pub use art::*;
pub use playlists::*;

pub const FORMATS: &[&str] = &["flac", "mp3", "wav", "m4a", "ogg", "aiff", "alac"];
pub type Result<T> = std::result::Result<T, String>;
// Only expose the file name to the search UI, never the full library path.
fn file_name<S: Serializer>(path: &Path, serializer: S) -> std::result::Result<S::Ok, S::Error> {
    serializer.serialize_str(&path.file_name().unwrap_or_default().to_string_lossy())
}
#[derive(Debug, Clone, Serialize)]
pub struct Track {
    pub id: i64,
    #[serde(rename = "filename", serialize_with = "file_name")]
    pub path: PathBuf,
    pub cue_frame: Option<u64>,
    pub folder_id: i64,
    pub folder: String,
    pub album_id: i64,
    pub album: String,
    pub artist: String,
    pub title: String,
    pub seconds: f64,
    pub format: String,
    pub liked: bool,
}
pub struct Library(Connection);
impl Library {
    pub fn open(file: &Path) -> Result<Self> {
        let db = Connection::open(file).map_err(|e| e.to_string())?;
        db.execute_batch(
            "PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS songs(
    id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, folder TEXT NOT NULL,
    album TEXT, artist TEXT, title TEXT, disc INTEGER, sequence INTEGER,
    seconds REAL, format TEXT, liked INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS last_track(singleton INTEGER PRIMARY KEY, track INTEGER);
    CREATE TABLE IF NOT EXISTS removed_songs(song_id INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS segments(
        song INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE,
        source_path TEXT NOT NULL, frame INTEGER NOT NULL, active INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS segment_file ON segments(source_path);
    CREATE INDEX IF NOT EXISTS albums_by_folder ON songs(folder,album);
    CREATE TABLE IF NOT EXISTS album_covers(album_id INTEGER PRIMARY KEY REFERENCES songs(id) ON DELETE CASCADE, photo TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS playlists(
        id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS playlist_tracks(
        entry INTEGER PRIMARY KEY,
        playlist INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
        track INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
        UNIQUE(playlist,track));
    CREATE TABLE IF NOT EXISTS search_preferences(singleton INTEGER PRIMARY KEY, formats TEXT NOT NULL, lessons INTEGER NOT NULL);",
        )
        .map_err(|e| e.to_string())?;
        Ok(Self(db))
    }
    pub fn list(&self) -> Result<Vec<Track>> {
        Ok(self.catalog()?.tracks)
    }
    pub fn set_filters(&self, f: &Filters) -> Result<()> {
        f.save(&self.0)
    }
    pub fn set_removed(&self, id: i64, removed: bool) -> Result<()> {
        let sql = if removed {
            "INSERT INTO removed_songs(song_id) VALUES (?) ON CONFLICT DO NOTHING"
        } else {
            "DELETE FROM removed_songs WHERE song_id=?"
        };
        self.0.execute(sql, [id]).map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn catalog(&self) -> Result<Catalog> {
        let mut out = Catalog {
            tracks: Vec::new(),
            removed: Vec::new(),
            filters: Filters::load(&self.0)?,
            lesson_count: 0,
            total: 0,
        };
        let mut q=self.0.prepare(
   "SELECT id,coalesce(source_path,path),min(id) OVER(PARTITION BY folder,album),album,artist,title,seconds,format,liked,
    min(id) OVER(PARTITION BY folder),folder,frame,id IN (SELECT song_id FROM removed_songs)
    FROM songs LEFT JOIN segments ON segments.song=songs.id
    WHERE active IS NULL OR active=1 ORDER BY album,folder,disc,sequence,path"
  ).map_err(|e|e.to_string())?;
        let rows = q
            .query_map([], |r| {
                Ok((
                    Track {
                        id: r.get(0)?,
                        path: PathBuf::from(r.get::<_, String>(1)?),
                        cue_frame: r.get(11)?,
                        album_id: r.get(2)?,
                        album: r.get(3)?,
                        artist: r.get(4)?,
                        title: r.get(5)?,
                        seconds: r.get(6)?,
                        format: r.get(7)?,
                        liked: r.get(8)?,
                        folder_id: r.get(9)?,
                        folder: Path::new(&r.get::<_, String>(10)?)
                            .file_name()
                            .unwrap_or_default()
                            .to_string_lossy()
                            .into_owned(),
                    },
                    r.get::<_, bool>(12)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (track, removed) = row.map_err(|e| e.to_string())?;
            if removed {
                out.removed.push(track)
            } else {
                out.push(track)
            }
        }
        Ok(out)
    }
    pub fn like(&self, id: i64) -> Result<()> {
        self.0
            .execute("UPDATE songs SET liked=1-liked WHERE id=?1", [id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn last(&self) -> Option<i64> {
        self.0
            .query_row("SELECT track FROM last_track WHERE singleton=1", [], |r| {
                r.get(0)
            })
            .ok()
    }
    pub fn remember(&self, id: i64) -> Result<()> {
        self.0
            .execute("INSERT OR REPLACE INTO last_track VALUES (1,?)", [id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    // Store only tags and paths. Re-importing an album preserves its IDs and likes.
    pub fn import(&mut self, paths: Vec<PathBuf>) -> Result<(i64, usize)> {
        let filters = Filters::load(&self.0)?;
        let mut filtered = 0;
        let tx = self.0.transaction().map_err(|e| e.to_string())?;
        let mut skipped = 0;
        let mut first = None;
        let mut sheets = crate::cue::Sheets::default();
        for root in paths {
            let root = if root.is_file()
                && root
                    .extension()
                    .is_some_and(|x| x.eq_ignore_ascii_case("cue"))
            {
                let Some(file) = crate::cue::audio(&root) else {
                    return Err("無法讀取 CUE。請確認它指向同資料夾的一個整軌音檔，且每首都有有效的 INDEX 01。".into());
                };
                file
            } else {
                root
            };
            for entry in WalkDir::new(root).follow_links(false) {
                let Ok(entry) = entry else {
                    skipped += 1;
                    continue;
                };
                let p = entry.path();
                let ext = p
                    .extension()
                    .and_then(|x| x.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if !entry.file_type().is_file() || !FORMATS.contains(&ext.as_str()) {
                    continue;
                }
                if !filters.formats.contains(&ext) || (!filters.lessons && is_lesson(p, "", "", ""))
                {
                    filtered += 1;
                    continue;
                }
                let Ok(file) = read_from_path(p) else {
                    skipped += 1;
                    continue;
                };
                let Ok(path) = p.canonicalize() else {
                    skipped += 1;
                    continue;
                };
                let Some(path_str) = path.to_str() else {
                    skipped += 1;
                    continue;
                };
                let folder = path.parent().unwrap_or(Path::new(""));
                let stem = path.file_stem().unwrap_or_default().to_string_lossy();
                let tag = file.primary_tag().or_else(|| file.first_tag());
                let album = tag
                    .and_then(|t| t.album())
                    .unwrap_or_else(|| folder.file_name().unwrap_or_default().to_string_lossy());
                let artist = tag.and_then(|t| t.artist()).unwrap_or_default();
                let title = tag.and_then(|t| t.title()).unwrap_or_else(|| stem.clone());
                if !filters.lessons && is_lesson(p, &album, &artist, &title) {
                    filtered += 1;
                    continue;
                }
                let number = tag.and_then(|t| t.track()).unwrap_or_else(|| {
                    stem.chars()
                        .take_while(char::is_ascii_digit)
                        .collect::<String>()
                        .parse()
                        .unwrap_or(0)
                });
                let disc = tag.and_then(|t| t.disk()).unwrap_or(1);
                let prop = file.properties();
                let mut spec = vec![ext.to_uppercase()];
                if let Some(x) = prop.sample_rate() {
                    spec.push(format!("{} kHz", x as f64 / 1000.0))
                }
                if let Some(x) = prop.bit_depth() {
                    spec.push(format!("{x} bit"))
                }
                if let Some(x) = prop.channels() {
                    spec.push(format!("{x} ch"))
                }
                let seconds = prop.duration().as_secs_f64();
                let sheet = sheets.lookup(&path, seconds);
                // Preserve references to tracks temporarily missing from a rescanned CUE.
                tx.execute(
                    "UPDATE segments SET active=0 WHERE source_path=?",
                    [path_str],
                )
                .map_err(|e| e.to_string())?;
                let parts = sheet.map(|s| s.parts.as_slice()).unwrap_or_default();
                if sheet.is_some() {
                    spec.insert(1, "CUE".into())
                }
                for i in 0..parts.len().max(1) {
                    let part = parts.get(i);
                    let album = sheet
                        .map(|s| s.album.as_str())
                        .filter(|s| !s.is_empty())
                        .unwrap_or(&album);
                    let artist = part
                        .map(|p| p.artist.as_str())
                        .filter(|s| !s.is_empty())
                        .or_else(|| sheet.map(|s| s.artist.as_str()).filter(|s| !s.is_empty()))
                        .unwrap_or(&artist);
                    let number = part.map_or(number, |p| p.number);
                    let title = part
                        .map(|p| {
                            if p.title.is_empty() {
                                format!("Track {number:02}")
                            } else {
                                p.title.clone()
                            }
                        })
                        .unwrap_or_else(|| title.to_string());
                    let duration = parts.get(i + 1).map_or(seconds, |p| p.frame as f64 / 75.)
                        - part.map_or(0., |p| p.frame as f64 / 75.);
                    // The first track inherits the pre-CUE whole-file ID. Other keys cannot be absolute paths.
                    let key = if i == 0 {
                        path_str.to_owned()
                    } else {
                        format!("cue:{number}:{path_str}")
                    };
                    let id:i64=tx.query_row(
     "INSERT INTO songs(path,folder,album,artist,title,disc,sequence,seconds,format)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET
      album=excluded.album,artist=excluded.artist,title=excluded.title,disc=excluded.disc,
      sequence=excluded.sequence,seconds=excluded.seconds,format=excluded.format RETURNING id",
     params![key,folder.to_string_lossy(),album,artist,title,disc,number,duration,spec.join(" · ")],
     |r|r.get(0)).map_err(|e|e.to_string())?;
                    if let Some(p) = part {
                        tx.execute("INSERT OR REPLACE INTO segments(song,source_path,frame,active) VALUES(?,?,?,1)",params![id,path_str,p.frame]).map_err(|e|e.to_string())?;
                    } else {
                        tx.execute("DELETE FROM segments WHERE song=?", [id])
                            .map_err(|e| e.to_string())?;
                    }
                    first.get_or_insert(id);
                }
            }
        }
        let id = first.ok_or_else(|| {
            if filtered > 0 {
                format!(
                    "有 {filtered} 個檔案被篩選，請調整檔案類型或勾選「包含聽力教材」後再掃描。"
                )
            } else {
                "找不到可讀取的音樂，請選擇 FLAC、MP3 或 WAV 等音檔。".to_string()
            }
        })?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok((id, skipped))
    }
}
