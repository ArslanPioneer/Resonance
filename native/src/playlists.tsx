import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";

export type Playlist = { id: number; name: string; ids: number[] };
type Change =
  | { type: "create"; name: string; ids: number[] }
  | { type: "add"; id: number; ids: number[] }
  | { type: "rename"; id: number; name: string }
  | { type: "remove"; id: number; track: number }
  | { type: "delete"; id: number };
export type Editor =
  | { type: "save"; ids: number[]; created?: (id: number) => void }
  | { type: "rename"; list: Playlist }
  | { type: "delete"; list: Playlist }
  | { type: "remove"; list: Playlist; track: number; title: string };

export function usePlaylists(report: (e: unknown) => void) {
  const [lists, setLists] = useState<Playlist[]>([]);
  const [editor, open] = useState<Editor | null>(null);
  const [message, notify] = useState("");
  useEffect(() => {
    invoke<Playlist[]>("playlists", { edit: null })
      .then(setLists)
      .catch(report);
  }, []);
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => notify(""), 3000);
      return () => clearTimeout(t);
    }
  }, [message]);
  const commit = async (edit: Change) => {
    const result = await invoke<Playlist[]>("playlists", { edit });
    setLists(result);
    if (edit.type === "create") {
      notify(
        "已建立「" + result[0].name + "」 · " + result[0].ids.length + " 首",
      );
      if (editor?.type === "save") editor.created?.(result[0].id);
    } else if (edit.type === "add") {
      const list = result.find((l) => l.id === edit.id)!;
      const count =
        list.ids.length -
        (lists.find((l) => l.id === edit.id)?.ids.length ?? 0);
      notify(
        count
          ? "已加入 " + count + " 首到「" + list.name + "」"
          : "歌曲已在「" + list.name + "」中",
      );
    } else
      notify(
        {
          delete: "已刪除歌單",
          remove: "已從歌單移除歌曲",
          rename: "已更新歌單名稱",
        }[edit.type],
      );
    open(null);
  };
  return {
    lists,
    setLists,
    notify,
    open,
    message,
    save: (ids: number[]) => open({ type: "save", ids }),
    dialog: editor && (
      <PlaylistDialog
        editor={editor}
        lists={lists}
        commit={commit}
        close={() => open(null)}
      />
    ),
  };
}

function PlaylistDialog({
  editor,
  lists,
  commit,
  close,
}: {
  editor: Editor;
  lists: Playlist[];
  commit: (edit: Change) => Promise<void>;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(
    editor.type === "rename" ? editor.list.name : "",
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = editor.type === "save";
  const adding = saving && editor.ids.length > 0;
  const title = saving
    ? adding
      ? "加入歌單"
      : "新增歌單"
    : editor.type === "rename"
      ? "重新命名"
      : editor.type === "remove"
        ? "從歌單移除"
        : "刪除歌單";
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const submit = async (edit: Change) => {
    if (busy) return;
    setBusy(true);
    try {
      await commit(edit);
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  };
  return (
    <dialog
      className="playlist-dialog"
      aria-labelledby="edit-heading"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="flex">
        <h2 id="edit-heading">
          {title}
          {adding && <small> · {editor.ids.length} 首</small>}
        </h2>
        <button disabled={busy} aria-label="關閉歌單視窗" onClick={close}>
          ×
        </button>
      </div>
      {adding && lists.length > 0 && (
        <div className="destinations">
          {lists.map((list) => (
            <button
              key={list.id}
              disabled={busy}
              onClick={() =>
                submit({ type: "add", id: list.id, ids: editor.ids })
              }
            >
              <span className="cut">{list.name}</span>
              <small>{list.ids.length} 首</small>
              <span>＋</span>
            </button>
          ))}
        </div>
      )}
      {saving || editor.type === "rename" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            submit(
              saving
                ? { type: "create", ids: editor.ids, name }
                : { type: "rename", id: editor.list.id, name },
            );
          }}
        >
          <input
            aria-label="歌單名稱"
            maxLength={60}
            placeholder={adding ? "或輸入新歌單名稱" : "輸入歌單名稱"}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
          />
          <button className="primary" disabled={busy || !name.trim()}>
            {adding ? "建立並加入" : saving ? "建立" : "儲存"}
          </button>
        </form>
      ) : (
        <>
          <p>
            {editor.type === "delete"
              ? "確定要刪除「" + editor.list.name + "」嗎？"
              : "從「" +
                editor.list.name +
                "」移除「" +
                editor.title +
                "」嗎？"}
            曲庫和原始音檔都會保留。
          </p>
          <div className="confirm">
            <button disabled={busy} onClick={close}>
              取消
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                submit(
                  editor.type === "remove"
                    ? {
                        type: "remove",
                        id: editor.list.id,
                        track: editor.track,
                      }
                    : { type: "delete", id: editor.list.id },
                )
              }
            >
              確認{editor.type === "remove" ? "移除" : "刪除"}
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
