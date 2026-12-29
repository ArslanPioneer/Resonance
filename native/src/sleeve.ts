export function sleeve(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d")!;
  let seed = 157;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sky = c.createLinearGradient(0, 0, 0, 680);
  ["#803c36", "#c46045", "#f19b60", "#fac383"].forEach((v, i) =>
    sky.addColorStop(i / 3, v),
  );
  c.fillStyle = sky;
  c.fillRect(0, 0, 800, 800);
  c.fillStyle = "#ffe1a0";
  c.beginPath();
  c.arc(516, 349, 165, 0, 7);
  c.fill();
  for (let i = 0; i < 60; i++) {
    c.fillStyle = "#ffdc9e17";
    c.fillRect(rand() * 800, rand() * 510, 40 + rand() * 320, rand() * 4);
  }
  ["#bd6446", "#994934", "#733634", "#452a2c", "#30252a", "#1c2022"].forEach(
    (color, i) => {
      c.beginPath();
      c.moveTo(0, 800);
      let noise = 0;
      for (let x = 0; x <= 800; x++) {
        noise = 0.965 * noise + (rand() - 0.5) * 5;
        c.lineTo(
          x,
          415 +
            i * 60 +
            Math.sin(x / 150 + i * 2) * 76 +
            Math.sin(x / 49 + i) * 13 +
            noise +
            rand() * 4,
        );
      }
      c.lineTo(800, 800);
      c.fillStyle = color;
      c.fill();
    },
  );
  const img = c.getImageData(0, 0, 800, 800);
  for (let i = 0; i < img.data.length; i += 4) {
    let n = (rand() - 0.5) * 24;
    for (let k = 0; k < 3; k++) img.data[i + k] += n;
  }
  c.putImageData(img, 0, 0);
}
