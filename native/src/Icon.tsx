export const time = (s: number) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const paths = {
  trash: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  note: "M9 17V5l12-2v12M9 9l12-2M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M21 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0",
  artist: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0",
  album:
    "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M6 11q.5-3.5 4-4.8M18 13q-.5 3.5-4 4.8",
  directory: "M2 19V5h8l2 3h10v11z",
  list: "M3 6h17M3 12h9M3 18h6M18 10v8a3 2.5 0 1 1-3-2.5h3M18 10l4 2",
  plus: "M5 12h14M12 5v14",
  remove: "M5 12h14",
  back: "m14 5-7 7 7 7",
  wave: "M2 11v3M6 6v12M10 2v20M14 8v9M18 5v14M22 10v4",
  folder: "M3 19V5h7l2 3h9v11zM9 13h6m-3-3v6",
  heart: "M12 21 3 12C-3 4 7 0 12 7 17 0 27 4 21 12Z",
  prev: "M4 5h3v14H4zm4 7 12-8v16z",
  next: "M17 5h3v14h-3zM16 12 4 4v16z",
  play: "M6 3L21 12 6 21Z",
  pause: "M5 4h5v16H5zm9 0h5v16h-5z",
  loop: "M3 11V9a4 4 0 0 1 4-4h13l-3-3m3 3-3 3M21 13v2a4 4 0 0 1-4 4H4l3 3m-3-3 3-3",
  sound: "M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14",
  silent: "M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
