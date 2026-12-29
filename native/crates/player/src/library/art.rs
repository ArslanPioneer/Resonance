use super::{Library, Result};
use image::{codecs::jpeg::JpegEncoder, DynamicImage, ImageDecoder, ImageReader};
use lofty::{picture::PictureType, prelude::*};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use std::{
    fs,
    hash::{DefaultHasher, Hash, Hasher},
    io::Cursor,
    path::{Path, PathBuf},
};
const EMBED: &str = ":embedded";
const EXT: &[&str] = &["jpg", "jpeg", "png", "webp"];
#[derive(Serialize)]
pub struct Booklet {
    pub photos: Vec<String>,
    pub cover: Option<String>,
    pub custom: bool,
    pub intro: String,
}
pub struct AlbumSource {
    track: PathBuf,
    custom: Option<String>,
    dedicated: bool,
}
impl Library {
    pub fn album_source(&self, id: i64) -> Result<AlbumSource> {
        self.0
            .query_row(
                "SELECT coalesce(segments.source_path,s.path),a.photo,
          NOT EXISTS(SELECT 1 FROM songs x WHERE x.folder=s.folder AND x.album<>s.album)
          FROM songs s LEFT JOIN segments ON s.id=segments.song
          LEFT JOIN album_covers a ON s.id=a.album_id WHERE s.id=?",
                [id],
                |r| {
                    Ok(AlbumSource {
                        track: PathBuf::from(r.get::<_, String>(0)?),
                        custom: r.get(1)?,
                        dedicated: r.get(2)?,
                    })
                },
            )
            .optional()
            .map_err(|e| e.to_string())?
            .ok_or("查無專輯".into())
    }
    pub fn choose_cover(&self, id: i64, photo: Option<String>) -> Result<()> {
        if let Some(name) = photo {
            self.album_source(id)?
                .resolve(&name)
                .ok_or("找不到這張圖片")?;
            self.0.execute(
                "INSERT OR REPLACE INTO album_covers VALUES(?,?)",
                params![id, name],
            )
        } else {
            self.0
                .execute("DELETE FROM album_covers WHERE album_id=?", [id])
        }
        .map_err(|e| e.to_string())?;
        Ok(())
    }
}
fn embedded(path: &Path) -> Option<Vec<u8>> {
    let file = lofty::read_from_path(path).ok()?;
    file.tags()
        .iter()
        .flat_map(|t| t.pictures())
        .min_by_key(|pic| pic.pic_type() != PictureType::CoverFront)
        .map(|p| p.data().to_vec())
}
fn is_photo(p: &Path) -> bool {
    p.extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| EXT.contains(&s.to_ascii_lowercase().as_str()))
}
fn rank(stem: &str) -> u8 {
    match stem {
        "cover" | "封面" | "专辑封面" | "專輯封面" => 0,
        "folder" | "front" | "album" | "albumart" => 1,
        "back" | "disc" | "cd" | "封底" => 4,
        _ => 2,
    }
}
impl AlbumSource {
    fn resolve(&self, name: &str) -> Option<PathBuf> {
        if name == EMBED {
            return Some(self.track.clone());
        }
        if name.contains(['/', '\\', ':', '\0']) || !is_photo(Path::new(name)) {
            return None;
        }
        let path = self.track.with_file_name(name);
        let meta = path.symlink_metadata().ok()?;
        (meta.is_file() && meta.len() <= 48 * 1024 * 1024).then_some(path)
    }
    pub fn booklet(&self) -> Booklet {
        let mut photos = Vec::new();
        let mut intro = String::new();
        let dir = self.track.parent().unwrap_or(Path::new(""));
        let loose = dir.file_name().and_then(|s| s.to_str()).is_none_or(|s| {
            matches!(
                s.to_lowercase().as_str(),
                "music" | "downloads" | "desktop" | "documents" | "下載" | "下载" | "音乐" | "音樂"
            )
        });
        let album_dir = self.dedicated && !loose;
        let mut files = fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .collect::<Vec<_>>();
        files.sort();
        for path in files {
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            let stem = path
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .to_lowercase();
            if album_dir
                && path
                    .extension()
                    .is_some_and(|s| s.eq_ignore_ascii_case("txt"))
                && matches!(
                    stem.as_str(),
                    "简介"
                        | "簡介"
                        | "专辑介绍"
                        | "專輯介紹"
                        | "专辑简介"
                        | "專輯簡介"
                        | "intro"
                        | "readme"
                        | "about"
                )
            {
                if intro.is_empty() || stem != "readme" {
                    if let Some(text) = crate::cue::local_text(&path) {
                        intro = text
                    }
                }
            }
            if name.starts_with('.')
                || !is_photo(&path)
                || (!album_dir && rank(&stem) > 1 && path.file_stem() != self.track.file_stem())
                || self.resolve(name).is_none()
            {
                continue;
            }
            let Ok((w, h)) = image::image_dimensions(&path) else {
                continue;
            };
            if w == 0 || h == 0 || w as u64 * h as u64 > 50_000_000 {
                continue;
            }
            let mut priority = rank(&stem);
            if priority == 2 && w.abs_diff(h) > w.max(h) / 5 {
                priority = 3
            }
            photos.push((priority, name.to_owned()));
        }
        // Rank only the auto cover. Camera filenames preserve the booklet page sequence.
        let mut automatic = photos
            .iter()
            .min_by_key(|(rank, _)| *rank)
            .map(|(_, name)| name.clone());
        let mut photos = photos.into_iter().map(|(_, name)| name).collect::<Vec<_>>();
        if embedded(&self.track).is_some() {
            automatic = Some(EMBED.into());
            photos.insert(0, EMBED.into())
        }
        let choice = self.custom.clone().filter(|c| photos.contains(c));
        Booklet {
            custom: choice.is_some(),
            cover: choice.or(automatic),
            photos,
            intro,
        }
    }
    pub fn render(&self, name: &str, large: bool, cache: &Path) -> Result<Vec<u8>> {
        let path = self.resolve(name).ok_or("找不到專輯圖片")?;
        let meta = path.metadata().map_err(|e| e.to_string())?;
        let mut hash = DefaultHasher::new();
        (path.as_os_str(), meta.len(), meta.modified().ok()).hash(&mut hash);
        let thumb = cache.join(format!("{:016x}.jpg", hash.finish()));
        if !large {
            if let Ok(bytes) = fs::read(&thumb) {
                return Ok(bytes);
            }
        }
        let bytes = if name == EMBED {
            embedded(&path).ok_or("找不到內嵌封面")?
        } else {
            fs::read(path).map_err(|e| e.to_string())?
        };
        let reader = ImageReader::new(Cursor::new(bytes))
            .with_guessed_format()
            .map_err(|e| e.to_string())?;
        let mut decoder = reader.into_decoder().map_err(|e| e.to_string())?;
        if decoder.total_bytes() > 200_000_000 {
            return Err("圖片過大".into());
        }
        let orientation = decoder.orientation().ok();
        let mut img = DynamicImage::from_decoder(decoder).map_err(|e| e.to_string())?;
        if let Some(o) = orientation {
            img.apply_orientation(o)
        }
        let limit = if large { 2400 } else { 420 };
        if img.width().max(img.height()) > limit {
            img = img.thumbnail(limit, limit)
        }
        let mut jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut jpeg, if large { 93 } else { 86 })
            .encode_image(&img.into_rgb8())
            .map_err(|e| e.to_string())?;
        if !large && fs::create_dir_all(cache).is_ok() {
            let _ = fs::write(thumb, &jpeg);
        }
        Ok(jpeg)
    }
}
