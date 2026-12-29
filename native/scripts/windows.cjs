const { chromium } = require("playwright-core");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const exe = path.resolve(
  process.env.RESONANCE_EXE || "target/release/resonance.exe",
);
const testRemoval = process.argv[2] === "--removal";
const dir = testRemoval ? "." : process.argv[2];
const names = fs
  .readdirSync(dir)
  .filter((s) => s.endsWith(".flac"))
  .sort((a, b) => parseInt(a) - parseInt(b));
if (!testRemoval && !process.env.RESONANCE_CUE) assert(names.length >= 2);
const out = path.resolve("output/playwright");
fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(out, "test-"));
async function launch(args, fn) {
  const profile = fs.mkdtempSync(path.join(data, "web-"));
  const proc = spawn(exe, args, {
    windowsHide: true,
    env: {
      ...process.env,
      RESONANCE_DATA_DIR: data,
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        "--remote-debugging-port=0 --remote-debugging-address=127.0.0.1",
    },
  });
  let browser, p;
  try {
    let port = 0;
    for (let i = 0; i < 150 && !port; i++) {
      if (proc.exitCode !== null)
        throw Error("Startup failed " + proc.exitCode);
      try {
        port = parseInt(
          fs.readFileSync(
            path.join(profile, "EBWebView", "DevToolsActivePort"),
            "utf8",
          ),
        );
      } catch {}
      await wait(100);
    }
    assert(port, "No local WebView2 port");
    browser = await chromium.connectOverCDP("http://127.0.0.1:" + port);
    const ctx = browser.contexts()[0];
    p = ctx.pages()[0] || (await ctx.waitForEvent("page", { timeout: 4500 }));
    p.setDefaultTimeout(6500);
    p.on("pageerror", (e) => console.error(e));
    p.on("console", (msg) => {
      if (msg.type() === "error") console.error(msg.text());
    });
    await p.locator(".row.selected").waitFor();
    await fn(p);
    assert.equal(await p.locator("#notice").innerText(), "");
  } catch (e) {
    if (p) {
      console.error((await p.locator("body").innerText()).slice(0, 450));
      await p.screenshot({ path: path.join(out, "error.png") });
    }
    throw e;
  } finally {
    await browser?.close();
    proc.kill();
    await wait(350);
  }
}
async function checkFiltersAcrossRestarts() {
  // The optional fixture is copied into a new test profile before opening.
  fs.copyFileSync(
    process.env.RESONANCE_TEST_CATALOG,
    path.join(data, "library.sqlite3"),
  );
  await launch([], async (p) => {
    assert.equal(await p.locator("h1").innerText(), "迷藏");
    assert.equal(await p.locator(".row").count(), 8);
    assert.equal(await p.locator(".liked").count(), 1);
    assert.equal(await p.locator('select[aria-label="切換專輯"]').count(), 0);
    await p.click(".search-launch");
    await p.locator("#search-results [role=option]").nth(7).waitFor();
    const selected = () =>
      p
        .locator(".type-options [aria-pressed=true]")
        .evaluateAll((ns) => ns.map((n) => n.dataset.type));
    assert.deepEqual(await selected(), ["mp3", "flac", "wav", "m4a"]);
    await p.getByText("已隱藏 261 個檔案").waitFor();
    await p.screenshot({ path: path.join(out, "catalog-filter.png") });
    await p.click("[data-type=flac]");
    await p.getByText("目前篩選下沒有歌曲").waitFor();
    await p.locator(".lesson-toggle input").click();
    await p.locator(".lesson-toggle input:checked").waitFor();
    await p.getByText("本機曲庫 · 261 首").waitFor();
    await p.locator("[data-type=m4a]").click();
    await p.getByText("本機曲庫 · 245 首").waitFor();
    await p.locator("[data-type=wav]").click();
    await p.locator("[data-type=mp3]:disabled").waitFor();
    await p.keyboard.press("Escape");
    const options = await p.locator("select option").allTextContents();
    assert(options.length > 1);
    assert(
      !options.some((s) => /no title|no artist|www\.|Î´|�|·\s*$/i.test(s)),
    );
    console.log("Default 8 FLAC / lessons 261 / MP3 245 / dropdown labels OK");
  });
  await launch([], async (p) => {
    await p.click(".search-launch");
    await p.getByText("本機曲庫 · 245 首").waitFor();
    assert(await p.locator(".lesson-toggle input").isChecked());
    await p.locator(".lesson-toggle input").click();
    await p.locator(".lesson-toggle input:not(:checked)").waitFor();
    await p.getByText("目前篩選下沒有歌曲").waitFor();
    await p.getByRole("button", { name: "常用格式" }).click();
    await p.getByText("本機曲庫 · 8 首").waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".liked").waitFor();
    assert.equal(await p.locator(".row").count(), 8);
    console.log("SQLite filters, recovery from empty, original favorite OK");
  });
}
async function checkCue() {
  const folder = process.env.RESONANCE_CUE;
  const titles = [
    "梦醒时分",
    "哭不出来",
    "吻别",
    "爱如潮水",
    "想说",
    "酒乾倘卖无",
    "值得",
    "一言难尽",
    "无力去爱谁",
    "原来你什么都不想要",
  ];
  const tabs = (p) => p.locator("section .album-tabs");
  const capture = async (p, name) => {
    await p.evaluate(() =>
      Promise.all([...document.images].map((img) => img.decode())),
    );
    await p.screenshot({ path: path.join(out, name + ".png") });
  };
  await launch([folder], async (p) => {
    assert.deepEqual(await p.locator(".song .cut").allTextContents(), titles);
    await p.locator('.real-cover img[alt="IMG_9648.jpg"]').waitFor();
    await capture(p, "roar");
    await tabs(p).getByText("專輯簡介").click();
    await p
      .locator(".album-story dd")
      .filter({ hasText: "上华唱片" })
      .waitFor();
    await capture(p, "story");
    await tabs(p).getByText("圖集").click();
    await p.locator(".photo-grid img").nth(11).waitFor({ timeout: 15000 });
    await capture(p, "booklet");
    await p.locator(".photo-grid button").first().click();
    await p.keyboard.press("ArrowRight");
    await p.locator('.viewer-pic img[alt="IMG_9649.jpg"]').waitFor();
    await p.getByText("設為專輯封面").click();
    await p.locator('.real-cover img[alt="IMG_9649.jpg"]').waitFor();
    await tabs(p).getByText("曲目").click();
    await p.click("#mute");
    await p.locator('#mute[title="取消靜音"]').waitFor();
    await p.locator(".song").nth(6).click();
    await p.locator("#play[data-playing=true]").waitFor();
    await p.locator("#title").filter({ hasText: "值得" }).waitFor();
    await p.waitForFunction(() => +document.querySelector("#seek").value > 0.2);
    assert(+(await p.locator("#seek").inputValue()) < 4);
    await p.click("#play");
    await p.locator("#play[data-playing=false]").waitFor();
    const bounds = await p.locator("#seek").boundingBox();
    await p.mouse.click(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
    await wait(500);
    assert(Math.abs(+(await p.locator("#seek").inputValue()) - 146.63) < 3);
    await p.click("#play");
    await p.locator("#play[data-playing=true]").waitFor();
    await p.locator("#seek").press("End");
    await p.locator("#title").filter({ hasText: "一言难尽" }).waitFor();
    await p.click("#prev");
    await p.locator("#title").filter({ hasText: "值得" }).waitFor();
    await p.click("#play");
    await p.locator("#play[data-playing=false]").waitFor();
    await p.click(".search-launch");
    await p.fill(".search-field input", "迪克牛仔 吻別");
    await p.locator(".hit-copy strong").filter({ hasText: "吻别" }).waitFor();
    await p.locator(".save-hit").click();
    await p.fill(".playlist-dialog input", "咆哮精選");
    await p.click(".playlist-dialog .primary");
    await p.locator(".playlist-dialog").waitFor({ state: "hidden" });
    await p.keyboard.press("Escape");
    console.log(
      "CUE 10 titles, Chinese intro, all 12 photos, cover change, seeking, prev/auto-next and search OK",
    );
  });
  await launch([path.join(folder, "迪克牛仔 - 咆哮.cue"), dir], async (p) => {
    await p.locator('.real-cover img[alt="IMG_9649.jpg"]').waitFor();
    await p.click(".real-cover");
    await p.getByText("恢復自動封面").click();
    await p.locator('.real-cover img[alt="IMG_9648.jpg"]').waitFor();
    await p.click("#my-music");
    await p.locator('aside [title="咆哮精選"]').click();
    assert.deepEqual(await p.locator(".music-track strong").allTextContents(), [
      "吻别",
    ]);
    await p.locator("aside nav").first().getByText("專輯").click();
    await p.locator('.wall-item img[alt="IMG_9648.jpg"]').waitFor();
    assert.equal(await p.locator(".wall-item").count(), 2);
    await capture(p, "wall");
    await p.locator(".wall-item").filter({ hasText: "咆哮" }).click();
    await p.locator(".music-panel .album-tabs").getByText("專輯簡介").click();
    await p.locator(".music-panel .album-story").waitFor();
    await p.locator(".music-panel .album-tabs").getByText("曲目").click();
    assert.deepEqual(
      await p.locator(".music-track strong").allTextContents(),
      titles,
    );
    console.log(
      "Restart, CUE reimport, restored cover, wall, playlist and library details OK",
    );
  });
}
async function checkRemoval() {
  const folder = path.join(data, "fixture");
  fs.mkdirSync(folder);
  function silentWav(seconds) {
    const bytes = seconds * 44100 * 2;
    const b = Buffer.alloc(44 + bytes);
    b.write("RIFF");
    b.writeUInt32LE(36 + bytes, 4);
    b.write("WAVEfmt ", 8);
    b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20);
    b.writeUInt16LE(1, 22);
    b.writeUInt32LE(44100, 24);
    b.writeUInt32LE(88200, 28);
    b.writeUInt16LE(2, 32);
    b.writeUInt16LE(16, 34);
    b.write("data", 36);
    b.writeUInt32LE(bytes, 40);
    return b;
  }
  const files = {
    "standalone.wav": silentWav(30),
    "disc.wav": silentWav(90),
    "disc.cue": Buffer.from(
      'PERFORMER "測試歌手"\nTITLE "晚風"\nFILE "disc.wav" WAVE\n TRACK 01 AUDIO\n TITLE "海岸"\n INDEX 01 00:00:00\n TRACK 02 AUDIO\n TITLE "星光"\n INDEX 01 00:30:00\n TRACK 03 AUDIO\n TITLE "微風"\n INDEX 01 01:00:00\n',
    ),
  };
  for (const [name, bytes] of Object.entries(files))
    fs.writeFileSync(path.join(folder, name), bytes);
  const row = (p, title) => p.locator(".music-row").filter({ hasText: title });
  async function remove(p, title) {
    await row(p, title).locator('[title="從曲庫移除"]').click();
    await p.click(".remove-dialog .primary");
    await row(p, title).waitFor({ state: "detached" });
  }
  await launch([folder], async (p) => {
    await p.click("#mute");
    await p.locator('#mute[title="取消靜音"]').waitFor();
    await p.click("#my-music");
    assert.equal(await p.locator(".music-row").count(), 4);
    const song = row(p, "海岸");
    await song.locator('[title="收藏"]').click();
    await song.locator('[title="加入歌單"]').click();
    await p.fill(".playlist-dialog input", "旅程");
    await p.click(".playlist-dialog .primary");
    await p.locator('aside [title="旅程"]').waitFor();
    await song.locator(".music-track").click();
    await p.locator("#title").filter({ hasText: "海岸" }).waitFor();
    await song.locator('[title="從曲庫移除"]').click();
    assert.match(await p.innerText(".remove-dialog"), /CUE/);
    await p.keyboard.press("Escape");
    await p.locator(".remove-dialog").waitFor({ state: "detached" });
    assert.equal(await p.locator(".music-row").count(), 4);
    await remove(p, "海岸");
    await p.locator("#title").filter({ hasText: "星光" }).waitFor();
    await remove(p, "standalone");
    assert.equal(await p.innerText("#title"), "星光");
    assert.match(await p.innerText('aside [title="旅程"]'), /0/);
    console.log("Cancel, CUE skip, single removal and playlist filtering OK");
  });
  await launch([folder], async (p) => {
    await p.click("#my-music");
    assert.deepEqual(await p.locator(".music-track strong").allTextContents(), [
      "星光",
      "微風",
    ]);
    const nav = p.locator("aside nav").first();
    await nav.getByText("已移除").click();
    assert.equal(await p.locator(".removed-row").count(), 2);
    await p
      .locator(".removed-row")
      .filter({ hasText: "海岸" })
      .locator("button")
      .click();
    await p.locator('aside [title="旅程"]').click();
    await row(p, "海岸").locator(".liked").waitFor();
    await nav.getByText("單曲").click();
    for (const t of ["海岸", "星光", "微風"]) await remove(p, t);
    await p.locator(".music-empty").waitFor();
    await nav.getByText("已移除").click();
    assert.equal(await p.locator(".removed-row").count(), 4);
    await p
      .locator(".removed-row")
      .filter({ hasText: "standalone" })
      .locator("button")
      .click();
    await nav.getByText("單曲").click();
    await row(p, "standalone").waitFor();
    assert.equal(await p.locator(".music-row").count(), 1);
    console.log(
      "Restart, rescan, restore likes and playlist, empty and restore OK",
    );
  });
  for (const [name, bytes] of Object.entries(files))
    assert(fs.readFileSync(path.join(folder, name)).equals(bytes));
}
async function run() {
  if (testRemoval) return checkRemoval();
  if (process.env.RESONANCE_CUE) return checkCue();
  if (process.env.RESONANCE_TEST_CATALOG) return checkFiltersAcrossRestarts();
  await launch([dir], async (p) => {
    const titles = await p.locator(".song .cut").allTextContents();
    assert.equal(titles.length, names.length);
    assert(titles.every((t, i) => names[i].includes(t)));
    console.log(await p.locator("#info").innerText(), titles);
    await p.screenshot({ path: path.join(out, "native.png") });
    await p.locator(".heart").first().click();
    await p.locator(".liked").waitFor();
    await p.click("#mute");
    await p.locator('#mute[title="取消靜音"]').waitFor();
    const find = p.getByRole("combobox", { name: "搜尋本機音樂" });
    const matches = p.locator("#search-results [role=option]");
    await p.keyboard.press("Control+k");
    await find.waitFor();
    assert(await find.evaluate((el) => document.activeElement === el));
    await find.fill("no-such-track-9876");
    await p.getByText("找不到符合的歌曲").waitFor();
    await find.fill(names[0]);
    await matches.first().waitFor();
    assert.equal(
      await matches.first().locator("strong").innerText(),
      titles[0],
    );
    if (titles.includes("颠倒梦想") && titles.includes("日落大道")) {
      await find.fill("顛倒夢想");
      await matches.filter({ hasText: "颠倒梦想" }).waitFor();
      await find.fill("梁博《迷藏》");
      await matches.nth(7).waitFor();
      assert.deepEqual(
        await matches.locator("strong").allTextContents(),
        titles,
      );
      await p.screenshot({ path: path.join(out, "search.png") });
      await find.press("ArrowDown");
      await find.press("Enter");
      await p.waitForFunction(
        (t) => document.querySelector("#title").textContent === t,
        titles[1],
      );
      await p.locator("#play[data-playing=true]").waitFor();
      await p.keyboard.press("Control+k");
      await find.fill("LiangBo");
      await find.fill("梁博 rldd");
      await matches.filter({ hasText: "日落大道" }).waitFor();
      assert.equal(await matches.count(), 1);
      await find.press("Escape");
      await find.waitFor({ state: "hidden" });
      assert.equal(await p.locator("#title").innerText(), titles[1]);
      assert.equal(
        await p.locator("#play").getAttribute("data-playing"),
        "true",
      );
      await p.keyboard.press("Control+k");
      await find.fill(titles[0]);
      await matches.first().waitFor();
    }
    await matches.first().click();
    await p.waitForFunction(
      (t) => document.querySelector("#title").textContent === t,
      titles[0],
    );
    await p.locator("#play[data-playing=true]").waitFor();
    await p.click("#play");
    await p.locator("#play[data-playing=false]").waitFor();
    console.log("Quick search, keyboard and play OK");
    await p.click("#play");
    await p.locator("#play[data-playing=true]").waitFor();
    await p.waitForFunction(
      () => +document.querySelector("#seek").value > 0.15,
    );
    await p.click("#play");
    await p.locator("#play[data-playing=false]").waitFor();
    const b = await p.locator("#seek").boundingBox();
    await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await p.waitForFunction(() => +document.querySelector("#seek").value > 60);
    await wait(400);
    assert(+(await p.locator("#seek").inputValue()) > 60);
    console.log("Paused seek OK");
    await p.click("#play");
    await p.locator("#play[data-playing=true]").waitFor();
    await p.reload();
    await p.locator("#play[data-playing=true]").waitFor();
    assert(+(await p.locator("#seek").inputValue()) > 60);
    console.log("Playback survives WebView reload");
    await p.locator("#seek").press("End");
    await p.waitForFunction(
      (t) => document.querySelector("#title").textContent === t,
      titles[1],
    );
    console.log("Auto advance OK");
    for (let i = 1; i < names.length; i++) {
      if (i > 1) await p.click("#next");
      await p.waitForFunction(
        (t) =>
          document.querySelector("#title").textContent === t &&
          +document.querySelector("#seek").value > 0.1,
        titles[i],
      );
    }
    await p.locator("#seek").press("End");
    await p.locator("#play[data-playing=false]").waitFor();
    console.log("All tracks and stop at end OK");
  });
  await launch([], async (p) => {
    assert.equal(await p.locator(".row").count(), names.length);
    assert.equal(await p.locator(".liked").count(), 1);
    assert(names.at(-1).includes(await p.locator("#title").innerText()));
    console.log("Restored album, favorite, last track OK");
    await p.click("#my-music");
    const tracks = p.locator(".music-track strong");
    const titles = await tracks.allTextContents();
    assert.equal(titles.length, names.length);
    await p.screenshot({ path: path.join(out, "my-music.png") });
    const nav = p.locator("aside nav").first();
    for (const category of ["歌手", "專輯", "資料夾"]) {
      await nav.getByText(category).click();
      const group = p.locator(".group-item");
      assert.equal(await group.count(), 1);
      if (category === "資料夾")
        assert.equal(
          await group.locator("strong").innerText(),
          path.basename(dir),
        );
      await group.click();
      assert.deepEqual(await tracks.allTextContents(), titles);
      await p.locator(".return-group").click();
      await group.waitFor();
    }
    await nav.getByText("我喜歡").click();
    assert.deepEqual(await tracks.allTextContents(), [titles[0]]);
    await p.keyboard.press("Control+k");
    const field = p.locator(".search-field input");
    await field.fill(titles.at(-1));
    await p.locator(".save-hit").first().click();
    await p.fill(".playlist-dialog input", "夜晚");
    await p.click(".playlist-dialog .primary");
    await p.getByText("已建立「夜晚」", { exact: false }).first().waitFor();
    await p.locator(".save-hit").first().click();
    await p.locator(".destinations button").click();
    await p.locator(".search-note").filter({ hasText: "歌曲已在" }).waitFor();
    await field.fill(titles[1]);
    await p.locator(".hit-copy").filter({ hasText: titles[1] }).waitFor();
    await p.locator(".save-hit").first().click();
    await p.locator(".destinations button").click();
    await p
      .locator(".search-note")
      .filter({ hasText: "已加入 1 首" })
      .waitFor();
    await field.fill("");
    await p
      .locator(".save-hit")
      .nth(titles.length - 1)
      .waitFor();
    await p.click(".save-results");
    await p.screenshot({ path: path.join(out, "save-playlist.png") });
    await p.fill(".playlist-dialog input", "整張專輯");
    await p.click(".playlist-dialog .primary");
    await p.locator(".playlist-dialog").waitFor({ state: "hidden" });
    await p.keyboard.press("Escape");
    await p.locator('aside [title="整張專輯"]').click();
    assert.deepEqual(await tracks.allTextContents(), titles);
    await p.locator('aside [title="夜晚"]').click();
    assert.deepEqual(await tracks.allTextContents(), [
      titles.at(-1),
      titles[1],
    ]);
    await p.click(".search-launch");
    await p.click("[data-type=flac]");
    await p.getByText("目前篩選下沒有歌曲").waitFor();
    await p.keyboard.press("Escape");
    await p.getByText("有 2 首被篩選隱藏", { exact: false }).waitFor();
    await p.click(".search-launch");
    await p.click("[data-type=flac]");
    await p
      .locator(".save-hit")
      .nth(titles.length - 1)
      .waitFor();
    await p.keyboard.press("Escape");
    assert.deepEqual(await tracks.allTextContents(), [
      titles.at(-1),
      titles[1],
    ]);
    console.log(
      "Categories, favorites, add one/all, deduplication, filter recovery OK",
    );
  });
  await launch([dir], async (p) => {
    const titles = await p.locator(".song .cut").allTextContents();
    await p.click("#mute");
    await p.locator('#mute[title="取消靜音"]').waitFor();
    await p.click("#my-music");
    await p.locator('aside [title="夜晚"]').click();
    assert.deepEqual(await p.locator(".music-track strong").allTextContents(), [
      titles.at(-1),
      titles[1],
    ]);
    await p.click(".play-all");
    await p.locator("#play[data-playing=true]").waitFor();
    await p
      .locator("#title")
      .filter({ hasText: titles.at(-1) })
      .waitFor();
    await p.click("#position");
    await p.locator("#seek").press("End");
    await p.locator("#title").filter({ hasText: titles[1] }).waitFor();
    await p.click("#prev");
    await p
      .locator("#title")
      .filter({ hasText: titles.at(-1) })
      .waitFor();
    await p.click("#my-music");
    await p.click("#next");
    await p.locator("#title").filter({ hasText: titles[1] }).waitFor();
    await p.screenshot({ path: path.join(out, "playlist.png") });
    await p.locator("#seek").press("End");
    await p.locator("#play[data-playing=false]").waitFor();
    await p.getByText("重新命名").click();
    await p.fill(".playlist-dialog input", "旅途");
    await p.click(".playlist-dialog .primary");
    await p.locator('aside [title="旅途"]').waitFor();
    await p.locator('[title="從歌單移除"]').first().click();
    await p.click(".playlist-dialog .primary");
    await p.locator(".playlist-dialog").waitFor({ state: "hidden" });
    assert.equal(await p.locator(".music-track").count(), 1);
    await p.getByText("刪除歌單").click();
    await p.click(".playlist-dialog .primary");
    await p.locator('aside [title="旅途"]').waitFor({ state: "detached" });
    await p
      .locator(".music-track")
      .nth(titles.length - 1)
      .waitFor();
    console.log(
      "Playlist persisted through rescan and restart, queue order, prev, next, stop at end and playlist management OK",
    );
  });
  // Synthetic metadata only. These tracks are never played.
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(path.join(data, "library.sqlite3"));
  const insert = db.prepare(
    "INSERT INTO songs(path,folder,album,artist,title,disc,sequence,seconds,format) VALUES(?,?,?,?,?,1,?,60,'FLAC')",
  );
  for (let i = 1; i <= 90; i++) {
    const folder = i <= 45 ? "First/Live" : "Second/Live";
    insert.run(
      folder + "/" + i + ".flac",
      folder,
      "Concert",
      "Artist " + (i % 3),
      "PlaylistFixture " + i,
      i,
    );
  }
  db.close();
  await launch([], async (p) => {
    await p.setViewportSize({ width: 720, height: 560 });
    await p.click("#my-music");
    const nav = p.locator("aside nav").first();
    await nav.getByText("資料夾").click();
    assert.equal(
      await p.locator(".group-item strong").filter({ hasText: "Live" }).count(),
      2,
    );
    await nav.getByText("歌手").click();
    assert.equal(await p.locator(".group-item").count(), 4);
    await nav.getByText("專輯").click();
    assert.equal(await p.locator(".group-item").count(), 3);
    await p.click(".search-launch");
    await p.fill(".search-field input", "PlaylistFixture");
    await p.getByText("90 首符合").waitFor();
    await p.click('[aria-label="下一頁"]');
    await p.getByText("41–80").waitFor();
    await p.click(".save-results");
    await p.fill(".playlist-dialog input", "跨頁");
    await p.click(".playlist-dialog .primary");
    await p.locator(".playlist-dialog").waitFor({ state: "hidden" });
    await p.keyboard.press("Escape");
    await p.locator('aside [title="跨頁"]').click();
    await p.locator(".more-music").click();
    assert.equal(await p.locator(".music-track").count(), 90);
    assert(
      await p.evaluate(() =>
        [
          document.body,
          ...document.querySelectorAll("header,.music-panel,aside,footer"),
        ].every((el) => el.scrollWidth <= el.clientWidth),
      ),
    );
    console.log(
      "90 matches saved from second page, distinct folders, multiple artists, albums and compact view OK",
    );
  });
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
