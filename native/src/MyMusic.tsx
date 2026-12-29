import { useMemo, useState, useRef, useEffect } from "react";
import type { Track } from "./main";
import type { Playlist, Editor } from "./playlists";
import { Icon, time } from "./Icon";
import { sleeve } from "./sleeve";
import { AlbumTabs, Photo, useBook, WallCover } from "./Booklet";

const categories = {
  note: "單曲",
  artist: "歌手",
  album: "專輯",
  directory: "資料夾",
  heart: "我喜歡",
  trash: "已移除",
} as const;
type Category = keyof typeof categories;
type Key = string | number;
type View =
  { category: Category; key?: Key } | { category: "list"; key: number };
type Group = { name: string; key: Key; tracks: Track[] };
type Props = {
  removed: Track[];
  changeSong: (id: number, removed: boolean) => Promise<void>;
  visible: boolean;
  tracks: Track[];
  liked: Set<number>;
  like: (id: number) => void;
  current: number | null;
  playing: boolean;
  lists: Playlist[];
  edit: (editor: Editor) => void;
  play: (ids: number[], start: number) => void;
  notice: string;
};
function groupBy(
  tracks: Track[],
  identify: (t: Track) => Key,
  label: (t: Track) => string,
) {
  const groups = new Map<Key, Group>();
  for (const track of tracks) {
    const key = identify(track);
    if (!groups.has(key))
      groups.set(key, { key, name: label(track), tracks: [] });
    groups.get(key)!.tracks.push(track);
  }
  return [...groups.values()].sort((a, b) =>
    a.name.localeCompare(b.name, "zh-Hant", { numeric: true }),
  );
}
const artist = (t: Track) => t.artist || "未知歌手";
const pageSize = 80;
function Landscape() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    sleeve(canvas.current!);
  }, []);
  return <canvas aria-hidden="true" width="800" height="800" ref={canvas} />;
}
export function MyMusic({
  removed,
  changeSong,
  visible,
  tracks,
  liked,
  like,
  current,
  playing,
  lists,
  edit,
  play,
  notice,
}: Props) {
  const [view, setView] = useState<View>({ category: "note" });
  const [limit, setLimit] = useState(pageSize);
  const panel = useRef<HTMLDivElement>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<Track>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (target) confirmation.current?.showModal();
  }, [target]);
  async function updateSong(t: Track, remove: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      await changeSong(t.id, remove);
    } finally {
      setBusy(false);
      if (remove) confirmation.current?.close();
    }
  }
  const { category, key } = view;
  const groups = useMemo(
    () => ({
      artist: groupBy(tracks, artist, artist),
      album: groupBy(
        tracks,
        (t) => t.album_id,
        (t) => t.album || "未知專輯",
      ),
      directory: groupBy(
        tracks,
        (t) => t.folder_id,
        (t) => t.folder || "根目錄",
      ),
    }),
    [tracks],
  );
  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const list =
    category === "list" ? lists.find((p) => p.id === key) : undefined;
  const grouped =
    category === "album" || category === "directory" || category === "artist"
      ? groups[category]
      : undefined;
  const group = grouped?.find((g) => g.key === key);
  const art = useBook(
    visible && category === "album" && group
      ? group.tracks[0].album_id
      : undefined,
    tracks,
  );
  const overview = grouped && !group;
  const songs = useMemo(() => {
    if (category === "trash") return removed;
    if (list)
      return list.ids.map((id) => byId.get(id)).filter((t): t is Track => !!t);
    if (category === "heart") return tracks.filter((t) => liked.has(t.id));
    return group?.tracks ?? tracks;
  }, [list, byId, category, liked, tracks, group, removed]);
  const seconds = useMemo(
    () => songs.reduce((s, t) => s + t.seconds, 0),
    [songs],
  );
  useEffect(() => {
    if (category === "list" && !list) setView({ category: "note" });
    setLimit(pageSize);
    panel.current?.scrollTo(0, 0);
  }, [view, !!list]);
  if (!visible) return null;
  const name =
    list?.name ??
    group?.name ??
    (category === "list" ? "單曲" : categories[category]);
  const count = overview ? grouped.length : songs.length;
  const units =
    category === "artist"
      ? " 位歌手"
      : category === "album"
        ? " 張專輯"
        : " 個資料夾";
  const hidden = list ? list.ids.length - songs.length : 0;
  const ids = () => songs.map((t) => t.id);
  const save = (ids: number[]) => edit({ type: "save", ids });
  const showList = (id: number) => setView({ category: "list", key: id });
  return (
    <div className="collection">
      <aside>
        <h2>我的音樂</h2>
        <nav aria-label="音樂分類">
          {(Object.keys(categories) as Category[]).map((c) => (
            <button
              key={c}
              aria-pressed={category === c}
              onClick={() => setView({ category: c })}
            >
              <Icon name={c} />
              {categories[c]}
              <small>
                {c === "note"
                  ? tracks.length
                  : c === "heart"
                    ? liked.size
                    : c === "trash"
                      ? removed.length
                      : groups[c].length}
              </small>
            </button>
          ))}
        </nav>
        <div className="list-heading flex">
          自訂歌單
          <button
            title="新增歌單"
            onClick={() => edit({ type: "save", ids: [], created: showList })}
          >
            <Icon name="plus" />
          </button>
        </div>
        <nav aria-label="自訂歌單">
          {lists.map((l) => (
            <button
              key={l.id}
              aria-pressed={list?.id === l.id}
              title={l.name}
              onClick={() => showList(l.id)}
            >
              <Icon name="list" />
              <span className="cut">{l.name}</span>
              <small>{l.ids.length}</small>
            </button>
          ))}
          {!lists.length && (
            <button
              className="first-list"
              onClick={() => edit({ type: "save", ids: [], created: showList })}
            >
              建立第一張歌單
            </button>
          )}
        </nav>
      </aside>
      <div className="music-panel" ref={panel}>
        <div className="library-banner">
          {art.book.cover ? (
            <button
              className="banner-cover"
              title="檢視專輯圖集"
              onClick={() => art.view(art.book.cover)}
            >
              <Photo id={art.id} name={art.book.cover} />
            </button>
          ) : (
            <Landscape />
          )}
          <div className="banner-copy">
            {group && category !== "list" ? (
              <button
                className="return-group"
                onClick={() => setView({ category })}
              >
                <Icon name="back" />
                {categories[category]}
              </button>
            ) : (
              <div className="kicker">
                {list ? "Playlist" : "Local library"}
              </div>
            )}
            <h2 className="cut" title={name}>
              {name}
            </h2>
            <p>
              {overview
                ? count + units + " · " + tracks.length + " 首"
                : [
                    category === "album" && group
                      ? artist(group.tracks[0])
                      : "",
                    art.year,
                    count + " 首",
                    count ? time(seconds) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
            </p>
          </div>
        </div>
        {notice && (
          <p className="music-notice" role="status">
            {notice}
          </p>
        )}
        {category === "trash" && count > 0 && (
          <p className="music-notice">
            原始音檔仍在原處。復原後，歌曲會回到原有的歌單和收藏。
          </p>
        )}
        {!overview && category !== "trash" && (
          <div className="music-actions">
            <button
              className="primary play-all"
              disabled={!count}
              onClick={() => play(ids(), songs[0].id)}
            >
              <Icon name="play" />
              播放全部
            </button>
            <button disabled={!count} onClick={() => save(ids())}>
              <Icon name="plus" />
              全部加入歌單
            </button>
            {list && (
              <>
                <button onClick={() => edit({ type: "rename", list })}>
                  重新命名
                </button>
                <button onClick={() => edit({ type: "delete", list })}>
                  刪除歌單
                </button>
              </>
            )}
          </div>
        )}
        {hidden > 0 && (
          <p className="music-notice">
            有 {hidden} 首被篩選隱藏，可在搜尋中調整條件。
          </p>
        )}
        <AlbumTabs key={art.id} art={art}>
          {category === "trash" ? (
            songs.slice(0, limit).map((t) => (
              <div
                key={t.id}
                className="group-item removed-row"
                title={t.filename}
              >
                <span className="cut">
                  <strong className="cut">{t.title}</strong>
                  <small className="cut">
                    {[
                      artist(t),
                      t.album,
                      t.folder,
                      t.cue_frame != null ? "CUE" : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <button
                  disabled={busy}
                  onClick={() => updateSong(t, false)}
                  aria-label={"復原「" + t.title + "」"}
                >
                  復原
                </button>
              </div>
            ))
          ) : overview && category === "album" ? (
            <div className="album-wall">
              {grouped.slice(0, limit).map((g) => (
                <button
                  className="group-item wall-item"
                  key={g.key}
                  onClick={() => setView({ category, key: g.key })}
                >
                  <WallCover id={g.tracks[0].album_id} />
                  <strong className="cut">{g.name}</strong>
                  <small className="cut">
                    {g.tracks.every((t) => t.artist === g.tracks[0].artist)
                      ? artist(g.tracks[0])
                      : "群星"}{" "}
                    · {g.tracks.length} 首
                  </small>
                </button>
              ))}
            </div>
          ) : overview && category !== "list" ? (
            grouped.slice(0, limit).map((g) => (
              <button
                key={g.key}
                className="group-item"
                onClick={() => setView({ category, key: g.key })}
              >
                <span className={"group-art " + category}>
                  <Icon name={category} />
                </span>
                <span className="cut">
                  <strong className="cut">{g.name}</strong>
                  <small className="cut">
                    {category === "artist"
                      ? new Set(g.tracks.map((t) => t.album_id)).size +
                        " 張專輯"
                      : g.tracks[0].album}
                  </small>
                </span>
                <small>{g.tracks.length} 首</small>
                <Icon name="back" />
              </button>
            ))
          ) : (
            songs.slice(0, limit).map((t, i) => (
              <div
                key={t.id}
                className={"music-row" + (current === t.id ? " active" : "")}
              >
                <button
                  className="music-track"
                  title={t.filename}
                  onClick={() => play(ids(), t.id)}
                >
                  <span className="num">
                    {current === t.id && playing ? (
                      <Icon name="wave" />
                    ) : (
                      String(i + 1).padStart(2, "0")
                    )}
                  </span>
                  <span className="cut">
                    <strong className="cut">{t.title}</strong>
                    <small className="cut">{artist(t)}</small>
                  </span>
                  <small className="album-name cut">{t.album}</small>
                  <small className="codec">
                    {t.filename.split(".").pop()?.toUpperCase()}
                  </small>
                  <time>{time(t.seconds)}</time>
                </button>
                <button
                  title={liked.has(t.id) ? "取消收藏" : "收藏"}
                  aria-pressed={liked.has(t.id)}
                  className={liked.has(t.id) ? "liked" : ""}
                  onClick={() => like(t.id)}
                >
                  <Icon name="heart" />
                </button>
                <button title="加入歌單" onClick={() => save([t.id])}>
                  <Icon name="plus" />
                </button>
                {category === "note" && (
                  <button
                    title="從曲庫移除"
                    aria-label={"從曲庫移除「" + t.title + "」"}
                    disabled={busy}
                    onClick={() => {
                      setTarget(t);
                    }}
                  >
                    <Icon name="trash" />
                  </button>
                )}
                {list && (
                  <button
                    title="從歌單移除"
                    onClick={() =>
                      edit({
                        type: "remove",
                        list,
                        track: t.id,
                        title: t.title,
                      })
                    }
                  >
                    <Icon name="remove" />
                  </button>
                )}
              </div>
            ))
          )}
          {!count && !hidden && (
            <p className="music-empty">
              {list
                ? "搜尋歌曲後，點「＋」加入這張歌單。"
                : category === "trash"
                  ? "沒有已移除的歌曲。"
                  : category === "heart"
                    ? "點歌曲旁的愛心，將喜歡的歌放在這裡。"
                    : "尚無符合的音樂，請加入資料夾或調整搜尋篩選。"}
            </p>
          )}
          {count > limit && (
            <button
              className="more-music"
              onClick={() => setLimit((n) => n + pageSize)}
            >
              顯示更多（{limit} / {count}）
            </button>
          )}
        </AlbumTabs>
      </div>
      {target && (
        <dialog
          className="playlist-dialog remove-dialog"
          ref={confirmation}
          aria-labelledby="remove-heading"
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
          onClose={() => setTarget(undefined)}
        >
          <h2 id="remove-heading">從曲庫移除歌曲？</h2>
          <p>
            「{target?.title}」<br />
            <small>
              {target &&
                [artist(target), target.album, target.filename]
                  .filter(Boolean)
                  .join(" · ")}
            </small>
          </p>
          <p>
            {target?.cue_frame != null
              ? "只移除此 CUE 分軌，整軌音檔和其他分軌都會保留。"
              : "原始音檔會保留。"}
            歌曲將從曲庫和歌單中隱藏，重掃也會略過。可在「已移除」復原。
          </p>
          <div className="confirm">
            <button
              disabled={busy}
              onClick={() => confirmation.current?.close()}
            >
              取消
            </button>
            <button
              disabled={busy}
              className="primary"
              onClick={() => target && updateSong(target, true)}
            >
              確認移除
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
