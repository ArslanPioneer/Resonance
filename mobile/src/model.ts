export type Song = {
  id: string;
  source: string;
  title: string;
  artist: string;
  album: string;
  folder: string;
  filename: string;
  format: string;
  quality: string;
  start: number;
  duration: number;
  order: number;
  cue: boolean;
  art: string;
  lesson: boolean;
};
export type Book = { pictures: string[]; intro: string; cover?: string };
export type Mix = { name: string; ids: string[] };
export type Prefs = {
  liked: string[];
  removed: string[];
  lists: Mix[];
  formats: string[];
  lessons: boolean;
  last: string;
  art: Record<string, string>;
};
export const classic = ["FLAC", "WAV", "MP3", "M4A", "ALAC", "AAC", "AIFF"];
export const initial: Prefs = {
  liked: [],
  removed: [],
  lists: [],
  formats: classic,
  lessons: false,
  last: "",
  art: {},
};
export const albumKey = (s: Song) => JSON.stringify([s.folder, s.album]);
export const toggle = (a: string[], k: string) =>
  a.includes(k) ? a.filter((x) => x !== k) : [...a, k];
export const fmt = (n: number) =>
  Number.isFinite(n)
    ? Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0")
    : "–:––";
export function afterRemoval(queue: string[], id: string) {
  const pos = queue.indexOf(id);
  return pos < 0 || queue.length < 2 ? "" : queue[(pos + 1) % queue.length];
}
export function decode(data: ArrayBuffer) {
  const b = new Uint8Array(data);
  if (b[0] === 255 && b[1] === 254)
    return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 254 && b[1] === 255)
    return new TextDecoder("utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("gb18030").decode(b);
  }
}
type Part = { order: number; title: string; artist: string; start: number };
export function parseCue(text: string) {
  let file = "",
    album = "",
    artist = "",
    part: Part | undefined;
  const parts: Part[] = [];
  for (const line of text.split(/\r\n?|\n/)) {
    const [, tag, arg] = line.trim().match(/^(\S+)\s+(.+)$/) || [];
    if (!tag) continue;
    const val = arg.replace(/^"(.*)"$/, "$1").trim();
    switch (tag.toUpperCase()) {
      case "FILE":
        if (file) throw Error("多檔案 CUE");
        file =
          arg
            .match(/^(?:"([^"]+)"|(.+?))\s+\S+$/)
            ?.slice(1)
            .find(Boolean) || "";
        if (!file || /[\\/]/.test(file)) throw Error("CUE 需指向同資料夾音檔");
        break;
      case "TITLE":
        if (part) part.title = val;
        else album = val;
        break;
      case "PERFORMER":
        if (part) part.artist = val;
        else artist = val;
        break;
      case "TRACK":
        if (!/^\d+\s+AUDIO$/i.test(arg)) throw Error("非音訊分軌");
        part = { order: parseInt(arg), title: "", artist: "", start: -1 };
        parts.push(part);
        break;
      case "INDEX": {
        const m = arg.match(/^01\s+(\d+):([0-5]\d):(\d{2})$/);
        if (m && part && +m[3] < 75)
          part.start = (+m[1] * 60 + +m[2]) * 75 + +m[3];
      }
    }
  }
  if (
    !file ||
    !parts.length ||
    parts.some((t, i) => t.start < 0 || (i && parts[i - 1].start >= t.start))
  )
    throw Error("無效 CUE 時間");
  return { file, parts, album, artist };
}
export function split(s: Song, sheet?: ReturnType<typeof parseCue>) {
  if (!sheet) return [s];
  if (sheet.parts.at(-1)!.start / 75 >= s.duration)
    throw Error("分軌超過音檔長度");
  return sheet.parts.map((t, i) => ({
    ...s,
    id: s.source + "#" + t.start,
    order: t.order,
    title: t.title || "Track " + t.order,
    artist: t.artist || sheet.artist || s.artist,
    album: sheet.album || s.album,
    cue: true,
    start: t.start / 75,
    duration: (sheet.parts[i + 1]?.start / 75 || s.duration) - t.start / 75,
  }));
}
export function clean(label?: string) {
  const s = label?.trim() || "";
  return /^(?:no (artist|title)|unknown( artist| album)?|www\.|https?:\/\/)|�|[ÂÃÎÐ][\u0080-\u00bf]/i.test(
    s,
  )
    ? ""
    : s;
}
export function playable(s: Song, p: Prefs) {
  return (
    !p.removed.includes(s.id) &&
    p.formats.includes(s.format) &&
    (p.lessons || !s.lesson)
  );
}
