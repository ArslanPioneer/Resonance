import { useEffect, useRef, useState } from "react";
import type { SearchTrack } from "./search";
import { Icon } from "./Icon";
type Item = SearchTrack & { id: number; seconds: number };
export const classic = ["mp3", "flac", "wav", "m4a"];
const types = [...classic, "ogg", "aiff", "alac"];
export type Filters = { formats: string[]; lessons: boolean };
type Props = {
  tracks: Item[];
  total: number;
  lessons: number;
  filters: Filters;
  filter: (value: Filters) => void;
  saving: boolean;
  onPlay: (id: number) => void;
  onSave: (ids: number[]) => void;
  locate: () => void;
  scan: () => void;
  scanning: boolean;
  notice: string;
};
const isMac = /Mac/.test(navigator.platform);
const pageSize = 40;
function Magnifier() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10" cy="10" r="6.8" />
      <path d="M15 15l6 6" />
    </svg>
  );
}
export function QuickSearch({
  tracks,
  total,
  lessons,
  filters,
  filter,
  saving,
  onPlay,
  onSave,
  locate,
  scan,
  scanning,
  notice,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Uint32Array | null>(null);
  const [cursor, setCursor] = useState(0);
  const [failed, setFailed] = useState(false);
  const [opened, setOpened] = useState(false);
  const setTypes = (formats: string[]) => filter({ ...filters, formats });
  const page = Math.floor(cursor / pageSize) * pageSize;
  const count = hits?.length ?? 0;
  const show = () => {
    setOpened(true);
    if (!modal.current?.open) modal.current?.showModal();
    input.current?.focus();
    input.current?.select();
  };
  const close = () => {
    setOpened(false);
    modal.current?.close();
    setQuery("");
    setHits(null);
    setCursor(0);
  };
  const choose = (id: number) => {
    close();
    onPlay(id);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        !document.querySelector(".playlist-dialog[open],.album-viewer[open]") &&
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        ["k", "f"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!tracks.length) return;
    const w = new Worker(new URL("./search.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.current = w;
    setFailed(false);
    w.onerror = () => setFailed(true);
    w.onmessage = ({ data }) => {
      if (seq.current === data.seq) {
        setHits(data.ids);
        setCursor(0);
      }
    };
    w.postMessage({
      tracks: tracks.map(({ title, artist, album, filename }) => ({
        title,
        artist,
        album,
        filename,
      })),
    });
    return () => {
      w.terminate();
      worker.current = null;
    };
  }, [tracks]);
  useEffect(() => {
    const current = ++seq.current;
    setHits(null);
    setCursor(0);
    if (!opened || !tracks.length) return;
    if (!query.trim()) {
      setHits(Uint32Array.from({ length: tracks.length }, (_, i) => i));
      return;
    }
    const timer = setTimeout(
      () => worker.current?.postMessage({ query, seq: current }),
      45,
    );
    return () => clearTimeout(timer);
  }, [query, tracks, opened]);
  useEffect(() => {
    if (hits)
      document
        .getElementById("hit-" + cursor)
        ?.scrollIntoView({ block: "nearest" });
  }, [cursor, hits]);
  const term = query.trim();
  const text = !tracks.length
    ? total
      ? "目前篩選下沒有歌曲"
      : "曲庫還沒有歌曲"
    : !term
      ? "本機曲庫 · " + tracks.length.toLocaleString() + " 首"
      : failed
        ? "搜尋索引載入失敗，請重新開啟程式"
        : !hits
          ? "搜尋中…"
          : count
            ? count.toLocaleString() + " 首符合"
            : "找不到符合的歌曲";
  return (
    <>
      <button
        className="search-launch"
        aria-label="快速搜尋本機音樂"
        title="快速搜尋本機音樂"
        onClick={show}
      >
        <Magnifier />
        <span>搜尋本機音樂</span>
        <kbd>{isMac ? "⌘ K" : "Ctrl K"}</kbd>
      </button>
      <dialog
        ref={modal}
        aria-label="搜尋本機音樂"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          if (e.target === modal.current) close();
        }}
      >
        <div className="search-panel">
          <div className="search-field">
            <Magnifier />
            <input
              type="text"
              ref={input}
              value={query}
              autoComplete="off"
              spellCheck={false}
              role="combobox"
              aria-label="搜尋本機音樂"
              aria-autocomplete="list"
              aria-expanded={count > 0}
              aria-controls="search-results"
              aria-activedescendant={count ? "hit-" + cursor : undefined}
              placeholder="搜尋歌名、歌手、專輯或檔名"
              onChange={(e) => {
                setQuery(e.target.value);
                setHits(null);
                setCursor(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Escape") {
                  e.preventDefault();
                  close();
                  return;
                }
                if (!hits || !count) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  choose(tracks[hits[cursor]].id);
                }
                const step = (
                  {
                    ArrowDown: 1,
                    ArrowUp: -1,
                    PageDown: pageSize,
                    PageUp: -pageSize,
                  } as Record<string, number>
                )[e.key];
                if (step) {
                  e.preventDefault();
                  setCursor((old) =>
                    Math.max(0, Math.min(old + step, count - 1)),
                  );
                }
              }}
            />
            {query && (
              <button
                aria-label="清除搜尋"
                onClick={() => {
                  setQuery("");
                  input.current?.focus();
                }}
              >
                ×
              </button>
            )}
            <button className="dismiss" aria-label="關閉搜尋" onClick={close}>
              <kbd>Esc</kbd>
            </button>
          </div>
          <fieldset
            disabled={saving || scanning}
            className="type-filters"
            aria-label="檔案類型"
          >
            <div className="type-head">
              <strong>檔案類型</strong>
              <button onClick={() => setTypes(classic)}>常用格式</button>
              <button onClick={() => setTypes(types)}>全選</button>
              <span>{saving ? "儲存中…" : "自動儲存於本機"}</span>
            </div>
            <div className="type-options">
              {types.map((type) => {
                const yes = filters.formats.includes(type);
                return (
                  <button
                    key={type}
                    data-type={type}
                    aria-pressed={yes}
                    disabled={yes && filters.formats.length === 1}
                    title={
                      yes && filters.formats.length === 1
                        ? "至少保留一種格式"
                        : type.toUpperCase()
                    }
                    onClick={() =>
                      setTypes(
                        yes
                          ? filters.formats.filter((t) => t !== type)
                          : [...filters.formats, type],
                      )
                    }
                  >
                    {type.toUpperCase()}
                  </button>
                );
              })}
            </div>
            <label className="lesson-toggle">
              <input
                type="checkbox"
                checked={filters.lessons}
                onChange={(e) =>
                  filter({ ...filters, lessons: e.target.checked })
                }
              />
              包含聽力教材
              {lessons > 0 && (
                <span>
                  {filters.lessons ? "已收錄" : "已隱藏"}{" "}
                  {lessons.toLocaleString()} 個檔案
                </span>
              )}
            </label>
          </fieldset>
          <div className="search-meta">
            <span role="status">{text}</span>
            {hits && count > 0 && (
              <button
                className="save-results"
                disabled={saving}
                onClick={() =>
                  onSave(Array.from(hits, (idx) => tracks[idx].id))
                }
              >
                <Icon name="plus" />
                全部加入歌單
              </button>
            )}
            {count > pageSize && (
              <div className="pages">
                <button
                  disabled={!page}
                  aria-label="上一頁"
                  onClick={() => {
                    setCursor(page - pageSize);
                    input.current?.focus();
                  }}
                >
                  ‹
                </button>
                {page + 1}–{Math.min(count, page + pageSize)}
                <button
                  disabled={page + pageSize >= count}
                  aria-label="下一頁"
                  onClick={() => {
                    setCursor(page + pageSize);
                    input.current?.focus();
                  }}
                >
                  ›
                </button>
              </div>
            )}
          </div>
          <div id="search-results" role="listbox" aria-label="符合的歌曲">
            {hits &&
              Array.from(hits.slice(page, page + pageSize), (idx, i) => {
                const track = tracks[idx];
                if (!track) return null;
                return (
                  <div
                    role="option"
                    key={track.id}
                    id={"hit-" + (page + i)}
                    aria-selected={cursor === page + i}
                    title={track.filename}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(track.id)}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M7 4l13 8-13 8z" />
                    </svg>
                    <div className="hit-copy">
                      <strong className="cut">{track.title}</strong>
                      <span className="cut">
                        {[track.artist, track.album]
                          .filter(Boolean)
                          .join(" · ") || track.filename}
                      </span>
                    </div>
                    <small className="result-format">
                      {track.filename.split(".").pop()?.toUpperCase()}
                    </small>
                    <time>
                      {Math.floor(track.seconds / 60)}:
                      {String(Math.floor(track.seconds % 60)).padStart(2, "0")}
                    </time>
                    <button
                      className="save-hit"
                      title="加入歌單"
                      aria-label={"將「" + track.title + "」加入歌單"}
                      disabled={saving}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSave([track.id]);
                      }}
                    >
                      <Icon name="plus" />
                    </button>
                  </div>
                );
              })}
          </div>
          {!count && (
            <div className="search-tips">
              {!tracks.length && total
                ? "試試其他格式，或勾選「包含聽力教材」。已加入的檔案仍保留在曲庫中。"
                : !tracks.length
                  ? "掃描系統資料夾，或選擇音樂所在的位置。"
                  : term
                    ? "只搜尋已加入的音樂。歌曲在其他磁碟或網盤下載目錄？請選擇下方的「選擇其他資料夾」。"
                    : "支援繁簡中文、拼音和首字母。用空格組合多個關鍵字。"}
            </div>
          )}
          <div className="search-actions">
            <button
              disabled={scanning}
              onClick={scan}
              title="讀取系統「音樂」和「下載」資料夾及其子目錄，加入本機曲庫"
            >
              {scanning ? "正在掃描…" : "掃描「音樂」與「下載」"}
            </button>
            <button disabled={scanning} onClick={locate}>
              選擇其他資料夾
            </button>
            <span>↑ ↓ 選曲　↵ 播放</span>
          </div>
          {notice && !scanning && <p className="search-note">{notice}</p>}
        </div>
      </dialog>
    </>
  );
}
