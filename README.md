# Resonance

Resonance 是離線音樂播放器。各平台原始碼及建置說明如下。

| 路徑 | 平台 |
| --- | --- |
| [mobile](mobile/README.md) | iPhone，React、TypeScript、Capacitor 與 Xcode 專案 |
| [native](native/README.md) | Windows 與 macOS，Rust、Tauri |
| [car](car/README.md) | 領克 08 車機測試版，原生 Android |

## iPhone 與 Codex Cloud

在專案根目錄用 Node.js 22.13 或更新的相容版本執行 `bash scripts/setup-mobile.sh`，安裝手機版依賴、測試並同步 Xcode 資源。只需安裝一次依賴。之後到 `mobile` 執行 `npm test && npm run build`。若雲端工具提供網頁預覽，可執行 `npm run preview` 並由平台提供私人連結。實際 Cloud 預覽須在雲端任務中啟動。

繼續開發時可直接使用以下提示。

> 打開 mobile 裡現有的 Resonance iOS 專案，先啟動 iPhone Live Preview 並提供私人連結。保留現有播放器與曲庫邏輯。用內建原創試聽曲驗證搜尋、歌單、CUE 分軌移除和復原。若環境僅支援網頁預覽，請清楚標示預覽類型與未驗證項目。

## 早期 Electron 與 HTML 原型

離線專輯播放器原型。將同一張專輯的音檔一起拖入視窗，或用「開啟音樂」多選檔案，按播放鍵開始。音檔不會被複製或上傳。重新開啟時要再選一次音檔。愛心只會在目前的裝置與瀏覽器設定檔保存，清除網站資料會一併移除。

## Windows 和 macOS

- 用桌面版 Chrome 開啟 Resonance.html 即可試用，不需要網路或伺服器。
- Windows x64 的免安裝版請在完整的 Resonance 資料夾裡執行 Resonance.exe。保留旁邊的 resources 及其他相依檔案。
- Mac 桌面版開發環境可在裝有 Node.js 22.12 或更新相容版本的 Mac 上，於此資料夾執行以下指令。首次安裝與啟動會下載相依套件及適合該電腦架構的 Electron。這是開發版，沒有簽章或公證的 .app。

```sh
npm ci
npm start
```

## 播放與限制

- 以 FLAC 為主。讀取 STREAMINFO 與 Vorbis Comment 的標題、歌手、專輯、曲號。缺少曲號時使用檔名前方數字。其他音訊格式取決於 Chromium 的解碼能力，只使用檔名。
- 支援上一首、下一首、跳轉、音量、收藏。循環鍵依序切換全部循環、單曲循環與依序播放。
- 畫面是原創山景圖案。規格顯示的是音檔資訊，無法代表音效卡實際輸出格式。尚未實作無縫播放及獨占音訊輸出。
- 已在 Windows 測過 Chromium 及 Electron 45.8.2，未在 macOS 實機測試。

## 開發測試

smoke.cjs 使用 Playwright 的 Node API，需另外安裝 playwright 和 chromium。以檔名前方有編號且內含標題的單張 FLAC 專輯為測試資料，至少兩首。可用 CHROME 環境變數指定 Chromium 路徑。

```sh
node smoke.cjs "<專輯目錄>"
node smoke.cjs "<專輯目錄>" "<打包後的 Windows 執行檔>"
```

以靜音模式驗證倒序匯入、曲序、播放、暫停、中段跳轉、自動換曲、手動換曲、末曲停止。未評測聽感。
