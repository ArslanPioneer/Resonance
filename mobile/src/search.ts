import { sify } from "chinese-conv";
import pinyin from "tiny-pinyin";

export type SearchTrack = {
  title: string;
  artist: string;
  album: string;
  filename: string;
};
const fold = (value: string) => sify(value.normalize("NFKC").toLowerCase());
const titleMarks = /[《》〈〉「」『』【】“”"\[\]()]+/gu;
const compact = (s: string) =>
  s.replace(titleMarks, "").replace(/[\s._\-·/]+/gu, "");

function aliases(value: string) {
  const text = compact(fold(value));
  let full = "",
    initials = "";
  if (/\p{Script=Han}/u.test(text) && pinyin.isSupported()) {
    for (const token of pinyin.parse(text)) {
      full += token.target;
      initials += token.type === 2 ? token.target[0] : token.source;
    }
  }
  return { text, full: full.toLowerCase(), initials: initials.toLowerCase() };
}

// Run once per library snapshot. Reuse names shared by all tracks of an album.
export function buildIndex(tracks: SearchTrack[]) {
  const cache = new Map<string, ReturnType<typeof aliases>>();
  function shared(value: string) {
    let keys = cache.get(value);
    if (!keys) {
      keys = aliases(value);
      cache.set(value, keys);
    }
    return keys;
  }
  return tracks.map((t) => {
    const title = aliases(t.title);
    const artist = shared(t.artist);
    const album = shared(t.album);
    const fields = [title, artist, album];
    const literal = fields
      .map((f) => f.text)
      .concat(
        compact(fold(t.filename)),
        artist.text + album.text,
        artist.text + title.text,
      )
      .join("\0");
    const roman = fields.map((f) => f.full + "\0" + f.initials).join("\0");
    return { title, literal, roman };
  });
}

export function findTracks(
  index: ReturnType<typeof buildIndex>,
  query: string,
) {
  // A title mark separates an artist from an album or track, even without a space.
  const parts = fold(query)
    .replace(titleMarks, " ")
    .trim()
    .split(/\s+/u)
    .map(compact)
    .filter(Boolean);
  if (!parts.length) return [];
  const key = parts.join("");
  const groups: number[][] = [[], [], [], [], []];
  // Buckets preserve album order for ties. Never sort the whole library per keypress.
  rows: for (let i = 0; i < index.length; i++) {
    const { title, literal, roman } = index[i];
    let bySound = false;
    for (const part of parts) {
      if (literal.includes(part)) continue;
      if (!roman.includes(part)) continue rows;
      bySound = true;
    }
    const rank =
      title.text === key
        ? 0
        : title.full === key ||
            title.initials === key ||
            title.text.startsWith(key)
          ? 1
          : title.text.includes(key)
            ? 2
            : bySound
              ? 4
              : 3;
    groups[rank].push(i);
  }
  return groups[0].concat(...groups.slice(1));
}
