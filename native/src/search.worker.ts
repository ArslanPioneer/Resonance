import { buildIndex, findTracks, type SearchTrack } from "./search";
let index: ReturnType<typeof buildIndex> = [];
self.onmessage = ({
  data,
}: MessageEvent<
  { tracks: SearchTrack[] } | { query: string; seq: number }
>) => {
  if ("tracks" in data) {
    index = buildIndex(data.tracks);
    return;
  }
  const ids = Uint32Array.from(findTracks(index, data.query));
  self.postMessage({ seq: data.seq, ids }, { transfer: [ids.buffer] });
};
