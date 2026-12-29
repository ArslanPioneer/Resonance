import { openDB } from "idb";
import {
  albumKey,
  clean,
  decode,
  parseCue,
  split,
  type Book,
  type Song,
} from "./model";
type RecordFile = { songs: Song[]; blob: Blob; book: Book; photos: Blob[] };
type Bytes = { bytes: ArrayBuffer; type: string };
type ByteRecord = { songs: Song[]; blob: Bytes; book: Book; photos: Bytes[] };
async function pack(b: Blob): Promise<Bytes> {
  return { bytes: await b.arrayBuffer(), type: b.type };
}
function unpack(b: Blob | Bytes) {
  return b instanceof Blob ? b : new Blob([b.bytes], { type: b.type });
}
async function persist(key: string, row: RecordFile) {
  const database = await db;
  try {
    await database.put("files", row, key);
  } catch (error) {
    // Private WebKit contexts can support IDB but reject structured-cloned Blobs.
    if (
      !(error instanceof DOMException) ||
      !["UnknownError", "DataCloneError", "DataError"].includes(error.name)
    )
      throw error;
    const serialized: ByteRecord = {
      ...row,
      blob: await pack(row.blob),
      photos: await Promise.all(row.photos.map(pack)),
    };
    await database.put("files", serialized, key);
  }
}
export const db = openDB("ResonancePhone", 1, {
  upgrade(db) {
    db.createObjectStore("files");
  },
});
export const sources = new Map<string, string>();
export const books = new Map<string, Book>();
const objectUrls = new Map<string, string[]>();
export function attach(key: string, row: RecordFile) {
  const urls = [row.blob, ...row.photos].map((b) => URL.createObjectURL(b));
  for (const url of objectUrls.get(key) || []) URL.revokeObjectURL(url);
  objectUrls.set(key, urls);
  sources.set(key, urls[0]);
  const bookId = albumKey(row.songs[0]);
  const old = books.get(bookId);
  if (!old || urls.length > 1 || row.book.intro)
    books.set(bookId, { ...row.book, pictures: urls.slice(1) });
  return row.songs;
}
export async function restore() {
  const database = await db;
  const songs: Song[] = [];
  for (const key of await database.getAllKeys("files")) {
    const row: RecordFile | ByteRecord = await database.get("files", key);
    songs.push(
      ...attach(String(key), {
        ...row,
        blob: unpack(row.blob),
        photos: row.photos.map(unpack),
      }),
    );
  }
  return songs;
}
type Entry = { file: File; folder: string };
const exts: Record<string, string> = {
  flac: "audio/flac",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  alac: "audio/mp4",
  aac: "audio/aac",
  aiff: "audio/aiff",
  aif: "audio/aiff",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
const ext = (s: string) => s.split(".").at(-1)!.toLowerCase();
async function expand(files: File[]) {
  const entries: Entry[] = [];
  for (const file of files) {
    if (ext(file.name) === "zip") {
      const { unzip } = await import("fflate");
      if (file.size > 180 * 1024 * 1024)
        throw Error("壓縮檔太大，請直接多選音檔與 CUE");
      const data = new Uint8Array(await file.arrayBuffer());
      let total = 0;
      const out = await new Promise<Record<string, Uint8Array>>((res, rej) =>
        unzip(
          data,
          {
            filter(f) {
              if (
                /(^|\/)[._]/.test(f.name) ||
                (!Object.hasOwn(exts, ext(f.name)) &&
                  !/\.(cue|txt)$/i.test(f.name))
              )
                return false;
              total += f.originalSize;
              return total <= 250 * 1024 * 1024;
            },
          },
          (err, files) => (err ? rej(err) : res(files)),
        ),
      );
      if (total > 250 * 1024 * 1024)
        throw Error("解壓後超過 250 MB，請直接選擇檔案");
      for (const [path, bytes] of Object.entries(out)) {
        const parts = path.split("/"),
          name = parts.pop()!;
        entries.push({
          file: new File([bytes as Uint8Array<ArrayBuffer>], name, {
            type: exts[ext(name)] || "",
          }),
          folder: parts.join("/") || file.name.slice(0, -4),
        });
      }
    } else
      entries.push({
        file,
        folder:
          file.webkitRelativePath?.split("/").slice(0, -1).join("/") ||
          "我的匯入",
      });
  }
  return entries;
}
async function resized(blob: Blob, size: number) {
  const url = URL.createObjectURL(blob);
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const ratio = Math.min(1, size / Math.max(im.width, im.height));
    const c = document.createElement("canvas");
    c.width = im.width * ratio;
    c.height = im.height * ratio;
    c.getContext("2d")!.drawImage(im, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res) =>
      c.toBlob((b) => res(b || blob), "image/jpeg", 0.87),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function ingest(
  input: File[],
  progress: (text: string) => void,
  added: (songs: Song[]) => void,
) {
  const { parseBlob } = await import("music-metadata");
  const entries = await expand(input);
  const dirs = new Map<string, File[]>();
  for (const { file, folder } of entries) {
    const a = dirs.get(folder) || [];
    a.push(file);
    dirs.set(folder, a);
  }
  let count = 0,
    failed = 0,
    unused = 0;
  for (const [folder, files] of dirs) {
    const pics = files
      .filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f.name))
      .sort(
        (a, b) =>
          Number(/^(cover|front|folder)/i.test(b.name)) -
            Number(/^(cover|front|folder)/i.test(a.name)) ||
          a.name.localeCompare(b.name),
      );
    const photos: Blob[] = [];
    for (const f of pics.slice(0, 32)) {
      try {
        photos.push(await resized(f, 1400));
      } catch {
        failed++;
      }
    }
    const txt = files.find(
      (f) => /\.txt$/i.test(f.name) && !/eac|log|日志|日誌/i.test(f.name),
    );
    const intro = txt ? decode(await txt.slice(0, 100000).arrayBuffer()) : "";
    const cues = new Map<string, ReturnType<typeof parseCue>>();
    for (const f of files.filter((f) => /\.cue$/i.test(f.name))) {
      try {
        const sheet = parseCue(decode(await f.slice(0, 1048576).arrayBuffer()));
        cues.set(sheet.file.toLowerCase(), sheet);
      } catch {
        failed++;
      }
    }
    for (const f of files) {
      let suffix = ext(f.name);
      if (!Object.hasOwn(exts, suffix) || !exts[suffix].startsWith("audio/"))
        continue;
      progress("正在讀取 " + f.name);
      try {
        const blob = f.slice(0, f.size, exts[suffix]);
        const { common: c, format: q } = await parseBlob(blob, {
          duration: true,
        });
        if (!q.duration || !Number.isFinite(q.duration))
          throw Error("無法判斷長度");
        const base = f.name
          .replace(/\.[^.]+$/, "")
          .replace(/^\d+[.、 _-]+/, "");
        const names = base.split(/\s+-\s+/);
        const artist =
          clean(c.artist) ||
          clean(c.albumartist) ||
          (names.length > 1 ? names[0] : "未知歌手");
        const album = clean(c.album) || folder.split("/").at(-1)!;
        const title = clean(c.title) || names.at(-1) || base;
        const source = JSON.stringify([folder, f.name, f.size]);
        const format = q.codec?.toLowerCase().includes("alac")
          ? "ALAC"
          : suffix === "aif"
            ? "AIFF"
            : suffix.toUpperCase();
        const quality = [
          format,
          q.sampleRate && q.sampleRate / 1000 + " kHz",
          q.bitsPerSample && q.bitsPerSample + " bit",
        ]
          .filter(Boolean)
          .join(" · ");
        const song: Song = {
          source,
          id: source,
          filename: f.name,
          folder,
          format,
          quality,
          title,
          artist,
          album,
          start: 0,
          duration: q.duration,
          order: c.track.no || parseInt(f.name) || 0,
          cue: false,
          art: "",
          lesson: /ielts|toe[f]?l|雅思|聽力|听力|\btest\s*\d+/i.test(
            [folder, artist, title, f.name, c.album].join(" "),
          ),
        };
        let songs = [song];
        const cue = cues.get(f.name.toLowerCase());
        if (cue) {
          try {
            songs = split(song, cue);
          } catch {
            failed++;
          }
          cues.delete(f.name.toLowerCase());
        }
        const gallery = [...photos];
        const cover = c.picture?.[0];
        if (cover && !gallery.length) {
          try {
            gallery.push(
              await resized(
                new Blob([new Uint8Array(cover.data)], { type: cover.format }),
                1200,
              ),
            );
          } catch {}
        }
        const row: RecordFile = {
          songs,
          blob,
          book: { intro, pictures: [] },
          photos: gallery,
        };
        await persist(source, row);
        added(attach(source, row));
        count += songs.length;
      } catch (e) {
        console.warn("Audio import", e);
        if (e instanceof DOMException && e.name === "QuotaExceededError")
          throw Error("可用儲存空間不足");
        failed++;
      }
    }
    unused += cues.size;
  }
  return { count, failed, unused };
}
