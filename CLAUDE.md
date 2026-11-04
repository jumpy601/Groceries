# 專案規則

家裡庫存追蹤器（單檔 PWA，部署在 GitHub Pages，`main` 分支推上去就會自動上線）。

## 溝通
- 一律用繁體中文回答。
- 加新功能前，先跟使用者確認資料結構與做法，確認後才動工。

## 第二階段（Firebase、LINE、個人島串接）
- 需求與設計草案在 `docs/firebase-plan.md`，動工前先讀；其中「個人島」帳號的權限限制是硬性需求。
- 雲端版：`index.html` 的 `FIREBASE_CONFIG` 有填才啟動，沒填就是單機版。
- 改了 `firestore.rules`：
  - 一定要跑 `npm run test:rules`
  - 回覆裡要提醒使用者重新貼到 Firebase 主控台（步驟見 `docs/firebase-setup.md` 第 5 步）
- 動到資料、同步或登入相關的程式：要跑 `npm run test:cloud`（模擬器）。

## 每次改版必做
1. `index.html` 的 `APP_VERSION` 和 `sw.js` 的 `CACHE` 一起升版號。
2. 交付前先跑檢查：
   - CSS 大括號要平衡
   - 每個 `<script>` 都要通過 `node --check`
   - 用 Playwright 開手機尺寸實際操作，新功能＋舊功能都要測：`npm test`（單機），新功能要把測試加進 `tests/e2e.js`；雲端相關加進 `tests/cloud.e2e.js`
   - 第一次要先 `npm install`
3. **一定要附測試清單給使用者**：
   - 存成 `docs/test-checklists/vX.Y.md`，跟這次改版一起 commit
   - 回覆裡也要直接列出來
4. 測試清單的格式（參考 `docs/test-checklists/v1.1.md`）：
   - 開頭先寫：這版改了什麼、電腦上已經自動測過哪些
   - 每一項都寫成「操作 → 應該看到什麼」，在手機上照著做就能判斷對錯
   - 最前面放「更新與資料安全」：確認版本號、舊資料還在、先匯出備份
   - 中間放這版的新功能或修改
   - 最後放固定回歸（原有功能快速確認），約 5 項
   - 只能在手機上確認的事要特別標出來，例如日期選擇器、分享選單、主畫面 app、版本更新
   - 測試時用「測試-」開頭的物品，最後寫上怎麼清掉
