use chardetng::EncodingDetector;
use encoding_rs::Encoding;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
};

pub fn local_text(path: &Path) -> Option<String> {
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > 1024 * 1024 {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let encoding = if let Some((enc, _)) = Encoding::for_bom(&bytes) {
        enc
    } else if std::str::from_utf8(&bytes).is_ok() {
        encoding_rs::UTF_8
    } else {
        let mut detector = EncodingDetector::new();
        detector.feed(&bytes, true);
        detector.guess(Some(b"cn"), true)
    };
    Some(encoding.decode(&bytes).0.trim().to_owned())
}
#[derive(Default)]
pub struct Part {
    pub number: u32,
    pub title: String,
    pub artist: String,
    pub frame: u64,
}
#[derive(Default)]
pub struct Sheet {
    pub album: String,
    pub artist: String,
    pub file: String,
    pub parts: Vec<Part>,
}

fn timestamp(s: &str) -> Option<u64> {
    let mut nums = s.split(':').map(|n| n.parse::<u64>().ok());
    let (m, s, f) = (nums.next()??, nums.next()??, nums.next()??);
    (m < 10000 && s < 60 && f < 75 && nums.next().is_none()).then(|| (m * 60 + s) * 75 + f)
}
fn parse(text: &str) -> Option<Sheet> {
    let mut sheet = Sheet::default();
    let mut index_seen = true;
    for line in text.lines().map(str::trim) {
        let Some((cmd, arg)) = line.split_once(char::is_whitespace) else {
            continue;
        };
        let arg = arg.trim();
        let value = arg.trim_matches('"').to_owned();
        match cmd.to_ascii_uppercase().as_str() {
            "FILE" => {
                if !sheet.file.is_empty() || !sheet.parts.is_empty() {
                    return None;
                }
                let file = arg
                    .rsplit_once(char::is_whitespace)?
                    .0
                    .trim()
                    .trim_matches('"');
                if file.is_empty()
                    || file.contains(['/', '\\', ':', '\0'])
                    || file == "."
                    || file == ".."
                {
                    return None;
                }
                sheet.file = file.to_string();
            }
            "TITLE" => {
                if let Some(p) = sheet.parts.last_mut() {
                    p.title = value
                } else {
                    sheet.album = value
                }
            }
            "PERFORMER" => {
                if let Some(p) = sheet.parts.last_mut() {
                    p.artist = value
                } else {
                    sheet.artist = value
                }
            }
            "TRACK" => {
                let mut args = arg.split_whitespace();
                let number = args.next()?.parse().ok()?;
                if !index_seen
                    || number == 0
                    || sheet.parts.last().is_some_and(|p| p.number >= number)
                    || !args.next()?.eq_ignore_ascii_case("AUDIO")
                {
                    return None;
                }
                sheet.parts.push(Part {
                    number,
                    ..Default::default()
                });
                index_seen = false;
            }
            "INDEX" => {
                let mut args = arg.split_whitespace();
                if args.next()?.parse::<u32>().ok()? != 1 {
                    continue;
                }
                let frame = timestamp(args.next()?)?;
                let len = sheet.parts.len();
                if index_seen || len > 1 && sheet.parts[len - 2].frame >= frame {
                    return None;
                }
                sheet.parts.last_mut()?.frame = frame;
                index_seen = true;
            }
            _ => {}
        }
    }
    (index_seen && !sheet.parts.is_empty() && !sheet.file.is_empty()).then_some(sheet)
}
fn load(cue: &Path) -> Option<Sheet> {
    parse(&local_text(cue)?)
}
pub fn audio(cue: &Path) -> Option<PathBuf> {
    let sheet = load(cue)?;
    let audio = cue.with_file_name(sheet.file);
    if !audio.symlink_metadata().ok()?.is_file() {
        return None;
    }
    Some(audio)
}
#[derive(Default)]
pub struct Sheets(HashMap<PathBuf, HashMap<String, Sheet>>);
impl Sheets {
    pub fn lookup(&mut self, audio: &Path, seconds: f64) -> Option<&Sheet> {
        let dir = audio.parent()?;
        let name = audio.file_name()?.to_str()?.to_lowercase();
        let files = self.0.entry(dir.into()).or_insert_with(|| {
            let mut sheets = HashMap::new();
            if let Ok(entries) = fs::read_dir(dir) {
                let mut cues = entries
                    .flatten()
                    .map(|e| e.path())
                    .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("cue")))
                    .collect::<Vec<_>>();
                cues.sort();
                for path in cues {
                    if let Some(sheet) = load(&path) {
                        let key = sheet.file.to_lowercase();
                        let stem = |p: &Path| {
                            p.file_stem()
                                .unwrap_or_default()
                                .to_string_lossy()
                                .to_lowercase()
                        };
                        if stem(&path) == stem(Path::new(&key)) || !sheets.contains_key(&key) {
                            sheets.insert(key, sheet);
                        }
                    }
                }
            }
            sheets
        });
        files.get(&name).filter(|s| {
            s.parts
                .last()
                .is_some_and(|p| p.frame as f64 / 75. < seconds)
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn single_local_file_only() {
        let cue="FILE \"A B.wav\" WAVE\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nTRACK 02 AUDIO\nINDEX 00 00:00:20\nINDEX 01 01:00:74";
        assert_eq!(parse(cue).unwrap().parts[1].frame, 4574);
        for broken in ["00:00:00", "00:00:75", "00:60:00", "00:01"] {
            assert!(parse(&cue.replace("01:00:74", broken)).is_none())
        }
        assert!(parse(&cue.replace("A B", "../A B")).is_none());
        assert!(parse(&cue.replace("TRACK 02", "FILE B.wav WAVE\nTRACK 02")).is_none());
        assert!(parse(&cue.replace("INDEX 01", "INDEX 00")).is_none());
    }
}
