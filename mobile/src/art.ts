import { sleeve } from "./sleeve";
import { books, sources } from "./import";
import { albumKey, split, parseCue, type Song } from "./model";
function cover(style: number) {
  const el = document.createElement("canvas");
  el.width = el.height = 800;
  sleeve(el);
  const c = el.getContext("2d")!;
  if (style > 0) {
    c.globalCompositeOperation = "color";
    c.fillStyle = style === 1 ? "#336b79" : "#744365";
    c.fillRect(0, 0, 800, 800);
    c.globalCompositeOperation = "source-over";
    c.fillStyle = style === 1 ? "#142e39" : "#261f34";
    c.fillRect(0, 518, 800, 282);
    for (let i = 0; i < 2800; i++) {
      const y = Math.random() * 280,
        x = 800 * Math.random();
      c.fillStyle =
        Math.abs(x - 516) < 50 + y * 0.49 ? "#ffe3af36" : "#b2d5d01f";
      c.fillRect(x, 518 + y, Math.random() * 36, 0.4 + Math.random() * 2);
    }
    c.fillStyle = "#ffdea2";
    c.beginPath();
    c.arc(516, 349, 106, 0, Math.PI * 2);
    c.fill();
    if (style === 2) {
      c.fillStyle = "#160f22";
      c.beginPath();
      c.moveTo(0, 380);
      c.lineTo(754, 800);
      c.lineTo(0, 800);
      c.fill();
      c.fillStyle = "#ffebca";
      for (let i = 0; i < 150; i++)
        c.fillRect(800 * Math.random(), 250 * Math.random(), 2, 2);
    }
  }
  return el.toDataURL("image/jpeg", 0.89);
}
export const covers = [0, 1, 2].map(cover);
const base: Song = {
  artist: "Resonance Trio",
  album: "沿海公路",
  folder: "原創試聽",
  id: "coast",
  source: "coast",
  title: "沿海公路",
  filename: "coast.wav",
  format: "WAV",
  quality: "WAV · 48 kHz · 16 bit",
  duration: 72,
  start: 0,
  order: 1,
  cue: false,
  art: "",
  lesson: false,
};
export const demo = split(
  base,
  parseCue(`PERFORMER "Resonance Trio"
TITLE "沿海公路"
FILE "coast.wav" WAVE
 TRACK 01 AUDIO
 TITLE "落日以西"
 INDEX 01 00:00:00
 TRACK 02 AUDIO
 TITLE "潮汐之間"
 INDEX 01 00:24:00
 TRACK 03 AUDIO
 TITLE "入夜的山"
 INDEX 01 00:48:00`),
).map((s, i) => ({ ...s, art: covers[i] }));
sources.set("coast", "./coast.wav");
books.set(albumKey(base), {
  pictures: covers,
  intro:
    "沿著海岸往西開，太陽慢慢落到山的另一邊。鋼琴、吉他和低音提琴，記下黃昏到入夜的三段路。\n\n這是一張為 Resonance 製作的原創試聽專輯。三段樂曲共用一個 WAV，可以分別收藏或加入歌單。",
});
