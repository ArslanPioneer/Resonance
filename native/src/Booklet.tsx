import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "./Icon";
import "./booklet.css";

type Book = {
  photos: string[];
  cover: string | null;
  intro: string;
  custom: boolean;
};
const empty: Book = { photos: [], cover: null, intro: "", custom: false };
const pending = new Map<number, Promise<Book>>();
function readBook(id: number) {
  let request = pending.get(id);
  if (!request) {
    request = invoke<Book>("booklet", { id }).finally(() => pending.delete(id));
    pending.set(id, request);
  }
  return request;
}
export function useBook(id: number | undefined, revision: unknown) {
  const [data, setData] = useState<{ id: number; book: Book }>();
  const [picture, view] = useState<string | null>(null);
  const [error, report] = useState("");
  useEffect(() => {
    view(null);
    report("");
    if (!id) return;
    let live = true;
    const update = () =>
      readBook(id)
        .then((book) => {
          if (live) setData({ id, book });
        })
        .catch((e) => {
          if (live) report(String(e));
        });
    update();
    const channel = "cover-" + id;
    window.addEventListener(channel, update);
    return () => {
      live = false;
      window.removeEventListener(channel, update);
    };
  }, [id, revision]);
  const book = data && data.id === id ? data.book : empty;
  const choose = async (name: string | null) => {
    try {
      await invoke("choose_cover", { id, name });
      window.dispatchEvent(new Event("cover-" + id));
      view(null);
    } catch (e) {
      report(String(e));
    }
  };
  const year = book.intro.match(
    /(?:发行时间|發行時間|发行日期|發行日期|年份)\s*[:：]?\s*(\d{4})/,
  )?.[1];
  return { id: id ?? 0, book, year, view, choose, picture, error };
}
type Artwork = ReturnType<typeof useBook>;
function label(name: string) {
  return name === ":embedded" ? "音檔內嵌封面" : name;
}

// Limit simultaneous large image decodes even on a long album wall.
let active = 0;
const waiting: Array<() => void> = [];
async function photo(id: number, name: string, large: boolean) {
  if (active >= 2) await new Promise<void>((resolve) => waiting.push(resolve));
  else active++;
  try {
    const bytes = await invoke<ArrayBuffer>("album_photo", { id, name, large });
    return URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}
export function Photo({
  id,
  name,
  large = false,
}: {
  id: number;
  name: string;
  large?: boolean;
}) {
  const [url, set] = useState("");
  const [failed, fail] = useState(false);
  useEffect(() => {
    let live = true,
      src = "";
    set("");
    fail(false);
    photo(id, name, large)
      .then((s) => {
        if (live) {
          src = s;
          set(s);
        } else URL.revokeObjectURL(s);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [id, name, large]);
  return url ? (
    <img src={url} alt={label(name)} draggable={false} />
  ) : (
    <span className="photo-loading">{failed ? "無法顯示" : "…"}</span>
  );
}
export function WallCover({ id }: { id: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  const { book } = useBook(seen ? id : undefined, id);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (e) => {
        if (e[0].isIntersecting) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <span className="wall-cover" ref={ref}>
      {book.cover ? <Photo id={id} name={book.cover} /> : <Icon name="album" />}
    </span>
  );
}
function Viewer({ art, name }: { art: Artwork; name: string }) {
  const { id, book, choose, view } = art;
  const dialog = useRef<HTMLDialogElement>(null);
  const index = book.photos.indexOf(name);
  const move = (delta: number) =>
    view(
      book.photos[(index + delta + book.photos.length) % book.photos.length],
    );
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="album-viewer"
      aria-label="專輯圖集"
      ref={dialog}
      onCancel={() => view(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") move(-1);
        if (e.key === "ArrowRight") move(1);
      }}
    >
      <div className="viewer-head">
        <span className="cut">{label(name)}</span>
        <small>
          {index + 1} / {book.photos.length}
        </small>
        <button title="關閉圖集" onClick={() => view(null)}>
          ×
        </button>
      </div>
      <div className="viewer-pic">
        <button
          title="上一張"
          disabled={book.photos.length < 2}
          onClick={() => move(-1)}
        >
          <Icon name="back" />
        </button>
        <Photo id={id} name={name} large />
        <button
          title="下一張"
          disabled={book.photos.length < 2}
          onClick={() => move(1)}
        >
          <Icon name="back" />
        </button>
      </div>
      <div className="viewer-foot">
        {book.custom && (
          <button onClick={() => choose(null)}>恢復自動封面</button>
        )}
        <button
          className="primary"
          disabled={book.cover === name}
          onClick={() => choose(name)}
        >
          {book.cover === name ? "目前封面" : "設為專輯封面"}
        </button>
      </div>
      {art.error && <p role="alert">{art.error}</p>}
    </dialog>
  );
}
export function AlbumTabs({
  art,
  children,
}: {
  art: Artwork;
  children: ReactNode;
}) {
  const [tab, select] = useState("曲目");
  const { book, id, view, picture } = art;
  const intro = book.intro.trim();
  const photos = book.photos;
  const tabs = [
    "曲目",
    ...(intro ? ["專輯簡介"] : []),
    ...(photos.length ? ["圖集"] : []),
  ];
  const current = tabs.includes(tab) ? tab : "曲目";
  const sections = intro.split(/(?:内容简介|內容簡介)\s*[:：]/);
  const details =
    sections.length > 1
      ? sections[0]
          .split(/\r?\n/)
          .map((x) => x.split(/[:：]/))
          .filter((x) => x.length >= 2)
      : [];
  const story =
    sections.length > 1
      ? sections[1]
          .split(/(?:专辑曲目|專輯曲目)\s*[:：]/)[0]
          .trim()
          .replace(/([^\n])\r?\n(?!\r?\n)/g, "$1")
      : intro;
  return (
    <>
      {tabs.length > 1 && (
        <nav className="album-tabs" aria-label="專輯內容">
          {tabs.map((t) => (
            <button
              key={t}
              aria-pressed={current === t}
              onClick={() => select(t)}
            >
              {t}
              {t === "圖集" && <small>{photos.length}</small>}
            </button>
          ))}
        </nav>
      )}
      {current === "曲目" ? (
        children
      ) : current === "專輯簡介" ? (
        <article className="album-story">
          {details.length > 0 && (
            <dl>
              {details.map(([tag, ...value], i) => (
                <div key={i}>
                  <dt>{tag}</dt>
                  <dd>{value.join("：")}</dd>
                </div>
              ))}
            </dl>
          )}
          <p>{story}</p>
          {sections.length > 1 && (
            <details>
              <summary>查看完整簡介</summary>
              <p>{intro}</p>
            </details>
          )}
        </article>
      ) : (
        <div className="photo-grid">
          {photos.map((name) => (
            <button key={name} onClick={() => view(name)} title={label(name)}>
              <Photo id={id} name={name} />
              {book.cover === name && <span>封面</span>}
            </button>
          ))}
        </div>
      )}
      {picture && photos.includes(picture) && (
        <Viewer art={art} name={picture} />
      )}
    </>
  );
}
