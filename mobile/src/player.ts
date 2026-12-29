import { useEffect, useRef, useState } from "react";
import { sources } from "./import";
import { afterRemoval, type Song } from "./model";

export function usePlayer(
  songs: Song[],
  last: string,
  onChange: (id: string) => void,
  warn: (s: string) => void,
) {
  const [audio] = useState(() => new Audio());
  const [id, setId] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [mode, setMode] = useState(0);
  const [queue, setQueue] = useState<string[]>([]);
  const current = songs.find((t) => t.id === id) || songs[0];
  const line = queue.filter((x) => songs.some((t) => t.id === x));
  const order = line.includes(current?.id) ? line : songs.map((t) => t.id);
  const active = useRef("");
  const pending = useRef(0);
  const latest = useRef({ current, order, mode });
  latest.current = { current, order, mode };
  const events = useRef({ next: () => {}, prev: () => {}, toggle: () => {} });
  function locate(t: Song, at: number) {
    pending.current = at;
    if (audio.readyState >= 1) {
      try {
        audio.currentTime = t.start + at;
      } catch {}
    }
    setPos(at);
  }
  function begin(t: Song, run = true, at = 0) {
    const url = sources.get(t.source);
    if (!url) {
      warn("無法讀取音檔，請重新匯入");
      return;
    }
    const changed = audio.src !== new URL(url, document.baseURI).href;
    active.current = t.id;
    if (!run) audio.pause();
    if (changed) audio.src = url;
    setId(t.id);
    onChange(t.id);
    latest.current.current = t;
    locate(t, at);
    if (run)
      audio.play().catch((e) => {
        if (e.name !== "AbortError") warn("無法播放，請確認裝置支援此音訊格式");
      });
  }
  function move(d: number, auto = false) {
    const { order, current: t, mode } = latest.current;
    if (!t || !order.length) return;
    const i = order.indexOf(t.id);
    if (auto && mode === 2) {
      begin(t);
      return;
    }
    if (auto && i === order.length - 1 && mode === 0) {
      audio.pause();
      locate(t, 0);
      return;
    }
    const next = songs.find(
      (s) => s.id === order[(i + d + order.length) % order.length],
    );
    if (next) begin(next);
  }
  function toggle() {
    if (!audio.paused) audio.pause();
    else if (current) begin(current, true, pos);
  }
  events.current = { next: () => move(1, true), prev: () => move(-1), toggle };
  function play(t: Song, list: Song[]) {
    const ids = list.map((s) => s.id);
    setQueue(ids);
    latest.current.order = ids;
    begin(t);
  }
  function remove(t: Song) {
    setQueue(order.filter((k) => k !== t.id));
    if (current?.id !== t.id) return;
    const next = songs.find((s) => s.id === afterRemoval(order, t.id));
    if (next) begin(next, !audio.paused);
    else {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      active.current = "";
      setId("");
      onChange("");
      setPos(0);
    }
  }
  useEffect(() => {
    if (active.current && active.current !== current?.id) {
      audio.pause();
      active.current = "";
      setPos(0);
    }
  }, [current?.id]);
  useEffect(() => {
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const t = latest.current.current;
      if (t && active.current === t.id) locate(t, pending.current);
    };
    audio.onplaying = () => setPlaying(true);
    audio.onpause = () => setPlaying(false);
    audio.onerror = () => {
      if (audio.getAttribute("src")) warn("音檔無法播放，請檢查檔案格式");
    };
    const tick = () => {
      const t = latest.current.current;
      if (
        !t ||
        active.current !== t.id ||
        audio.seeking ||
        audio.readyState < 1
      )
        return;
      const at = audio.currentTime - t.start;
      if (!audio.paused && at >= t.duration - 0.012 && !audio.ended)
        events.current.next();
      else setPos(Math.min(t.duration, Math.max(at, 0)));
    };
    audio.ontimeupdate = tick;
    audio.onended = () => {
      if (audio.ended) events.current.next();
    };
    const handle = setInterval(() => {
      if (!audio.paused) tick();
    }, 65);
    return () => {
      clearInterval(handle);
      audio.pause();
    };
  }, [audio]);
  function seek(sec: number) {
    if (current) {
      if (active.current !== current.id) begin(current, false, sec);
      else locate(current, sec);
    }
  }
  return {
    current,
    playing,
    pos,
    play,
    remove,
    seek,
    toggle,
    move,
    mode,
    cycle: () => setMode((mode + 1) % 3),
    order,
  };
}
