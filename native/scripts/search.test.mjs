import assert from "node:assert/strict";
import test from "node:test";
import { buildIndex, findTracks } from "../src/search.ts";

const rows = [
  { title: "日落大道現場版", artist: "甲", album: "Live", filename: "01.mp3" },
  {
    title: "颠倒梦想",
    artist: "梁博",
    album: "迷藏",
    filename: "2梁博-颠倒梦想.flac",
  },
  {
    title: "日落大道",
    artist: "梁博",
    album: "迷藏",
    filename: "8梁博-日落大道.flac",
  },
  {
    title: "Late Night",
    artist: "Ólafur",
    album: "Other",
    filename: "Bonus_03.WAV",
  },
];
const search = (q) => findTracks(index, q);
const index = buildIndex(rows);
test("artist with album or title in brackets, with and without spaces", () => {
  for (const query of [
    "梁博《迷藏》",
    "梁博 《迷藏》",
    "梁博〈迷藏〉",
    "梁博 【迷藏】",
    "梁博迷藏",
  ]) {
    assert.deepEqual(search(query), [1, 2], query);
  }
  assert.deepEqual(search("梁博《顛倒夢想》"), [1]);
  assert.deepEqual(search("梁博《迷藏》日落"), [2]);
  assert.deepEqual(search("《迷藏》"), [1, 2]);
  assert.deepEqual(search("《》"), []);
  assert.deepEqual(search("甲《迷藏》"), []);
});
test("Chinese variants, album and artist, cross-field terms", () => {
  assert.deepEqual(search("顛倒夢想"), [1]);
  assert.deepEqual(search("梁博 迷藏"), [1, 2]);
  assert.deepEqual(search("迷藏 日落"), [2]);
  assert.deepEqual(search("  "), []);
  assert.deepEqual(search("無此曲目"), []);
});
test("exact title wins across albums, then original order", () => {
  assert.deepEqual(search("日落大道"), [2, 0]);
  assert.deepEqual(search("梁博"), [1, 2]);
});
test("pinyin, initials and original filename", () => {
  assert.deepEqual(search("LiangBo rldd"), [2]);
  assert.deepEqual(search("LB 日落"), [2]);
  assert.deepEqual(search("RI LUO DA DAO"), [2, 0]);
  assert.deepEqual(search("Bonus_03.wav"), [3]);
  assert.deepEqual(search("ＬＡＴＥ night"), [3]);
  assert.deepEqual(search("８梁博"), [2]);
});
