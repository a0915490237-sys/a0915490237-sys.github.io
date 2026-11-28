# 語塊複習 / English Chunk Review

A static, offline-capable PWA for personal English vocab and workplace-phrase review on iPhone (Add to Home Screen). No build step, no backend, no paid services.

這是一個靜態、可離線使用的 PWA，用來在 iPhone 上複習英語語塊與職場句子。把它加到主畫面即可當 App 用。不需要編譯、後端或付費服務。

## Features / 功能

- **Cards / 卡片**: English chunk or sentence, part of speech, Chinese meaning, example sentences. Mark the key chunk with `[[...]]` and it is highlighted. Add, edit, delete, and filter by topic.
- **Review / 複習**: Spaced repetition. Due cards show Chinese first; you try to produce the English, then Reveal, then 答對 / 答錯. Intervals: 1, 2, 4, 7, 15, 30 days. Correct advances a stage; wrong resets to stage 0 and reviews tomorrow. After the last stage the card is marked mastered.
- **Listening / 聆聽**: Hands-free playback of a set (due / all / topic): English → part of speech (in Chinese) → Chinese meaning → English example → Chinese example → pause → English example again. Uses the browser `speechSynthesis` API (en-US / zh-TW), free of charge.
- **Backup / 備份**: Export and import JSON (merge or replace) so data survives a reinstall. Optional online word lookup via the free Dictionary API.
- Dates use the **Asia/Taipei** calendar. Data lives in `localStorage` under the key `srs.v1`. Seed data loads on first run only.

卡片含英文語塊／句子、詞性、中文意思與例句。用 `[[...]]` 標出要反白的語塊。可新增、編輯、刪除，並依主題篩選。

複習採間隔重複：到期卡片先出示中文，你試著說出英文，再顯示答案並按「答對」或「答錯」。間隔為 1、2、4、7、15、30 天。答對進入下一階段；答錯回到第 0 階段，隔天再複習。最後一階段答對會標成「精通」。

聆聽模式可免手動播放一組卡片（今日到期／全部／依主題）：英文 → 詞性（中文）→ 中文意思 → 英文例句 → 中文例句 → 暫停 → 再讀一次英文例句。使用瀏覽器內建語音（英文 en-US、中文 zh-TW），完全免費。

可匯出／匯入 JSON 備份（合併或取代），以免重裝後資料消失。連網時可用免費 Dictionary API 查單字。日期以**台北時區**計算。資料存在瀏覽器的 `localStorage`（鍵名 `srs.v1`）。內建 37 句只在第一次開啟時匯入。

## Local preview / 本機預覽

Serve the folder over HTTP (do not open `index.html` as a file). From this directory:

請用 HTTP 伺服器開啟整個資料夾（不要直接雙擊 `index.html`）。在本目錄執行：

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080/` in a browser.

然後用瀏覽器打開 `http://localhost:8080/`。

This app uses **relative paths only**, so it also works when hosted in a sub-path such as `https://user.github.io/repo/`.

所有資源都用相對路徑，因此也可以放在子路徑下，例如 `https://user.github.io/repo/`。

## Deploy to GitHub Pages / 發布到 GitHub Pages

1. Create a GitHub repository and upload the contents of this folder (keep `index.html` at the site root, or in `/docs` if you choose that folder).
2. In the repo: **Settings → Pages**. Under "Build and deployment", set Source to **Deploy from a branch**, branch `main` (or `master`), folder `/ (root)` or `/docs`.
3. Wait a minute, then open `https://<user>.github.io/<repo>/`.
4. GitHub Pages already uses HTTPS, which is required for the service worker and for Add to Home Screen.

1. 建立 GitHub 儲存庫，把這個資料夾的內容上傳上去（讓 `index.html` 位於網站根目錄；若選擇 docs 資料夾，就放在 `/docs`）。
2. 打開儲存庫的 **Settings → Pages**。在 "Build and deployment" 把 Source 設成 **Deploy from a branch**，分支選 `main`（或 `master`），資料夾選 `/ (root)` 或 `/docs`。
3. 稍候約一分鐘，打開 `https://<user>.github.io/<repo>/`。
4. GitHub Pages 預設就是 HTTPS，Service Worker 與「加入主畫面」都需要這個條件。

## Deploy to Netlify / 發布到 Netlify

1. Go to [Netlify Drop](https://app.netlify.com/drop) and drag this whole folder onto the page, **or** connect the GitHub repo (publish directory = the folder that contains `index.html`; leave the build command empty).
2. Open the `https://….netlify.app` URL you are given.
3. HTTPS is enabled automatically.

1. 打開 [Netlify Drop](https://app.netlify.com/drop)，把整個資料夾拖進去；或是連接 GitHub 儲存庫（發布目錄設成含 `index.html` 的資料夾，建置指令留空）。
2. 打開系統給你的 `https://….netlify.app` 網址。
3. HTTPS 會自動啟用。

## Add to iPhone Home Screen / 加到 iPhone 主畫面

1. Open the HTTPS URL in **Safari** (not Chrome or in-app browsers).
2. Tap the Share button, then **Add to Home Screen**.
3. Confirm the name 「語塊複習」 and tap Add. Launch it from the new icon.

1. 用 **Safari** 打開這個 HTTPS 網址（不要用 Chrome 或 App 內建瀏覽器）。
2. 點分享按鈕，再選「加入主畫面」。
3. 名稱確認為「語塊複習」，點「加入」。之後從主畫面的圖示開啟即可。

## iOS caveats / iPhone 注意事項

- **Screen lock stops speech.** iOS stops `speechSynthesis` when the screen locks or you leave the app. Keep the screen on while using Listening mode (set Auto-Lock to a longer time). On supported versions the app will try to keep the screen awake during playback.
- **A tap is required to start audio.** The first Play (or speaker) button must be a user tap; otherwise iOS stays silent.
- **Voices load asynchronously.** English and Chinese voice lists may appear a moment after the page opens. If a picker is empty, wait a second or reopen Settings / Listening.
- Use **Safari** to add the app to the Home Screen. Chrome on iOS cannot install a standalone PWA the same way.
- A service worker caches the app shell for offline use. Home Screen PWAs got reliable service-worker support from **iOS 16.4**.
- **Data is local.** Cards are stored in the browser (or the Home Screen app’s site data). Deleting the icon, clearing Safari website data, or some iOS storage clean-ups can erase them. Export JSON regularly and keep a copy in Files or iCloud.
- Dictionary lookup needs a network connection and only looks up single English words (not whole phrases). It uses `https://api.dictionaryapi.dev` and does not scrape Oxford or Cambridge.
- Opening the files with `file://` will not load the seed data or the service worker. Always use http(s).

- **螢幕鎖定會停止朗讀。** 鎖定螢幕或切換 App 後，iOS 會停掉語音。使用聆聽模式時請保持螢幕開啟（可把「自動鎖定」調長）。部分系統版本在播放中會嘗試保持螢幕喚醒。
- **第一次出聲需要你點一下。** 請點「播放」或喇叭按鈕，系統才會允許朗讀。
- **語音清單可能稍後才出現。** 英文、中文語音選單有時會晚一秒才載入。若是空的，等一下或重新打開「聆聽／設定」。
- 請用 **Safari** 加入主畫面。iOS 上的 Chrome 無法用同樣方式安裝獨立 PWA。
- Service Worker 會快取 App 介面，讓離線也能開。主畫面 PWA 的 Service Worker 在 **iOS 16.4** 之後較穩定。
- **資料只存在本機。** 卡片存在瀏覽器（或主畫面 App 的網站資料）裡。刪除圖示、清除 Safari 網站資料，或系統清理儲存空間，都可能讓卡片消失。請定期匯出 JSON，並存到「檔案」或 iCloud。
- 查字典需要連網，而且適合查「單字」，不適合整句片語。使用的是 `https://api.dictionaryapi.dev`，不會抓取牛津或劍橋內容。
- 用 `file://` 直接開檔無法載入內建句子，Service Worker 也不會生效。請一律用 http(s)。

## Project files / 檔案說明

| File | Role |
| --- | --- |
| `index.html` | App shell, Apple web-app meta tags |
| `app.js` | Review, listening, cards, backup, dictionary |
| `style.css` | Mobile-first UI, dark mode, iOS safe areas |
| `manifest.webmanifest` | PWA name, icons, `start_url` / `scope` `./` |
| `sw.js` | Offline cache of the app shell (relative paths) |
| `data/seed.json` | Starter 37 workplace sentences (first run only) |
| `icons/icon-180.png` | Apple touch icon |
| `icons/icon-192.png`, `icons/icon-512.png` | Manifest icons |

The original review list used to generate `data/seed.json` is left untouched. Chunks were marked with `[[...]]` around the reusable phrase in each example.

用來產生 `data/seed.json` 的原始複習清單不會被改動。每句例句裡可重複使用的語塊已用 `[[...]]` 標出。
