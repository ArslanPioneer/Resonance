import { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { sleeve } from "./sleeve";
import { QuickSearch, type Filters, classic } from "./QuickSearch";
import "./style.css";
import "./search.css";
import "./music.css";
import { Icon, time } from "./Icon";
import { MyMusic } from "./MyMusic";
import { AlbumTabs, Photo, useBook } from "./Booklet";
import { usePlaylists, type Playlist } from "./playlists";

export type Track = {
  cue_frame: number | null;
  folder_id: number;
  folder: string;
  filename: string;
  id: number;
  album_id: number;
  title: string;
  album: string;
  artist: string;
  format: string;
  seconds: number;
  liked: boolean;
};
type Status = {
  id: number | null;
  position: number;
  playing: boolean;
  volume: number;
  muted: boolean;
  repeat: number;
  error: string;
};
type Catalog = {
  removed: Track[];
  tracks: Track[];
  filters: Filters;
  total: number;
  lesson_count: number;
};
const modes = ["依序播放", "全部循環", "單曲循環"];
function App() {
  const [catalog, setCatalog] = useState<Catalog>({
    removed: [],
    tracks: [],
    filters: { formats: classic, lessons: false },
    total: 0,
    lesson_count: 0,
  });
  const { tracks } = catalog;
  const [saving, setSaving] = useState(false);
  const [liked, setLiked] = useState<Set<number>>(new Set());
  const [state, setState] = useState<Status>({
    id: null,
    position: 0,
    volume: 0.65,
    muted: false,
    playing: false,
    repeat: 0,
    error: "",
  });
  const [note, setNote] = useState("");
  const [scanning, setScanning] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const cover = useRef<HTMLCanvasElement>(null);
  const main = useRef<HTMLElement>(null);
  const report = (e: unknown) => setNote(String(e));
  const [libraryOpen, showLibrary] = useState(false);
  const playlists = usePlaylists(report);
  const control = (
    type: string,
    value?: number | { ids: number[]; start: number },
  ) => invoke("control", { action: { type, value } }).catch(report);
  const browse = (folder: boolean) =>
    invoke("browse", { folder }).catch(report);
  const accept = (view: Catalog) => {
    setCatalog(view);
    setLiked(new Set(view.tracks.filter((t) => t.liked).map((t) => t.id)));
  };
  const refresh = () => invoke<Catalog>("library").then(accept).catch(report);
  const filter = async (filters: Filters) => {
    setSaving(true);
    setNote("");
    try {
      accept(await invoke<Catalog>("filter_library", { filters }));
    } catch (e) {
      report(e);
    } finally {
      setSaving(false);
    }
  };
  useEffect(() => {
    sleeve(cover.current!);
    const listeners = [
      listen("scanning", () => {
        setScanning(true);
        setNote("正在讀取音樂…");
      }),
      listen<string>("imported", (e) => {
        setScanning(false);
        setNote(e.payload);
        refresh();
      }),
    ];
    Promise.all(listeners).then(refresh).catch(report);
    let busy = false;
    const read = async () => {
      if (busy) return;
      busy = true;
      try {
        const s = await invoke<Status>("status");
        setState((old) =>
          old.playing || JSON.stringify(old) !== JSON.stringify(s) ? s : old,
        );
      } catch (e) {
        report(e);
      } finally {
        busy = false;
      }
    };
    read();
    const timer = setInterval(read, 180);
    const key = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !document.querySelector("dialog[open]") &&
        !e.repeat &&
        !["BUTTON", "INPUT", "SELECT"].includes(
          (e.target as HTMLElement).tagName,
        )
      ) {
        e.preventDefault();
        control("toggle");
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", key);
      listeners.forEach((l) => l.then((off) => off()));
    };
  }, []);
  const albums = useMemo(
    () => Array.from(new Map(tracks.map((t) => [t.album_id, t])).values()),
    [tracks],
  );
  const last = useRef<Track>();
  const visible = useMemo(
    () => tracks.find((t) => t.id === state.id),
    [tracks, state.id],
  );
  useEffect(() => {
    if (visible) last.current = visible;
  }, [visible]);
  const retained =
    !visible && last.current?.id === state.id ? last.current : undefined;
  const current = visible ?? retained ?? tracks[0];
  const albumId = current?.album_id;
  const art = useBook(albumId, tracks);
  const songs = useMemo(
    () =>
      retained ? [retained] : tracks.filter((t) => t.album_id === albumId),
    [tracks, albumId, retained],
  );
  const who =
    songs.length && songs.every((t) => t.artist === current?.artist)
      ? current?.artist
      : songs.length
        ? "群星"
        : "";
  const duration = songs.reduce((sum, t) => sum + t.seconds, 0);
  useEffect(() => {
    if (!libraryOpen) main.current?.scrollTo(0, 0);
  }, [albumId, libraryOpen]);
  useEffect(() => {
    setDrag(null);
  }, [state.id]);
  const toggleLike = async (id: number) => {
    try {
      await invoke("like", { id });
      setLiked((previous) => {
        const next = new Set(previous);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    } catch (e) {
      report(e);
    }
  };
  return (
    <>
      <header>
        <div className="brand">
          <Icon name="wave" />
          Resonance
        </div>
        <nav className="view-nav" aria-label="頁面">
          <button
            aria-pressed={!libraryOpen}
            onClick={() => showLibrary(false)}
          >
            正在播放
          </button>
          <button
            id="my-music"
            aria-pressed={libraryOpen}
            onClick={() => showLibrary(true)}
          >
            我的音樂
          </button>
        </nav>
        <QuickSearch
          onSave={playlists.save}
          tracks={tracks}
          filters={catalog.filters}
          filter={filter}
          saving={saving}
          total={catalog.total}
          lessons={catalog.lesson_count}
          onPlay={(id) => {
            setNote("");
            control("select", id);
          }}
          scanning={scanning}
          notice={playlists.message || note}
          locate={() => browse(true)}
          scan={() => invoke("discover").catch(report)}
        />
        <div className="flex">
          <button id="files" onClick={() => browse(false)}>
            選擇歌曲
          </button>
          <button id="open" onClick={() => browse(true)}>
            <Icon name="folder" />
            加入資料夾
          </button>
        </div>
      </header>
      <main
        ref={main}
        className={libraryOpen ? "library-open" : !current ? "empty" : ""}
      >
        <MyMusic
          visible={libraryOpen}
          tracks={tracks}
          removed={catalog.removed}
          changeSong={async (id, removed) => {
            setNote("");
            try {
              const [view, lists] = await invoke<[Catalog, Playlist[]]>(
                "change_song",
                { id, removed },
              );
              if (removed && last.current?.id === id) last.current = undefined;
              accept(view);
              playlists.setLists(lists);
              playlists.notify(
                removed
                  ? "已從曲庫移除，可在「已移除」中復原"
                  : view.tracks.some((t) => t.id === id)
                    ? "已復原至曲庫"
                    : "已復原，請調整搜尋篩選以顯示歌曲",
              );
            } catch (error) {
              report(error);
            }
          }}
          liked={liked}
          like={toggleLike}
          current={state.id}
          playing={state.playing}
          lists={playlists.lists}
          edit={playlists.open}
          play={(ids, start) => control("queue", { ids, start })}
          notice={note || state.error}
        />
        <section hidden={libraryOpen}>
          <div className="left">
            <div
              id="cover"
              hidden={!!art.book.cover}
              role="img"
              aria-label="山間落日插畫"
            >
              <canvas width="800" height="800" ref={cover} />
              <div id="artText">
                <span className="cut">{current?.album || "暮色"}</span>
                <div id="artBy" className="cut">
                  {who || "RESONANCE"}
                </div>
              </div>
            </div>
            {art.book.cover && (
              <button
                className="real-cover"
                title="檢視專輯圖集"
                onClick={() => art.view(art.book.cover)}
              >
                <Photo id={art.id} name={art.book.cover} large />
              </button>
            )}
            <div id="spec">
              <Icon name="wave" />
              <span>{current?.format || "LOCAL AUDIO"}</span>
            </div>
          </div>
          <div className="right">
            <div className="flex">
              <div className="kicker">
                {current
                  ? ["Album", art.year].filter(Boolean).join("  /  ")
                  : "Listening room"}
              </div>{" "}
              {(albums.length > 1 || (retained && albums.length > 0)) && (
                <select
                  value={albumId}
                  aria-label="切換專輯"
                  onChange={(e) =>
                    control(
                      "album",
                      albums.find((t) => t.album_id === +e.target.value)?.id,
                    )
                  }
                >
                  {retained && (
                    <option value={albumId} disabled>
                      目前播放 · 篩選外
                    </option>
                  )}
                  {albums
                    .filter((t) => t.album_id !== retained?.album_id)
                    .map((t) => (
                      <option key={t.album_id} value={t.album_id}>
                        {[t.album, t.artist].filter(Boolean).join(" · ")}
                      </option>
                    ))}
                </select>
              )}
            </div>
            <h1>
              {current?.album ||
                (catalog.total ? "沒有符合篩選的歌曲" : "聽一張專輯")}
            </h1>
            <p id="info">
              {current
                ? [who, songs.length + " 首", time(duration)]
                    .filter(Boolean)
                    .join(" · ")
                : catalog.total
                  ? "按上方搜尋按鈕，調整檔案類型或顯示聽力教材。"
                  : "加入一張專輯，依照原始曲序播放。"}
            </p>
            <p id="notice" role="status">
              {note ||
                state.error ||
                (retained ? "目前曲目不在篩選範圍內，仍可繼續播放。" : "")}
            </p>
            {!current ? (
              <div id="intro">
                <button id="choose" onClick={() => browse(true)}>
                  加入音樂資料夾
                </button>
                也可以將音檔或資料夾拖入視窗
                <br />
                曲庫和收藏都保存在這台電腦
              </div>
            ) : (
              <AlbumTabs key={albumId} art={art}>
                <div id="rows">
                  {songs.map((t, i) => (
                    <div
                      key={t.id}
                      className={"row " + (t.id === state.id ? "selected" : "")}
                    >
                      <button
                        className="song"
                        title={t.title}
                        onClick={() =>
                          t.id === state.id
                            ? control("toggle")
                            : control("select", t.id)
                        }
                      >
                        <span className="num">
                          {t.id === state.id && state.playing ? (
                            <Icon name="wave" />
                          ) : (
                            String(i + 1).padStart(2, "0")
                          )}
                        </span>
                        <span className="cut">{t.title}</span>
                        <time className="time">{time(t.seconds)}</time>
                      </button>
                      <button
                        title={liked.has(t.id) ? "取消收藏" : "收藏"}
                        aria-pressed={liked.has(t.id)}
                        className={"heart " + (liked.has(t.id) ? "liked" : "")}
                        onClick={() => toggleLike(t.id)}
                      >
                        <Icon name="heart" />
                      </button>
                    </div>
                  ))}
                </div>
              </AlbumTabs>
            )}
          </div>
        </section>
      </main>
      {playlists.dialog}
      {playlists.message && (
        <div className="saved-toast cut" role="status">
          {playlists.message}
        </div>
      )}
      <footer>
        <button
          id="position"
          title="查看正在播放的專輯"
          onClick={() => showLibrary(false)}
        >
          <span className="cut" id="title">
            {current?.title || "尚未選曲"}
          </span>
          <span className="cut" id="artist">
            {current?.artist || "本機音樂"}
          </span>
        </button>
        <div className="transport">
          <div className="controls">
            <button
              id="prev"
              title="上一首"
              disabled={!current}
              onClick={() => control("prev")}
            >
              <Icon name="prev" />
            </button>
            <button
              id="play"
              title={state.playing ? "暫停" : "播放"}
              data-playing={state.playing}
              disabled={!current}
              onClick={() => control("toggle")}
            >
              <Icon name={state.playing ? "pause" : "play"} />
            </button>
            <button
              id="next"
              title="下一首"
              disabled={!current}
              onClick={() => control("next")}
            >
              <Icon name="next" />
            </button>
            <button
              id="loop"
              title={modes[state.repeat]}
              className={["", "on", "on one"][state.repeat]}
              onClick={() => control("repeat")}
            >
              <Icon name="loop" />
            </button>
          </div>
          <div id="seekbar">
            <time id="now">{time(drag ?? state.position)}</time>
            <input
              aria-label="播放進度"
              id="seek"
              type="range"
              min="0"
              max={current?.seconds || 1}
              step=".01"
              disabled={!current}
              value={drag ?? state.position}
              onChange={(e) => setDrag(+e.target.value)}
              onPointerUp={(e) => {
                control("seek", +e.currentTarget.value);
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
              onKeyUp={(e) => {
                if (drag !== null) {
                  control("seek", +e.currentTarget.value);
                  setDrag(null);
                }
              }}
            />
            <time id="end">{time(current?.seconds || 0)}</time>
          </div>
        </div>
        <div className="volume flex">
          <button
            id="mute"
            title={state.muted ? "取消靜音" : "靜音"}
            onClick={() => control("mute")}
          >
            <Icon name={state.muted || !state.volume ? "silent" : "sound"} />
          </button>
          <input
            id="volume"
            type="range"
            min="0"
            max="1"
            step=".01"
            aria-label="音量"
            value={state.volume}
            onChange={(e) => control("volume", +e.target.value)}
          />
        </div>
      </footer>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
