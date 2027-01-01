// 雲端模式端對端測試（Auth＋Firestore 模擬器）：npm run test:cloud
// 開三個瀏覽器（你、家人 A 、家人 B），實際操作 app
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 5180, URL = 'http://localhost:' + PORT + '/index.html';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

let fails = 0, passes = 0;
function ok(c, m){ if (c){ passes++; console.log('  ✓ ' + m); } else { fails++; console.log('  ✗ ' + m); } }

(async () => {
  const server = http.createServer((req, res) => {
    let f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
    if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); // 和 GitHub Pages 一樣
    if (!f.startsWith(ROOT) || !fs.existsSync(f)){ res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(PORT);

  const b = await chromium.launch();
  const errs = [];
  async function phone(name){
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => { localStorage.setItem('pantry.emu', '1'); localStorage.setItem('pantry.tourSeen', '1'); });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ': ' + e.message));
    await p.goto(URL);
    p.E = (fn, a) => p.evaluate(fn, a);
    p.until = (fn, a, ms) => p.waitForFunction(fn, a, { timeout: ms || 8000 }).then(() => true, () => false);
    p.shot = n => p.screenshot({ path: path.join(OUT, 'cloud-' + n + '.png') });
    return p;
  }
  async function signup(p, nick, email){
    await p.waitForSelector('[data-gate=signup]');
    await p.click('[data-gate=signup]');
    await p.fill('#g-name', nick); await p.fill('#g-email', email); await p.fill('#g-pw', 'secret123');
    await p.click('#gate-form button[type=submit]');
    await p.waitForSelector('#gate-create', { timeout: 8000 });
  }
  const qty = (p, name) => p.E(n => { const it = db.items.find(i => i.name === n); return it ? it.quantity : null; }, name);

  try {
    console.log('註冊與建立家庭');
    const A = await phone('你');
    await A.waitForSelector('#gate');
    ok(await A.isVisible('[data-gate=signup]') && await A.isHidden('.tabbar'), '沒登入時顯示登入畫面，底部分頁隱藏');
    await A.shot('login');
    await A.fill('#g-email', 'nobody@test.com'); await A.fill('#g-pw', 'wrongpass');
    await A.click('#gate-form button[type=submit]');
    ok(await A.until(() => !document.getElementById('gate-err').hidden), '帳號不存在 → 顯示錯誤');
    ok((await A.textContent('#gate-err')).includes('電子郵件或密碼不對'), '錯誤訊息是中文：「電子郵件或密碼不對」＋代碼');
    await signup(A, '小明', 'me@test.com');
    ok((await A.textContent('#gate')).includes('嗨，小明'), '註冊後問要建立還是加入家庭');
    await A.shot('household');
    await A.fill('#g-hname', '我們家');
    await A.click('#gate-create button[type=submit]');
    ok(await A.until(() => !cloud.gate && document.querySelector('.home-head')), '建立家庭後進到首頁');
    ok(await A.isVisible('.tabbar'), '底部分頁出現');
    ok(await A.E(() => db.categories.length) === 3, '新家庭有預設的 3 個分類');

    console.log('新增物品');
    await A.goto(URL + '#/new'); await A.waitForSelector('#item-form');
    await A.fill('[name=f-name]', '雞蛋'); await A.click('.unit-opt[data-unit="顆"]');
    await A.fill('#f-qty', '8'); await A.fill('#f-red', '6');
    await A.click('#ep-daily [data-m=same]');
    await A.fill('#ep-daily input[data-i="0"]', await A.E(() => ymd(Date.now() + 20 * 86400000)));
    await A.$eval('#ep-daily input[data-i="0"]', el => el.dispatchEvent(new Event('change', { bubbles: true })));
    await A.click('#item-form button[type=submit]');
    ok(await A.until(() => db.items.some(i => i.name === '雞蛋')), '新增「雞蛋」');
    const code = await A.E(() => cloud.house.inviteCode);
    ok(/^[A-Z0-9]{6}$/.test(code), '家庭有 6 碼邀請碼：' + code);
    await A.goto(URL + '#/settings'); await A.waitForSelector('.code-big');
    ok((await A.textContent('.code-big')).trim() === code && (await A.textContent('#view')).includes('剩 7 天'), '設定頁顯示邀請碼與「剩 7 天」');
    await A.shot('settings');

    console.log('家人 A 用邀請碼加入');
    const B = await phone('家人 A');
    await signup(B, '小美', 'famA@test.com');
    await B.fill('#g-code', 'ZZZZZZ'); await B.click('#gate-join button[type=submit]');
    ok(await B.until(() => !document.getElementById('gate-err').hidden && /找不到這個邀請碼/.test(document.getElementById('gate-err').textContent)), '打錯邀請碼 → 「找不到這個邀請碼」');
    await B.fill('#g-code', code.toLowerCase()); await B.click('#gate-join button[type=submit]');
    ok(await B.until(() => !cloud.gate && db.items.some(i => i.name === '雞蛋')), '輸入邀請碼（小寫也可以）加入，看到同一份庫存');
    ok(await qty(B, '雞蛋') === 8, '家人 A 看到雞蛋 8 顆');
    ok(await A.until(() => Object.keys(cloud.house.members).length === 2), '你的手機上成員變成 2 人');
    ok(await B.E(() => batchesOf(db.items.find(i => i.name === '雞蛋'), 'daily')[0].exp) !== null, '效期批次也同步過來');

    console.log('即時同步、誰按的');
    await A.goto(URL); await B.goto(URL);
    await A.waitForSelector('.card'); await B.waitForSelector('.card');
    const egg = await A.E(() => db.items.find(i => i.name === '雞蛋').id);
    await B.click(`[data-act=consume][data-id="${egg}"]`);
    ok(await A.until(() => db.items.find(i => i.name === '雞蛋').quantity === 7), '家人 A 按「用掉」→ 你的手機自動變 7');
    ok(await A.until(id => document.querySelector(`[data-act=consume][data-id="${id}"]`).closest('.card').querySelector('.qty b').textContent === '7', egg), '你的首頁畫面也更新成 7');
    await A.goto(URL + '#/item/' + egg); await A.waitForSelector('.hist');
    ok((await A.textContent('.hist')).includes('小美'), '歷史紀錄顯示「小美」按的');

    console.log('兩個人同時按');
    await A.goto(URL); await A.waitForSelector('.card');
    await Promise.all([A.click(`[data-act=consume][data-id="${egg}"]`), B.click(`[data-act=consume][data-id="${egg}"]`)]);
    ok(await A.until(() => db.items.find(i => i.name === '雞蛋').quantity === 5) && await B.until(() => db.items.find(i => i.name === '雞蛋').quantity === 5), '同時各按一次「用掉」→ 兩邊都是 5（不會互相蓋掉）');
    ok(await A.E(id => poolSum(getItem(id), 'daily') === getItem(id).quantity, egg), '效期批次的總數仍等於數量');
    await A.click('#toast button');
    ok(await B.until(() => db.items.find(i => i.name === '雞蛋').quantity === 6), '你按「復原」→ 家人 A 那邊也回到 6');

    console.log('補貨（含效期）');
    await B.E(id => openRestock(id, { pool: 'daily' }), egg); await B.waitForSelector('#sheet [data-ok]');
    await B.click('.pick-btn[data-n="2"]'); await B.click('#rs-exp [data-m=same]');
    const d40 = await B.E(() => ymd(Date.now() + 40 * 86400000));
    await B.fill('#rs-exp input[data-i="0"]', d40); await B.$eval('#rs-exp input[data-i="0"]', el => el.dispatchEvent(new Event('change', { bubbles: true })));
    await B.click('#sheet [data-ok]');
    ok(await A.until(d => { const it = db.items.find(i => i.name === '雞蛋'); return it.quantity === 8 && it.batches.some(b => b.exp === d && b.qty === 2); }, d40), '家人 A 補貨 +2（填效期）→ 你看到 8 顆、多一批 2 顆');

    console.log('修改開封中那瓶的包裝效期（v2.6）');
    await A.goto(URL + '#/new'); await A.waitForSelector('#item-form');
    await A.fill('[name=f-name]', '醬油'); await A.click('.unit-opt[data-unit="瓶"]');
    await A.click('.mode-card:has(input[name=mode][value=stock])');
    await A.fill('#f-spare', '1');
    await A.click('#item-form button[type=submit]');
    ok(await B.until(() => { const it = db.items.find(i => i.name === '醬油'); return it && it.inUse === 1 && !it.openedExp; }), '你新增「醬油」（開封中 1 瓶、未標效期）→ 家人 A 看到');
    const soy = await B.E(() => db.items.find(i => i.name === '醬油').id);
    await B.goto(URL + '#/item/' + soy); await B.waitForSelector('[data-act=edit-open-exp]');
    await B.click('[data-act=edit-open-exp]'); await B.waitForSelector('#eox-date');
    const d60 = await B.E(() => ymd(Date.now() + 60 * 86400000));
    await B.fill('#eox-date', d60); await B.click('#sheet [data-ok]');
    ok(await A.until(([id, d]) => getItem(id).openedExp === d, [soy, d60]), '家人 A 改包裝效期 → 你的手機同步成 ' + d60);
    ok(await A.E(id => getItem(id).inUse === 1 && getItem(id).spare === 1, soy), '數量沒有被動到');
    await B.click('#toast button');
    ok(await A.until(id => !getItem(id).openedExp, soy), '家人 A 按「復原」→ 你這邊也回到未標效期');

    console.log('填表單時不被打斷');
    await A.goto(URL + '#/edit/' + egg); await A.waitForSelector('#item-form');
    await A.fill('[name=f-loc]', '冰箱上層');
    await B.goto(URL); await B.waitForSelector('.card');
    await B.click(`[data-act=consume][data-id="${egg}"]`);
    ok(await A.until(() => db.items.find(i => i.name === '雞蛋').quantity === 7), '你在編輯時，家人 A 的變動照樣同步進來');
    ok(await A.inputValue('[name=f-loc]') === '冰箱上層', '正在填的欄位沒有被清掉');
    await A.click('#item-form button[type=submit]');
    ok(await B.until(() => db.items.find(i => i.name === '雞蛋').location === '冰箱上層'), '你儲存的修改同步到家人 A');
    ok(await A.E(() => db.items.find(i => i.name === '雞蛋').quantity) === 7, '儲存編輯不會把數量蓋回舊值');

    console.log('家人 B 家完全分開');
    const C = await phone('家人 B');
    await signup(C, '家人 B', 'famB@test.com');
    await C.fill('#g-hname', '家人 B 家'); await C.click('#gate-create button[type=submit]');
    ok(await C.until(() => !cloud.gate && db.categories.length === 3), '家人 B 建立自己的家庭');
    ok(await C.E(() => db.items.length) === 0, '家人 B 看不到我們家的物品');
    ok(await C.E(() => db.shopping.length) === 0, '家人 B 看不到我們家的臨時待買項目');
    ok(await C.E(() => cloud.house.inviteCode) !== code, '家人 B 有自己的邀請碼');
    const famBReadsUs = await C.E(hid => cloud.fs.collection('households').doc(hid).collection('items').get().then(() => 'read', e => e.code), await A.E(() => cloud.hid));
    ok(famBReadsUs === 'permission-denied', '家人 B 直接讀我們家的資料會被擋（permission-denied）');

    console.log('臨時加的，兩人同步（v2.2）');
    await B.goto(URL + '#/buy'); await B.waitForSelector('#qa-name');
    await B.fill('#qa-name', '絲瓜'); await B.fill('#qa-amt', '2 條'); await B.click('#qa-form button[type=submit]');
    ok(await A.until(() => db.shopping.some(x => x.name === '絲瓜' && x.status === 'open')), '家人 A 加「絲瓜 2 條」→ 你的手機也有');
    await A.goto(URL + '#/buy'); await A.waitForSelector('.shop-row');
    ok((await A.textContent('.shop-row')).includes('小美 加的'), '你看到是「小美 加的」');
    await A.click('[data-act=shop-done]');
    ok(await B.until(() => db.shopping.some(x => x.name === '絲瓜' && x.status === 'bought')), '你打勾 → 家人 A 那邊變成已買到');
    await B.goto(URL + '#/buy'); await B.waitForSelector('.shop-row.done');
    ok((await B.textContent('.shop-row.done')).includes('小明 買到了'), '家人 A 看到「✓ 小明 買到了」');
    await B.click('.shop-row.done [data-act=shop-del]');
    ok(await A.until(() => !db.shopping.some(x => x.name === '絲瓜')), '家人 A 按 ✕ 刪掉已買到的絲瓜 → 你那邊也消失');
    await B.E(id => addShop('雞蛋', '', id), egg);
    ok(await A.until(() => db.shopping.some(x => x.name === '雞蛋' && x.status === 'open')), '家人 A 把雞蛋「加到待買」');
    await A.goto(URL); await A.waitForSelector(`[data-act=add][data-id="${egg}"]`);
    await A.click(`[data-act=add][data-id="${egg}"]`);
    ok(await B.until(() => db.shopping.some(x => x.name === '雞蛋' && x.status === 'bought')), '你在首頁入庫 → 家人 A 的待買清單裡雞蛋也打勾了');
    await B.E(id => { const it = getItem(id); it.snoozed = true; persist(); }, egg);
    ok(await A.until(id => getItem(id).snoozed === true, egg), '「這次先不補」也會同步');
    await A.E(id => { const t = begin(getItem(id)); bAdd(t, 'daily', 1, null); applyChange(getItem(id), 'add', { dQty: 1 }, null, t); }, egg);
    ok(await B.until(id => getItem(id).snoozed === false, egg), '你入庫後，家人 A 那邊也自動恢復提醒');

    console.log('物品照片：安全規則還沒更新時，其他功能照常（v2.8）');
    const RULES = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    const OLD_RULES = RULES.replace(/\n\s*\/\/ 物品照片（每個物品一張[\s\S]*?match \/photos\/\{id\} \{[\s\S]*?\n      \}\n/, '\n');
    const setRules = src => fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-pantry:securityRules', { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: src }] } }) }).then(r => r.ok);
    ok(!/photo/.test(OLD_RULES) && OLD_RULES.length < RULES.length && await setRules(OLD_RULES), '模擬「還沒貼新規則」：換回沒有照片的舊規則');
    await A.reload();
    ok(await A.until(() => !cloud.gate && db.items.some(i => i.name === '雞蛋')), '舊規則下 app 照常打開、看得到庫存');
    ok(await A.until(() => cloud.photoErr === true), '照片讀不到（被規則擋下）');
    await A.goto(URL + '#/item/' + egg); await A.waitForSelector('[data-act=photo-pick]');
    ok((await A.textContent('#view')).includes('照片功能還沒開通'), '物品頁提示「照片功能還沒開通」，說明要更新規則');
    const bigPng = Buffer.from(await A.E(() => {
      const c = document.createElement('canvas'); c.width = 2000; c.height = 1500; const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 2000, 1500); g.addColorStop(0, '#c33'); g.addColorStop(1, '#36c'); x.fillStyle = g; x.fillRect(0, 0, 2000, 1500);
      for (let i = 0; i < 400; i++){ x.fillStyle = 'hsl(' + (i * 37 % 360) + ',70%,55%)'; x.fillRect((i * 97) % 2000, (i * 53) % 1500, 80, 80); }
      return c.toDataURL('image/png').split(',')[1];
    }), 'base64');
    let [fc] = await Promise.all([A.waitForEvent('filechooser'), A.click('[data-act=photo-pick]')]);
    await fc.setFiles({ name: 'egg.png', mimeType: 'image/png', buffer: bigPng });
    ok(await A.until(() => /更新安全規則/.test(document.getElementById('toast').textContent)), '舊規則下存照片 → 提示要更新安全規則');
    ok(await A.until(id => !cloud.photoIdx[id] && !document.querySelector('.ph-cap'), egg), '沒存上去的照片不會留在畫面上');
    await B.goto(URL); await B.waitForSelector('.card');
    const q0 = await qty(B, '雞蛋');
    await A.goto(URL); await A.waitForSelector('.card');
    await A.click(`[data-act=consume][data-id="${egg}"]`);
    ok(await B.until(q => db.items.find(i => i.name === '雞蛋').quantity === q - 1, q0), '舊規則下「用掉」照樣同步給家人 A');
    await A.click('#toast button');
    ok(await B.until(q => db.items.find(i => i.name === '雞蛋').quantity === q, q0), '復原也照常');
    ok(await setRules(RULES), '換回新規則（等於貼好了）');
    await A.reload(); await B.reload();
    ok(await A.until(() => !cloud.gate && cloud.photoErr === false) && await B.until(() => !cloud.gate && cloud.photoErr === false), '更新規則、重新打開後，照片功能恢復');

    console.log('物品照片（v2.8）');
    await A.goto(URL + '#/item/' + egg); await A.waitForSelector('[data-act=photo-pick]');
    ok((await A.textContent('#view')).includes('拍照或選照片') && !(await A.textContent('#view')).includes('還沒開通'), '物品頁有「拍照或選照片」');
    [fc] = await Promise.all([A.waitForEvent('filechooser'), A.click('[data-act=photo-pick]')]);
    await fc.setFiles({ name: 'egg.png', mimeType: 'image/png', buffer: bigPng });
    ok(await A.until(() => { const i = document.querySelector('.ph-box img'); return i && i.complete && i.naturalWidth > 0; }), '選好照片 → 物品頁直接展開顯示');
    const meta = await A.E(id => { const d = cloud.photoData[id].data, i = document.querySelector('.ph-box img'); return { len: d.length, jpeg: d.startsWith('data:image/jpeg'), w: i.naturalWidth, h: i.naturalHeight }; }, egg);
    ok(meta.jpeg && meta.w === 720 && meta.h === 540, '原本 2000×1500 → 縮小成 720×540 的 JPEG（' + meta.w + '×' + meta.h + '）');
    ok(meta.len < 600000, '照片大小約 ' + Math.round(meta.len * 0.75 / 1024) + ' KB，在上限內');
    ok(await A.E(() => Promise.race([cloud.fs.waitForPendingWrites().then(() => true), new Promise(r => setTimeout(() => r(false), 10000))])), '照片已經上傳');
    await A.shot('photo-item');
    ok(await B.until(id => !!document.querySelector(`.ph-cap[data-id="${id}"]`), egg), '家人 A 首頁的雞蛋卡片出現「照片」膠囊');
    ok(!(await B.$('.ph-box')), '膠囊預設收起來，不佔畫面');
    ok((await B.$$('.ph-cap')).length === 1, '沒有照片的物品不顯示膠囊');
    await B.click(`.ph-cap[data-id="${egg}"]`);
    ok(await B.until(() => { const i = document.querySelector('.ph-box img'); return i && i.complete && i.naturalWidth === 720; }), '點一下膠囊 → 展開看到照片');
    await B.shot('photo-card');
    await B.click(`.ph-cap[data-id="${egg}"]`);
    ok(!(await B.$('.ph-box')), '再點一下收起來');
    const famBPhoto = await C.E(hid => cloud.fs.collection('households').doc(hid).collection('photos').get().then(() => 'read', e => e.code), await A.E(() => cloud.hid));
    ok(famBPhoto === 'permission-denied', '家人 B（別的家庭）讀不到我們的照片');
    const bk = await A.E(() => buildBackup().then(r => { window.__bkPhotos = r.data.photos; return { n: Object.keys(r.data.photos).length, missing: r.missing }; }));
    ok(bk.n === 1 && bk.missing === 0, '匯出備份時照片一起放進去');
    ok(await A.E(() => !('photos' in db) && !('photos' in normalizeDb({ items: [], logs: [], categories: [], photos: { x: 1 } }))), '照片不會混進庫存資料');
    await B.goto(URL + '#/item/' + egg); await B.waitForSelector('[data-act=photo-del]');
    await B.click('[data-act=photo-del]'); await B.click('#sheet [data-ok]');
    ok(await A.until(id => !cloud.photoIdx[id], egg), '家人 A 刪除照片 → 你那邊也沒了');
    ok(await A.E(id => getItem(id).quantity > 0, egg), '刪照片不影響物品和數量');
    ok(await A.E(() => restorePhotos(window.__bkPhotos)) === 1, '匯入備份時把照片寫回去');
    ok(await B.until(id => !!cloud.photoIdx[id], egg), '家人 A 那邊也看到照片回來了');

    console.log('照片一次只開一張（v2.9）');
    await A.goto(URL + '#/item/' + soy); await A.waitForSelector('[data-act=photo-pick]');
    [fc] = await Promise.all([A.waitForEvent('filechooser'), A.click('[data-act=photo-pick]')]);
    await fc.setFiles({ name: 'soy.png', mimeType: 'image/png', buffer: bigPng });
    ok(await B.until(([a, b]) => !!cloud.photoIdx[a] && !!cloud.photoIdx[b], [egg, soy]), '醬油也拍一張 → 家人 A 那邊兩個物品都有照片');
    await B.goto(URL); await B.waitForSelector(`.ph-cap[data-id="${soy}"]`); await B.waitForSelector(`.ph-cap[data-id="${egg}"]`);
    ok((await B.$$('.ph-box')).length === 0, '換頁回到首頁時，照片全部是收起來的');
    await B.click(`.ph-cap[data-id="${soy}"]`);
    ok(await B.until(() => { const i = document.querySelector('.ph-box img'); return i && i.complete && i.naturalWidth > 0; }), '點開醬油的照片');
    await B.E(() => { document.getElementById('view').style.paddingBottom = '2400px'; }); // 模擬物品很多、畫面很長
    await B.$eval(`.ph-cap[data-id="${egg}"]`, el => el.scrollIntoView({ block: 'center' }));
    const eggTop = await B.E(id => [...document.querySelectorAll('.ph-cap')].find(c => c.dataset.id === id).getBoundingClientRect().top, egg);
    await B.click(`.ph-cap[data-id="${egg}"]`);
    ok(await B.until(id => document.querySelectorAll('.ph-box').length === 1 && document.querySelector(`.ph-cap[data-id="${id}"]`).getAttribute('aria-expanded') === 'true', egg), '再點開雞蛋的照片 → 醬油的自動收起，畫面上只有一張');
    const eggTop2 = await B.E(id => [...document.querySelectorAll('.ph-cap')].find(c => c.dataset.id === id).getBoundingClientRect().top, egg);
    ok(Math.abs(eggTop2 - eggTop) < 3, '上面那張收起來時，按的這顆膠囊留在原本的位置（移動 ' + Math.round(eggTop2 - eggTop) + ' px）');
    ok(eggTop2 > 0 && eggTop2 < 844, '按的這顆膠囊還在畫面裡，不會被擠出去');
    await B.E(() => { document.getElementById('view').style.paddingBottom = ''; });
    await B.shot('photo-one');
    await B.click(`.ph-cap[data-id="${egg}"]`);
    ok((await B.$$('.ph-box')).length === 0, '再點一次同一顆 → 收起，畫面上沒有照片');
    await B.click(`.ph-cap[data-id="${egg}"]`); await B.waitForSelector('.ph-box');
    const reloads = await B.E(() => (window.__noReload = 1));
    await B.click('.tabbar [data-id="#/buy"]'); await B.waitForSelector('#qa-name');
    await B.click('.tabbar [data-id="#/"]'); await B.waitForSelector(`.ph-cap[data-id="${egg}"]`);
    ok(await B.E(() => window.__noReload === 1), '（用底部分頁切換，不是重新整理）');
    ok((await B.$$('.ph-box')).length === 0, '切到待買清單再回來 → 照片全部收起');

    console.log('重新整理、離線快取');
    await B.reload();
    ok(await B.until(() => !cloud.gate && db.items.some(i => i.name === '雞蛋')), '重新整理後不用重新登入，資料還在');

    console.log('暱稱、家庭名稱');
    await B.goto(URL + '#/settings'); await B.waitForSelector('#s-myname');
    await B.fill('#s-myname', '美美'); await B.click('[data-act=my-name]');
    ok(await A.until(() => Object.values(cloud.house.members).includes('美美')), '家人 A 改暱稱 → 你這邊看到「美美」');
    ok(!(await B.$('[data-act=member-remove]')), '家人 A（不是建立者）沒有「移出」按鈕');

    console.log('換邀請碼、移出成員');
    await A.goto(URL + '#/settings'); await A.waitForSelector('[data-act=invite-new]');
    await A.click('[data-act=invite-new]'); await A.click('#sheet [data-ok]');
    ok(await A.until(c => cloud.house.inviteCode !== c, code), '換一組新的邀請碼');
    const D = await phone('路人');
    await signup(D, '路人', 'other@test.com');
    await D.fill('#g-code', code); await D.click('#gate-join button[type=submit]');
    ok(await D.until(() => !document.getElementById('gate-err').hidden), '舊邀請碼換掉後就不能用了');
    await A.click('[data-act=member-remove]'); await A.click('#sheet [data-ok]');
    ok(await B.until(() => cloud.gate === 'household'), '你把家人 A 移出 → 家人 A 回到「建立或加入家庭」');
    ok((await B.textContent('#gate')).includes('你已經不在「我們家」這個家庭了'), '家人 A 看到說明');
    ok(await B.E(() => db.items.length) === 0, '被移出後畫面上沒有我們家的資料');

    console.log('登出、忘記密碼');
    await A.goto(URL + '#/settings'); await A.waitForSelector('[data-act=logout]');
    const eggBefore = await qty(A, '雞蛋');
    await A.click('[data-act=logout]');
    ok(await A.until(() => cloud.gate === 'login'), '登出後回到登入畫面');
    await A.fill('#g-email', 'me@test.com'); await A.click('[data-gate=reset]');
    ok(await A.until(() => /已寄出重設密碼信/.test(document.getElementById('gate').textContent)), '忘記密碼 → 「已寄出重設密碼信」');
    await A.fill('#g-email', 'me@test.com'); await A.fill('#g-pw', 'secret123'); await A.click('#gate-form button[type=submit]');
    ok(await A.until(q => !cloud.gate && db.items.some(i => i.name === '雞蛋' && i.quantity === q), eggBefore), '重新登入，資料都在（雞蛋數量和登出前一樣：' + eggBefore + ' 顆）');

    console.log('單機資料不會被上傳');
    const L = await b.newContext({ viewport: { width: 390, height: 844 } });
    await L.addInitScript(() => { localStorage.setItem('pantry.tourSeen', '1'); if (!localStorage.getItem('pantry.v1')) localStorage.setItem('pantry.v1', JSON.stringify({ version: 2, categories: [], items: [{ id: 'x1', name: '單機的牛奶', categoryId: 'c', unit: '瓶', mode: 'count', quantity: 2, redLine: 0 }], logs: [] })); localStorage.setItem('pantry.emu', '1'); });
    const Lp = await L.newPage(); await Lp.goto(URL); await Lp.waitForSelector('#gate');
    ok((await Lp.textContent('#gate')).includes('這支手機上還有單機版的資料（1 項）'), '登入畫面提示：手機上還有單機版資料，可以匯出');
    Lp.E = (fn, a) => Lp.evaluate(fn, a); Lp.until = (fn, a, ms) => Lp.waitForFunction(fn, a, { timeout: ms || 8000 }).then(() => true, () => false);
    await signup(Lp, '測試', 'local@test.com'); await Lp.click('#gate-create button[type=submit]');
    ok(await Lp.until(() => !cloud.gate) && await Lp.E(() => db.items.length) === 0, '建立新家庭後是空的，單機資料沒有被上傳');
    ok(await Lp.E(() => JSON.parse(localStorage.getItem('pantry.v1')).items.length) === 1, '單機資料仍留在手機上，沒有被刪掉');

    console.log('離線查看（v2.5）');
    await A.goto(URL); await A.waitForSelector('.card');
    ok(await A.E(() => navigator.serviceWorker.ready.then(r => !!r.active)), 'Service Worker 已啟動');
    await A.reload(); await A.waitForSelector('.card');
    ok(await A.E(() => caches.open('pantry-' + APP_VERSION).then(c => c.match('vendor/firebase/firebase-firestore-compat.js')).then(r => !!r)), 'Firebase 程式已經預先存進快取');
    const onlineQty = await qty(A, '雞蛋');
    await A.context().setOffline(true);
    await A.reload();
    ok(await A.until(q => !cloud.gate && db.items.some(i => i.name === '雞蛋' && i.quantity === q), onlineQty, 15000), '斷網後重新打開 app，還看得到庫存（雞蛋 ' + onlineQty + ' 顆）');
    ok(await A.isVisible('.offline-banner') && (await A.textContent('.offline-banner')).includes('離線中'), '最上面顯示「離線中」');
    await A.shot('offline');
    await A.goto(URL + '#/buy'); await A.waitForSelector('#buy-list');
    ok((await A.textContent('#view')).includes('待買清單'), '離線也能看待買清單');
    await A.goto(URL + '#/item/' + egg); await A.waitForSelector('.hist');
    ok((await A.$$('.hist .h-row')).length > 0, '離線也能看歷史紀錄');
    await A.goto(URL); await A.waitForSelector('.card');
    await A.click(`[data-act=consume][data-id="${egg}"]`);
    ok(await A.until(q => db.items.find(i => i.name === '雞蛋').quantity === q - 1, onlineQty), '離線時按「用掉」，畫面照樣更新');
    await A.context().setOffline(false);
    await A.E(() => window.dispatchEvent(new Event('online')));
    ok(await A.until(() => !document.querySelector('.offline-banner')), '連上網路後「離線中」提示消失');
    ok(await A.E(() => Promise.race([cloud.fs.waitForPendingWrites().then(() => true), new Promise(r => setTimeout(() => r(false), 10000))])), '離線時的變更已經上傳');
    const Z = await phone('你的另一支手機');
    await Z.waitForSelector('#g-email'); await Z.fill('#g-email', 'me@test.com'); await Z.fill('#g-pw', 'secret123'); await Z.click('#gate-form button[type=submit]');
    ok(await Z.until(q => !cloud.gate && db.items.some(i => i.name === '雞蛋' && i.quantity === q - 1), onlineQty, 15000), '用另一支手機登入，看到離線時那一筆（雞蛋 ' + (onlineQty - 1) + ' 顆）');

    await A.goto(URL); await A.waitForSelector('.card'); await A.shot('home');
  } catch (e) {
    fails++; console.log('  ✗ 測試中斷：' + e.message.split('\n')[0]);
  }
  ok(errs.length === 0, '沒有 JS 錯誤 ' + errs.join(' | '));
  await b.close(); server.close();
  console.log(fails ? `\n${fails} 項失敗（${passes} 項通過）` : `\n全部通過（${passes} 項）`);
  process.exit(fails ? 1 : 0);
})();
