import test from "node:test";
import assert from "node:assert/strict";
import {
  initial,
  playable,
  afterRemoval,
  parseCue,
  split,
} from "../src/model.ts";
import { buildIndex, findTracks } from "../src/search.ts";
const cue =
  'TITLE "迷藏"\nPERFORMER "梁博"\nFILE "disc.wav" WAVE\nTRACK 01 AUDIO\nTITLE "四季"\nINDEX 01 00:00:00\nTRACK 02 AUDIO\nTITLE "日落大道"\nINDEX 01 01:00:25';
const source = {
  source: "disc",
  filename: "disc.wav",
  duration: 126,
  format: "WAV",
};
test("CUE boundaries, exclusion, restore", () => {
  const tracks = split(source, parseCue(cue));
  assert.equal(tracks[0].duration, 60 + 25 / 75);
  assert.equal(tracks[1].duration + tracks[0].duration, 126);
  const ids = tracks.map((t) => t.id);
  assert.equal(afterRemoval(ids, ids[0]), ids[1]);
  const p = { ...initial, removed: [ids[0]] };
  assert.deepEqual(
    split(source, parseCue(cue)).filter((t) => playable(t, p)),
    [tracks[1]],
  );
  assert.ok(playable(tracks[0], initial));
  assert.throws(() => parseCue(cue.replace("01:00:25", "00:00:00")));
  assert.throws(() => parseCue(cue.replace("disc.wav", "../disc.wav")));
});
test("traditional, pinyin and format filters", () => {
  const list = split(source, parseCue(cue)),
    idx = buildIndex(list);
  assert.deepEqual(findTracks(idx, "梁博《迷藏》"), [0, 1]);
  assert.deepEqual(findTracks(idx, "rldd"), [1]);
  assert.equal(playable(list[0], { ...initial, formats: ["MP3"] }), false);
});
