import React, { useState, useEffect, useMemo, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  AudioLines,
  Plus,
  Search,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Music2,
  LibraryBig,
  ListMusic,
  Heart,
  Ellipsis,
  Play,
  Pause,
  SkipForward,
  SkipBack,
  SlidersHorizontal,
  Trash2,
  RotateCcw,
  FolderOpen,
  FilePlus2,
  Disc3,
  Repeat,
  Repeat1,
  ArrowRight,
  ListPlus,
  Check,
  X,
  Mic2,
  Image as Picture,
  ArrowDownToLine,
  Pencil,
  AlignLeft,
} from "lucide-react";
import {
  initial,
  classic,
  playable,
  albumKey,
  toggle,
  fmt,
  type Song,
  type Prefs,
} from "./model";
import { books, restore, ingest } from "./import";
import { demo, covers } from "./art";
import { usePlayer } from "./player";
import { buildIndex, findTracks } from "./search";
import "./style.css";
const cat = ["單曲", "歌手", "專輯", "資料夾"];
const tabs = ["我的音樂", "歌單", "搜尋"];
const storeKey = "resonance.ios.v1";
function prefs(): Prefs {
  try {
    return {
      ...initial,
      ...JSON.parse(localStorage.getItem(storeKey) || "{}"),
    };
  } catch {
    return initial;
  }
}
function App() {
  const [data, setData] = useState(demo);
  const [p, set] = useState(prefs);
  const [tab, setTab] = useState(0),
    [category, setCategory] = useState(0);
  const [detail, open] = useState("");
  const [query, search] = useState(""),
    [toast, msg] = useState(""),
    [progress, report] = useState("");
  const [modal, sheet] = useState(""),
    [name, type] = useState(""),
    [photo, zoom] = useState("");
  const [target, select] = useState<Song>(),
    [chosen, pick] = useState<string[]>([]);
  const [limit, more] = useState(80);
  const input = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  function update(changes: Partial<Prefs>) {
    set((old) => ({ ...old, ...changes }));
  }
  useEffect(() => {
    restore()
      .then((v) => setData([...v, ...demo]))
      .catch(() => msg("無法開啟裝置曲庫，請檢查儲存空間"));
    folder.current?.setAttribute("webkitdirectory", "");
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(storeKey, JSON.stringify(p));
    } catch {
      msg("偏好設定無法儲存");
    }
  }, [p]);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => msg(""), 3200);
      return () => clearTimeout(t);
    }
  }, [toast]);
  useEffect(() => {
    if (modal) {
      if (!dialog.current?.open) dialog.current?.showModal();
      dialog.current?.scrollTo(0, 0);
    } else dialog.current?.close();
  }, [modal]);
  useEffect(() => {
    main.current?.scrollTo(0, 0);
    more(80);
  }, [category, tab, detail, query]);
  const tracks = useMemo(
    () =>
      data
        .filter((t) => playable(t, p))
        .sort(
          (a, b) =>
            a.album.localeCompare(b.album, "zh-Hant") || a.order - b.order,
        ),
    [data, p.removed, p.formats, p.lessons],
  );
  const removed = data.filter((t) => p.removed.includes(t.id));
  const liked = tracks.filter((s) => p.liked.includes(s.id));
  const player = usePlayer(tracks, p.last, (last) => update({ last }), msg);
  const { current, playing } = player;
  const index = useMemo(() => buildIndex(tracks), [tracks]);
  const results = useMemo(
    () =>
      query.trim() ? findTracks(index, query).map((i) => tracks[i]) : tracks,
    [index, query, tracks],
  );
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const songsFor = (ids: string[]) => ids.flatMap((id) => byId.get(id) || []);
  const groupKey = (t: Song) =>
    category === 1 ? t.artist : category === 2 ? albumKey(t) : t.folder;
  const groups = new Map<string, Song[]>();
  if (tab === 0 && category)
    for (const t of tracks) {
      const k = groupKey(t);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(t);
    }
  const lists = p.lists;
  const list =
    tab === 1 && detail.startsWith("mix:")
      ? lists.find((l) => l.name === detail.slice(4))
      : undefined;
  const trash = tab === 1 && detail === "trash";
  const songs =
    tab === 2
      ? results
      : tab === 0
        ? groups.get(detail) || tracks
        : trash
          ? removed
          : list
            ? songsFor(list.ids)
            : liked;
  const album =
    tab === 0 && category === 2 && !!detail && songs.length
      ? songs[0]
      : undefined;
  const book = album && books.get(albumKey(album));
  const hero = tracks.find((t) => t.source !== "coast") || tracks[0];
  const featured = hero
    ? tracks.filter((t) => albumKey(t) === albumKey(hero))
    : [];
  const title =
    tab === 0
      ? detail
        ? category === 2
          ? songs[0]?.album
          : detail
        : tabs[0]
      : tab === 2
        ? tabs[2]
        : list?.name || (trash ? "已移除" : detail ? "我喜歡" : "歌單");
  function picture(t: Song) {
    const k = albumKey(t),
      pics = books.get(k)?.pictures;
    return (
      pics?.[Number(p.art[k])] ||
      t.art ||
      pics?.[0] ||
      covers[t.album.length % 3]
    );
  }
  function goto(n: number, c = 0, key = "") {
    setTab(n);
    setCategory(c);
    open(key);
    sheet("");
    search("");
  }
  function add(ids: string[]) {
    pick(ids);
    type("");
    sheet("add");
  }
  function save(which: string) {
    const value = which.trim();
    if (!value) return;
    const exist = lists.find((l) => l.name === value);
    const mix = {
      name: value,
      ids: [...new Set([...(exist?.ids || []), ...chosen])],
    };
    update({
      lists: exist
        ? lists.map((l) => (l === exist ? mix : l))
        : [...lists, mix],
    });
    sheet("");
    msg("已儲存至「" + value + "」");
  }
  async function files(el: HTMLInputElement) {
    const selected = Array.from(el.files || []);
    el.value = "";
    if (!selected.length) return;
    report("準備匯入…");
    sheet("");
    try {
      const ids: string[] = [];
      const r = await ingest(selected, report, (added) => {
        ids.push(...added.map((t) => t.id));
        setData((old) => [
          ...added,
          ...old.filter((s) => s.source !== added[0].source),
        ]);
      });
      const hidden = ids.filter((id) => p.removed.includes(id)).length;
      goto(0);
      msg(
        [
          r.count ? "已讀取 " + r.count + " 首" : "找不到可匯入的音樂",
          hidden ? "已移除 " + hidden + " 首仍隱藏" : "",
          r.failed ? "略過 " + r.failed + " 個無法讀取的項目" : "",
          r.unused ? "請同時選擇 CUE 和音檔" : "",
        ]
          .filter(Boolean)
          .join(" · "),
      );
    } catch (e) {
      msg(e instanceof Error ? e.message : "匯入失敗，請檢查檔案");
    } finally {
      report("");
    }
  }
  const like = (t: Song) => update({ liked: toggle(p.liked, t.id) });
  function heart(t: Song) {
    const active = p.liked.includes(t.id);
    return (
      <button
        aria-label={active ? "取消收藏" : "收藏"}
        className={active ? "red" : "dim"}
        onClick={() => like(t)}
      >
        <Heart size={20} fill={active ? "currentColor" : "none"} />
      </button>
    );
  }
  function entry(t: Song, queue: Song[]) {
    const active = current?.id === t.id && playing;
    return (
      <div className="row" key={t.id}>
        <button
          disabled={trash}
          className="track"
          onClick={() => (active ? player.toggle() : player.play(t, queue))}
        >
          <img src={picture(t)} />
          <span className="info">
            <strong className={active ? "red" : ""}>
              {active && <AudioLines size={15} />} {t.title}
            </strong>
            <small>
              <b>{t.format}</b>
              {t.artist}
              {t.cue ? " · CUE" : ""}
            </small>
          </span>
        </button>
        {trash ? (
          <button
            className="red restore"
            onClick={() => {
              update({ removed: toggle(p.removed, t.id) });
              msg("已復原，原歌單和收藏會保留");
            }}
          >
            <RotateCcw size={16} />
            復原
          </button>
        ) : (
          <>
            {heart(t)}
            <button
              aria-label={"更多操作 " + t.title}
              onClick={() => {
                select(t);
                sheet("song");
              }}
            >
              <Ellipsis size={22} />
            </button>
          </>
        )}
      </div>
    );
  }
  function line(
    label: string,
    icon: React.ReactNode,
    n: number,
    click: () => void,
    img?: string,
  ) {
    return (
      <button key={label} className="item" onClick={click}>
        {img ? <img src={img} /> : <i>{icon}</i>}
        <span className="info">
          <strong>{label}</strong>
          <small>{n} 首</small>
        </span>
        <ChevronRight size={18} color="#99958e" />
      </button>
    );
  }
  function action(
    label: string,
    icon: React.ReactNode,
    fn: () => void,
    danger = false,
  ) {
    return (
      <button className={"action " + (danger ? "red" : "")} onClick={fn}>
        {icon}
        {label}
      </button>
    );
  }
  const icon = playing ? (
    <Pause fill="currentColor" />
  ) : (
    <Play fill="currentColor" />
  );
  const isRoot = tab === 0 && !category && !detail;
  const groupPage = tab === 0 && category > 0 && !detail;
  const listPage = tab === 1 && !detail;
  return (
    <div className="app">
      <input
        hidden
        type="file"
        multiple
        ref={input}
        onChange={(e) => files(e.target)}
      />
      <input
        hidden
        type="file"
        multiple
        ref={folder}
        onChange={(e) => files(e.target)}
      />
      <main ref={main}>
        <header>
          {detail ? (
            <button className="back" onClick={() => open("")}>
              <ChevronLeft />
              {tab === 1 ? "歌單" : cat[category]}
            </button>
          ) : (
            <span className="brand">
              <AudioLines strokeWidth={2.6} size={26} />
              Resonance
            </span>
          )}
          <div className="tools">
            {list ? (
              <button
                aria-label="管理歌單"
                onClick={() => {
                  type(list.name);
                  sheet("edit");
                }}
              >
                <Ellipsis />
              </button>
            ) : (
              <button aria-label="篩選" onClick={() => sheet("filters")}>
                <SlidersHorizontal size={20} />
              </button>
            )}
            <button
              aria-label={listPage ? "新增歌單" : "匯入音樂"}
              className="plus"
              disabled={!!progress}
              onClick={() => (listPage ? add([]) : sheet("import"))}
            >
              <Plus size={23} />
            </button>
          </div>
        </header>
        <h1>{title}</h1>
        {tab === 0 && !detail && (
          <nav className="cats">
            {cat.map((label, i) => (
              <button
                key={label}
                aria-pressed={category === i}
                onClick={() => setCategory(i)}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
        {tab === 2 && (
          <label className="search">
            <Search size={20} />
            <input
              autoFocus
              placeholder="歌曲、歌手、專輯或拼音"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query && (
              <button aria-label="清空搜尋" onClick={() => search("")}>
                <X size={18} />
              </button>
            )}
          </label>
        )}
        {isRoot && hero && (
          <article
            className="hero"
            style={{ backgroundImage: 'url("' + picture(hero) + '")' }}
          >
            <button
              className="feature"
              onClick={() => goto(0, 2, albumKey(hero))}
            >
              <span>
                <Disc3 size={14} />
                {hero.source === "coast" ? "原創試聽" : "精選專輯"}
              </span>
              <strong>{hero.album}</strong>
              <small>
                {hero.artist} · {featured.length} 首
              </small>
            </button>
            <button
              className="go"
              aria-label="播放精選專輯"
              onClick={() => player.play(hero, featured)}
            >
              <Play size={21} fill="currentColor" />
            </button>
          </article>
        )}
        {groupPage && (
          <div className={category === 2 ? "grid" : ""}>
            {[...groups].map(([k, g]) =>
              category === 2 ? (
                <button className="album" key={k} onClick={() => open(k)}>
                  <img src={picture(g[0])} />
                  <strong>{g[0].album}</strong>
                  <small>
                    {g[0].artist} · {g.length} 首
                  </small>
                </button>
              ) : (
                line(
                  k,
                  category === 1 ? <Mic2 /> : <FolderOpen />,
                  g.length,
                  () => open(k),
                )
              ),
            )}
          </div>
        )}
        {album && (
          <div className="albumPage">
            <button onClick={() => zoom(picture(album))}>
              <img src={picture(album)} />
            </button>
            <div>
              <strong>{album.artist}</strong>
              <small>
                {songs.length} 首 ·{" "}
                {fmt(songs.reduce((n, t) => n + t.duration, 0))}
              </small>
              {book?.intro && (
                <button className="red" onClick={() => sheet("intro")}>
                  <AlignLeft size={16} />
                  簡介
                </button>
              )}
              {!!book?.pictures.length && (
                <button className="red" onClick={() => sheet("photos")}>
                  <Picture size={16} />
                  圖集
                </button>
              )}
            </div>
          </div>
        )}
        {listPage ? (
          <>
            {line("我喜歡", <Heart fill="currentColor" />, liked.length, () =>
              open("love"),
            )}
            {line("已移除", <Trash2 />, removed.length, () => open("trash"))}
            <div className="heading">
              <strong>自訂歌單</strong>
              <button onClick={() => add([])} aria-label="建立歌單">
                <Plus size={21} />
              </button>
            </div>
            {lists.map((l) => {
              const a = songsFor(l.ids);
              return line(
                l.name,
                <ListMusic />,
                a.length,
                () => open("mix:" + l.name),
                a.length ? picture(a[0]) : "",
              );
            })}
            {!lists.length && (
              <button className="emptybutton" onClick={() => add([])}>
                ＋ 建立第一張歌單
              </button>
            )}
          </>
        ) : (
          !groupPage &&
          songs.length > 0 && (
            <>
              {!trash ? (
                <div className="heading">
                  <button
                    aria-label="播放全部"
                    onClick={() => player.play(songs[0], songs)}
                  >
                    <span className="smallPlay">
                      <Play size={13} fill="white" />
                    </span>
                    播放全部 <em>{songs.length}</em>
                  </button>
                  <button
                    aria-label="全部加入歌單"
                    onClick={() => add(songs.map((t) => t.id))}
                  >
                    <ListPlus size={23} />
                    {tab === 2 ? "存入歌單" : ""}
                  </button>
                </div>
              ) : (
                <p>原始音檔已保留。復原後會重新套用格式篩選。</p>
              )}
              {songs.slice(0, limit).map((t) => entry(t, songs))}
              {songs.length > limit && (
                <button
                  className="emptybutton"
                  onClick={() => more(limit + 80)}
                >
                  顯示更多
                </button>
              )}
            </>
          )
        )}
        {!songs.length && !listPage && (
          <div className="empty">
            <Music2 size={32} />
            <p>
              {trash
                ? "沒有已移除的歌曲"
                : tab === 2
                  ? "找不到符合的音樂"
                  : "這裡還沒有歌曲"}
            </p>
            {!trash && (
              <button
                className="red"
                onClick={() => (list ? goto(2) : sheet("import"))}
              >
                {list ? "搜尋歌曲" : "匯入音樂"}
              </button>
            )}
            {removed.length > 0 && !trash && (
              <button onClick={() => goto(1, 0, "trash")}>查看已移除</button>
            )}
          </div>
        )}
      </main>
      <footer>
        {current && (
          <div className="mini">
            <button
              className="track"
              onClick={() => sheet("player")}
              aria-label="正在播放"
            >
              <img src={picture(current)} />
              <span className="info">
                <strong>{current.title}</strong>
                <small>{current.artist}</small>
              </span>
            </button>
            <button
              aria-label={playing ? "暫停" : "播放"}
              onClick={player.toggle}
            >
              {icon}
            </button>
            <button aria-label="下一首" onClick={() => player.move(1)}>
              <SkipForward fill="currentColor" size={22} />
            </button>
            <div
              className="progress"
              style={{ width: (player.pos / current.duration) * 100 + "%" }}
            />
          </div>
        )}
        <nav className="bottom">
          {[LibraryBig, ListMusic, Search].map((Icon, i) => (
            <button aria-pressed={tab === i} key={i} onClick={() => goto(i)}>
              <Icon size={23} />
              {tabs[i]}
            </button>
          ))}
        </nav>
      </footer>
      <dialog
        ref={dialog}
        className={modal === "player" ? "full" : ""}
        onCancel={() => sheet("")}
        onClick={(e) => {
          if (e.target === dialog.current) sheet("");
        }}
      >
        <section>
          <div className="dialogHead">
            <h2>
              {
                {
                  song: "歌曲選項",
                  filters: "曲庫篩選",
                  import: "匯入音樂",
                  player: "正在播放",
                  add: chosen.length ? "加入歌單" : "新增歌單",
                  remove: "從曲庫移除？",
                  intro: "專輯簡介",
                  photos: "專輯圖集",
                  edit: "管理歌單",
                  delete: "刪除歌單？",
                }[modal]
              }
            </h2>
            <button aria-label="關閉" onClick={() => sheet("")}>
              {modal === "player" ? <ChevronDown /> : <X size={19} />}
            </button>
          </div>
          {modal === "import" && (
            <>
              <p>
                在「檔案」中同時選取音樂、CUE、封面與簡介。也能選取一張專輯的
                ZIP 檔。
              </p>
              {action("從「檔案」選取", <FilePlus2 />, () =>
                input.current?.click(),
              )}
              {folder.current &&
                "webkitdirectory" in folder.current &&
                action("選取資料夾", <FolderOpen />, () =>
                  folder.current?.click(),
                )}
              <p>
                檔案只儲存在這台裝置。大型無損專輯建議直接選取 WAV 或 FLAC 和
                CUE。
              </p>
            </>
          )}
          {modal === "filters" && (
            <>
              <p>顯示的音樂格式</p>
              <div className="chips">
                {[...classic, "OGG", "OPUS"].map((f) => (
                  <button
                    key={f}
                    aria-pressed={p.formats.includes(f)}
                    onClick={() => update({ formats: toggle(p.formats, f) })}
                  >
                    {f}
                  </button>
                ))}
              </div>
              {action("包含聽力教材", p.lessons ? <Check /> : <Music2 />, () =>
                update({ lessons: !p.lessons }),
              )}
              {action("重設為常用格式", <RotateCcw />, () =>
                update({ formats: classic, lessons: false }),
              )}
              <button className="primary" onClick={() => sheet("")}>
                完成 · {tracks.length} 首
              </button>
            </>
          )}
          {modal === "player" && current && (
            <div className="player">
              <img className="big" src={picture(current)} />
              <div className="now">
                <span className="info">
                  <strong>{current.title}</strong>
                  <small>
                    {current.artist} · {current.album}
                  </small>
                </span>
                {heart(current)}
                <button
                  aria-label="歌曲選項"
                  onClick={() => {
                    select(current);
                    sheet("song");
                  }}
                >
                  <Ellipsis />
                </button>
              </div>
              <input
                aria-label="播放進度"
                type="range"
                min={0}
                max={current.duration}
                step=".05"
                value={player.pos}
                onChange={(e) => player.seek(+e.target.value)}
              />
              <div className="times">
                <small>{fmt(player.pos)}</small>
                <small>{fmt(current.duration)}</small>
              </div>
              <div className="controls">
                <button
                  aria-label="循環模式"
                  className={player.mode ? "red" : ""}
                  onClick={() => {
                    player.cycle();
                    msg(["全部循環", "單曲循環", "依序播放"][player.mode]);
                  }}
                >
                  {player.mode === 2 ? (
                    <Repeat1 />
                  ) : player.mode ? (
                    <Repeat />
                  ) : (
                    <ArrowRight />
                  )}
                </button>
                <button aria-label="上一首" onClick={() => player.move(-1)}>
                  <SkipBack fill="currentColor" />
                </button>
                <button
                  className="bigPlay"
                  aria-label={playing ? "暫停" : "播放"}
                  onClick={player.toggle}
                >
                  {icon}
                </button>
                <button aria-label="下一首" onClick={() => player.move(1)}>
                  <SkipForward fill="currentColor" />
                </button>
                <button aria-label="加入歌單" onClick={() => add([current.id])}>
                  <ListPlus />
                </button>
              </div>
              <p>
                {current.quality}
                {current.cue ? " · CUE" : ""}
              </p>
            </div>
          )}
          {target && (modal === "song" || modal === "remove") && (
            <>
              <div className="now">
                <img src={picture(target)} />
                <span className="info">
                  <strong>{target.title}</strong>
                  <small>
                    {target.artist} · {target.album}
                  </small>
                  <small>{target.quality}</small>
                </span>
              </div>
              {modal === "song" ? (
                <>
                  {action("加入歌單", <ListPlus />, () => add([target.id]))}
                  {action("查看專輯", <Disc3 />, () =>
                    goto(0, 2, albumKey(target)),
                  )}
                  {list &&
                    list.ids.includes(target.id) &&
                    action("從這張歌單移除", <ListMusic />, () => {
                      update({
                        lists: lists.map((l) =>
                          l === list
                            ? {
                                ...l,
                                ids: l.ids.filter((id) => id !== target.id),
                              }
                            : l,
                        ),
                      });
                      sheet("");
                    })}
                  {action(
                    "從曲庫移除",
                    <Trash2 />,
                    () => sheet("remove"),
                    true,
                  )}
                </>
              ) : (
                <>
                  <p>
                    {target.cue
                      ? "只移除這一首 CUE 分軌，其他分軌和整軌音檔都會保留。"
                      : "會保留原始音檔。"}
                    重掃也會略過，可在「歌單 → 已移除」復原。
                  </p>
                  <button
                    className="primary"
                    onClick={() => {
                      player.remove(target);
                      update({ removed: [...p.removed, target.id] });
                      sheet("");
                      msg("已移除，可在「歌單」復原");
                    }}
                  >
                    確認移除
                  </button>
                  <button className="cancel" onClick={() => sheet("")}>
                    取消
                  </button>
                </>
              )}
            </>
          )}
          {(modal === "add" || modal === "edit") && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!name.trim()) return;
                  if (modal === "edit" && list) {
                    if (
                      lists.some((l) => l !== list && l.name === name.trim())
                    ) {
                      msg("已有同名歌單");
                      return;
                    }
                    update({
                      lists: lists.map((l) =>
                        l === list ? { ...l, name: name.trim() } : l,
                      ),
                    });
                    open("mix:" + name.trim());
                    sheet("");
                  } else save(name);
                }}
              >
                <input
                  placeholder="輸入歌單名稱"
                  value={name}
                  maxLength={60}
                  onChange={(e) => type(e.target.value)}
                />
                <button className="primary" disabled={!name.trim()}>
                  {modal === "edit"
                    ? "儲存"
                    : chosen.length
                      ? "建立並加入"
                      : "建立"}
                </button>
              </form>
              {modal === "add" &&
                !!chosen.length &&
                lists.map((l) =>
                  line(l.name, <ListMusic />, songsFor(l.ids).length, () =>
                    save(l.name),
                  ),
                )}
              {modal === "edit" &&
                action("刪除歌單", <Trash2 />, () => sheet("delete"), true)}
            </>
          )}
          {modal === "delete" && list && (
            <>
              <p>刪除「{list.name}」？曲庫與音檔均保留。</p>
              <button
                className="primary"
                onClick={() => {
                  update({ lists: lists.filter((l) => l !== list) });
                  goto(1);
                }}
              >
                確認刪除
              </button>
            </>
          )}
          {modal === "intro" && <p className="intro">{book?.intro}</p>}
          {modal === "photos" && album && (
            <div className="grid">
              {book?.pictures.map((src, i) => (
                <div key={i}>
                  <button onClick={() => zoom(src)}>
                    <img src={src} />
                  </button>
                  <button
                    className="red cover"
                    onClick={() => {
                      update({
                        art: { ...p.art, [albumKey(album)]: String(i) },
                      });
                      sheet("");
                      msg("已更新專輯封面");
                    }}
                  >
                    設為封面
                  </button>
                </div>
              ))}
            </div>
          )}
          {modal && toast && (
            <div role="status" className="toast">
              {toast}
            </div>
          )}
        </section>
      </dialog>
      {photo && (
        <dialog
          className="photo"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => zoom("")}
          onClick={() => zoom("")}
        >
          <img src={photo} />
          <button aria-label="關閉相片">
            <X />
          </button>
        </dialog>
      )}
      {!modal && (toast || progress) && (
        <div className="toast" role="status">
          {progress || toast}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
