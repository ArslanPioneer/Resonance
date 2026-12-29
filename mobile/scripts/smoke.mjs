import { webkit, chromium, devices } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
const url =
  process.env.URL ||
  JSON.parse(readFileSync(".preview/server.json", "utf8")).url;
const chrome = process.env.CHROME;
const browser = chrome
  ? await chromium.launch({
      executablePath: chrome,
      args: ["--mute-audio", "--no-proxy-server"],
    })
  : await webkit.launch();
const page = await browser.newPage({
  ...devices["iPhone 13"],
  deviceScaleFactor: 1,
});
page.setDefaultTimeout(25000);
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.log(e.message.slice(0, 200));
});
page.on("console", (msg) => {
  if (["error", "warning"].includes(msg.type()))
    console.log(msg.text().slice(0, 170));
});
const click = (name) =>
  page.getByRole("button", { name, exact: true }).first().click();
const text = (s) => page.getByText(s, { exact: true }).first();
const wait = (s) => text(s).waitFor();
try {
  await page.goto(url, { timeout: 60000 });
  await wait("入夜的山");
  await page.screenshot({ path: ".preview/phone.png" });
  console.log("Library loaded");
  if (chrome) {
    await click("播放");
    await page.locator(".mini [aria-label=暫停]").waitFor();
    await click("下一首");
    await page
      .locator(".mini .info strong")
      .filter({ hasText: "潮汐之間" })
      .waitFor();
    await click("正在播放");
    await page.waitForFunction(
      () => Number(document.querySelector(".player input").value) > 0.1,
    );
    await page.screenshot({ path: ".preview/player.png" });
    await page.locator("dialog [aria-label=暫停]").click();
    await click("關閉");
    console.log("Playback, CUE advance and pause OK");
  }
  await click("搜尋");
  await page.locator(".search input").fill("沿海公路");
  assert.equal(await page.locator(".row").count(), 3);
  await click("全部加入歌單");
  await page.locator("form input").fill("公路");
  await click("建立並加入");
  await click("我的音樂");
  await click("更多操作 潮汐之間");
  await click("從曲庫移除");
  await click("取消");
  await click("更多操作 潮汐之間");
  await click("從曲庫移除");
  await click("確認移除");
  await page.reload();
  await wait("入夜的山");
  assert.equal(await page.locator(".row").count(), 2);
  await click("歌單");
  await text("公路").click();
  assert.equal(await page.locator(".row").count(), 2);
  await click("歌單");
  await page.locator("nav.bottom").getByText("歌單").click();
  await text("已移除").click();
  await click("復原");
  await wait("沒有已移除的歌曲");
  await page.locator("nav.bottom").getByText("歌單").click();
  await text("公路").click();
  assert.equal(await page.locator(".row").count(), 3);
  console.log("Search, playlists, cancel, remove and restore OK");
  const zip = zipSync(
    {
      "test-folder/test.wav": new Uint8Array(readFileSync("public/coast.wav")),
      "test-folder/test.cue": strToU8(
        'TITLE "測試專輯"\nFILE "test.wav" WAVE\n TRACK 01 AUDIO\n TITLE "海浪"\n INDEX 01 00:00:00\n TRACK 02 AUDIO\n TITLE "風帆"\n INDEX 01 00:36:00',
      ),
      "test-folder/intro.txt": strToU8("測試簡介"),
    },
    { level: 0 },
  );
  async function load() {
    await page
      .locator("input[type=file]")
      .first()
      .setInputFiles({
        name: "test.zip",
        mimeType: "application/zip",
        buffer: Buffer.from(zip),
      });
    await page.waitForTimeout(950);
    console.log("Import", await page.locator(".toast").allTextContents());
    await wait("海浪");
  }
  await load();
  await click("更多操作 風帆");
  await click("從曲庫移除");
  await click("確認移除");
  await page.reload();
  await page.waitForTimeout(950);
  console.log("Import", await page.locator(".toast").allTextContents());
  await wait("海浪");
  await load();
  await page.waitForTimeout(900);
  assert.equal(await page.locator(".row").count(), 4);
  await click("專輯");
  await text("測試專輯").click();
  await click("簡介");
  await wait("測試簡介");
  await click("關閉");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator("nav.bottom").getByText("我的音樂").click();
  assert(
    await page.evaluate(
      () => document.querySelector("main").scrollWidth <= 320,
    ),
  );
  assert.deepEqual(errors, []);
  console.log("ZIP audio, CUE, intro, restart, rescan and small screen OK");
} catch (error) {
  console.log((await page.locator("body").innerText()).slice(-300));
  await page.screenshot({ path: ".preview/error.png" });
  throw error;
} finally {
  await browser.close();
}
