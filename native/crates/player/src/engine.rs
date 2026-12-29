use crate::{Library, Result, Track};
use rodio::{Decoder, OutputStream, OutputStreamBuilder, Sink};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs::File,
    sync::{mpsc, Arc, Mutex},
    time::Duration,
};

#[derive(Default, Clone, Serialize)]
pub struct Status {
    pub id: Option<i64>,
    pub playing: bool,
    pub position: f64,
    pub volume: f32,
    pub muted: bool,
    pub repeat: u8,
    pub error: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "snake_case", tag = "type", content = "value")]
pub enum Action {
    Toggle,
    Next,
    Prev,
    Select(i64),
    Queue { ids: Vec<i64>, start: i64 },
    Album(i64),
    Volume(f32),
    Mute,
    Seek(f64),
    Repeat,
}
enum Message {
    Control(Action),
    Remove(i64),
    Library(Vec<Track>, Option<i64>, bool),
}

pub type Db = Arc<Mutex<Library>>;
pub struct Player {
    sender: mpsc::Sender<Message>,
    status: Arc<Mutex<Status>>,
}
impl Player {
    pub fn new(db: Db) -> Self {
        let (sender, receiver) = mpsc::channel();
        let state = Status {
            volume: 0.65,
            ..Status::default()
        };
        let status = Arc::new(Mutex::new(state.clone()));
        let shared = status.clone();
        std::thread::spawn(move || {
            let mut core = Engine {
                state,
                tracks: Vec::new(),
                queue: Vec::new(),
                stream: None,
                sink: None,
            };
            let mut saved = None;
            loop {
                let result = match receiver.recv_timeout(Duration::from_millis(45)) {
                    Ok(Message::Control(cmd)) => core.act(cmd),
                    Ok(Message::Remove(id)) => core.remove(id),
                    Ok(Message::Library(tracks, id, first)) => core.replace(tracks, id, first),
                    Err(mpsc::RecvTimeoutError::Timeout) => Ok(()),
                    Err(_) => break,
                };
                if let Err(e) = result.and_then(|_| core.tick()) {
                    core.state.error = e;
                    core.stop();
                }
                *shared.lock().unwrap() = core.state.clone();
                // Never block the control loop behind a running library scan.
                if saved != core.state.id {
                    if let (Some(id), Ok(db)) = (core.state.id, db.try_lock()) {
                        if db.remember(id).is_ok() {
                            saved = Some(id)
                        }
                    }
                }
            }
        });
        Self { sender, status }
    }
    pub fn status(&self) -> Status {
        self.status.lock().unwrap().clone()
    }
    pub fn act(&self, a: Action) -> Result<()> {
        self.sender
            .send(Message::Control(a))
            .map_err(|_| "播放服務已停止".into())
    }
    pub fn refresh(&self, tracks: Vec<Track>, id: Option<i64>, first: bool) -> Result<()> {
        self.sender
            .send(Message::Library(tracks, id, first))
            .map_err(|_| "播放服務已停止".into())
    }
    pub fn remove(&self, id: i64) -> Result<()> {
        self.sender
            .send(Message::Remove(id))
            .map_err(|_| "播放服務已停止".into())
    }
}

// All device and decoder lifetimes are independent of the WebView.
struct Engine {
    state: Status,
    tracks: Vec<Track>,
    // Snapshot the selected view so navigating away does not change playback.
    queue: Vec<i64>,
    stream: Option<OutputStream>,
    sink: Option<Sink>,
}
impl Engine {
    fn remove(&mut self, id: i64) -> Result<()> {
        if self.state.id != Some(id) {
            self.queue.retain(|&x| x != id);
            self.tracks.retain(|t| t.id != id);
            return Ok(());
        }
        let playing = self.state.playing;
        let album = self.current().map(|t| t.album_id);
        let order: Vec<i64> = if self.queue.is_empty() {
            self.tracks
                .iter()
                .filter(|t| Some(t.album_id) == album)
                .map(|t| t.id)
                .collect()
        } else {
            self.queue.clone()
        };
        let next = order
            .iter()
            .position(|&x| x == id)
            .and_then(|i| order.get((i + 1) % order.len()))
            .copied()
            .filter(|&x| x != id);
        self.stop();
        self.tracks.retain(|t| t.id != id);
        self.queue.retain(|&x| x != id);
        self.state.id = next.or_else(|| self.tracks.first().map(|t| t.id));
        self.state.position = 0.;
        self.state.error.clear();
        if playing && next.is_some() {
            self.start(true)?
        }
        Ok(())
    }
    fn replace(&mut self, mut tracks: Vec<Track>, id: Option<i64>, first: bool) -> Result<()> {
        if let Some(id) = id {
            self.queue.clear();
            self.tracks = tracks;
            return self.choose(id, first, false);
        }
        // A search filter must not cut off a song already playing.
        if !tracks.iter().any(|t| Some(t.id) == self.state.id) {
            if self.sink.is_some() {
                if let Some(t) = self.current() {
                    tracks.push(t.clone())
                }
            } else {
                self.queue.clear();
                self.state.id = tracks.first().map(|t| t.id);
                self.state.position = 0.;
                self.state.error.clear();
            }
        }
        if !self.queue.is_empty() {
            let allowed: HashSet<_> = tracks.iter().map(|t| t.id).collect();
            self.queue.retain(|id| allowed.contains(id));
        }
        self.tracks = tracks;
        Ok(())
    }
    fn current(&self) -> Option<&Track> {
        self.tracks.iter().find(|t| Some(t.id) == self.state.id)
    }
    fn stop(&mut self) {
        if let Some(s) = self.sink.take() {
            s.stop()
        }
        self.state.playing = false;
    }
    fn gain(&self) -> f32 {
        if self.state.muted {
            0.0
        } else {
            self.state.volume
        }
    }
    fn start(&mut self, playing: bool) -> Result<()> {
        let track = self.current().ok_or("請先加入音樂")?;
        let file = File::open(&track.path)
            .map_err(|_| format!("找不到「{}」，請檢查檔案位置。", track.title))?;
        let decoder = Decoder::try_from(file).map_err(|e| format!("音訊解碼失敗 · {e}"))?;
        let segment = track.cue_frame.map(|frame| (frame, track.seconds));
        if self.stream.is_none() {
            let mut stream = OutputStreamBuilder::open_default_stream()
                .map_err(|e| format!("無法開啟音訊裝置 · {e}"))?;
            stream.log_on_drop(false);
            self.stream = Some(stream)
        }
        let sink = Sink::connect_new(self.stream.as_ref().unwrap().mixer());
        sink.pause();
        sink.set_volume(self.gain());
        if let Some((frame, duration)) = segment {
            sink.append(
                crate::segment::Segment::new(decoder, frame, duration)
                    .map_err(|e| format!("CUE 定位失敗 · {e}"))?,
            );
        } else {
            sink.append(decoder);
        }
        if playing {
            sink.play()
        }
        self.sink = Some(sink);
        self.state.playing = playing;
        self.state.error.clear();
        Ok(())
    }
    fn choose(&mut self, id: i64, first: bool, play: bool) -> Result<()> {
        let track = self
            .tracks
            .iter()
            .find(|t| t.id == id)
            .ok_or("找不到曲目")?;
        let chosen = if first {
            self.tracks
                .iter()
                .find(|t| t.album_id == track.album_id)
                .unwrap()
                .id
        } else {
            id
        };
        self.stop();
        self.state.id = Some(chosen);
        self.state.position = 0.;
        self.state.error.clear();
        if play {
            self.start(true)?
        }
        Ok(())
    }
    fn advance(&mut self, delta: isize, automatic: bool) -> Result<()> {
        let track = self.current().ok_or("請先加入音樂")?;
        let album: Vec<_>;
        let queue = if self.queue.is_empty() {
            album = self
                .tracks
                .iter()
                .filter(|t| t.album_id == track.album_id)
                .map(|t| t.id)
                .collect();
            &album
        } else {
            &self.queue
        };
        let index = queue
            .iter()
            .position(|&id| id == track.id)
            .ok_or("目前歌曲不在播放清單內")?;
        if automatic && self.state.repeat == 0 && index + 1 == queue.len() {
            self.state.position = track.seconds;
            self.stop();
            return Ok(());
        }
        let next = if automatic && self.state.repeat == 2 {
            index
        } else {
            (index as isize + delta).rem_euclid(queue.len() as isize) as usize
        };
        self.choose(queue[next], false, true)
    }
    fn act(&mut self, a: Action) -> Result<()> {
        match a {
            Action::Select(id) => {
                self.queue.clear();
                return self.choose(id, false, true);
            }
            Action::Album(id) => {
                self.queue.clear();
                return self.choose(id, true, false);
            }
            Action::Queue { ids, start } => {
                let mut allowed: HashSet<_> = self.tracks.iter().map(|t| t.id).collect();
                if !ids.contains(&start) || !ids.iter().all(|id| allowed.remove(id)) {
                    return Err("歌曲清單已更新，請重新選曲".into());
                }
                self.queue = ids;
                return self.choose(start, false, true);
            }
            Action::Next => return self.advance(1, false),
            Action::Prev => return self.advance(-1, false),
            Action::Toggle => {
                if let Some(s) = &self.sink {
                    if self.state.playing {
                        s.pause()
                    } else {
                        s.play()
                    }
                    self.state.playing = !self.state.playing
                } else {
                    self.state.position = 0.;
                    self.start(true)?
                }
            }
            Action::Volume(v) => {
                self.state.volume = v.clamp(0., 1.);
                self.state.muted = false
            }
            Action::Mute => self.state.muted = !self.state.muted,
            Action::Repeat => self.state.repeat = (self.state.repeat + 1) % 3,
            Action::Seek(pos) => {
                let max = self.current().ok_or("請先加入音樂")?.seconds;
                if self.sink.is_none() {
                    self.start(false)?
                }
                let target = Duration::from_secs_f64(pos.clamp(0., max));
                self.sink
                    .as_ref()
                    .unwrap()
                    .try_seek(target)
                    .map_err(|e| format!("無法跳轉 · {e}"))?;
                self.state.position = target.as_secs_f64();
            }
        }
        if let Some(s) = &self.sink {
            s.set_volume(self.gain())
        }
        Ok(())
    }
    fn tick(&mut self) -> Result<()> {
        if let Some(s) = &self.sink {
            if self.state.playing && s.empty() {
                return self.advance(1, true);
            }
            self.state.position = s.get_pos().as_secs_f64();
        }
        Ok(())
    }
}
