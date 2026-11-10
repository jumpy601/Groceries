// 安全規則測試（Firestore 模擬器）：npm run test:rules
const fs = require('fs');
const path = require('path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');

let fails = 0, passes = 0;
async function check(name, p, shouldPass){
  try { await (shouldPass ? assertSucceeds(p) : assertFails(p)); passes++; console.log('  ✓ ' + name); }
  catch (e) { fails++; console.log('  ✗ ' + name + '  → ' + (e.message || e).split('\n')[0]); }
}
const ok = (n, p) => check(n, p, true);
const no = (n, p) => check(n, p, false);

(async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-pantry',
    firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 }
  });
  await env.clearFirestore();
  const as = uid => env.authenticatedContext(uid).firestore();
  const anon = env.unauthenticatedContext().firestore();
  const T = env.authenticatedContext('x').firestore().constructor; // 只為了取型別
  const { Timestamp } = require('firebase/firestore');
  const inDays = d => Timestamp.fromMillis(Date.now() + d * 86400000);

  const me = as('me'), partner = as('partner'), sister = as('sister'), island = as('island'), stranger = as('stranger');
  const H = 'h1', H2 = 'h2';

  console.log('建立家庭');
  await ok('自己建立家庭（成員只有自己）', me.doc('households/' + H).set({ name: '我們家', ownerUid: 'me', members: { me: '小明' }, islandUid: null, settings: {} }));
  await no('建立家庭時偷塞別人當成員', stranger.doc('households/hx').set({ name: 'x', ownerUid: 'stranger', members: { stranger: 'a', me: 'b' }, islandUid: null }));
  await no('建立家庭時就指定島帳號', stranger.doc('households/hy').set({ name: 'x', ownerUid: 'stranger', members: { stranger: 'a' }, islandUid: 'island' }));
  await no('沒登入不能建立家庭', anon.doc('households/hz').set({ name: 'x', ownerUid: null, members: {}, islandUid: null }));
  await ok('二姊建立自己的家庭', sister.doc('households/' + H2).set({ name: '二姊家', ownerUid: 'sister', members: { sister: '二姊' }, islandUid: null, settings: {} }));
  await ok('寫自己的個人資料', me.doc('users/me').set({ name: '小明', hid: H }));
  await no('寫別人的個人資料', me.doc('users/partner').set({ name: 'x', hid: H }));
  await ok('讀自己的個人資料', me.doc('users/me').get());
  await ok('讀自己還不存在的個人資料（剛註冊時）', partner.doc('users/partner').get());
  await no('讀別人的個人資料', me.doc('users/sister').get());
  await no('個人資料不能夾帶多的欄位', me.doc('users/me').set({ name: '小明', hid: H, admin: true }));

  console.log('邀請碼');
  await ok('成員建立邀請碼（7 天）', me.doc('invites/ABC234').set({ hid: H, createdBy: 'me', createdAt: Timestamp.now(), expiresAt: inDays(7) }));
  await no('邀請碼有效期不能超過 8 天', me.doc('invites/LONG99').set({ hid: H, createdBy: 'me', createdAt: Timestamp.now(), expiresAt: inDays(30) }));
  await no('非成員不能替別人家建立邀請碼', stranger.doc('invites/HACK22').set({ hid: H, createdBy: 'stranger', createdAt: Timestamp.now(), expiresAt: inDays(7) }));
  await ok('任何登入者可以讀「指定的」邀請碼', partner.doc('invites/ABC234').get());
  await no('不能列出所有邀請碼', partner.collection('invites').get());
  await env.withSecurityRulesDisabled(async c => { await c.firestore().doc('invites/OLD777').set({ hid: H, createdBy: 'me', createdAt: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() - 1000) }); });

  console.log('用邀請碼加入');
  const join = (db, who, name, code) => db.doc('households/' + H).update({ ['members.' + who]: name, lastJoinCode: code });
  await no('過期的邀請碼不能加入', join(partner, 'partner', '小美', 'OLD777'));
  await no('不存在的邀請碼不能加入', join(partner, 'partner', '小美', 'NOPE00'));
  await no('別家的邀請碼不能加入這家', (async () => { await sister.doc('invites/SIS333').set({ hid: H2, createdBy: 'sister', createdAt: Timestamp.now(), expiresAt: inDays(7) }); return join(partner, 'partner', '小美', 'SIS333'); })());
  await no('用邀請碼時不能順便加別人', partner.doc('households/' + H).update({ 'members.partner': '小美', 'members.stranger': '壞人', lastJoinCode: 'ABC234' }));
  await no('用邀請碼時不能順便改家庭名稱', partner.doc('households/' + H).update({ 'members.partner': '小美', name: '改掉', lastJoinCode: 'ABC234' }));
  await ok('伴侶用正確的邀請碼加入', join(partner, 'partner', '小美', 'ABC234'));
  await ok('伴侶可以讀家庭', partner.doc('households/' + H).get());
  await ok('邀請碼可以重複使用（另一個人也能加入）', join(as('kid'), 'kid', '小孩', 'ABC234'));

  console.log('成員權限');
  await ok('成員改家庭名稱與設定', partner.doc('households/' + H).update({ name: '我們的家', settings: { warnDays: 20 } }));
  await ok('成員換一組新的邀請碼（含到期日）', partner.doc('households/' + H).update({ inviteCode: 'NEW234', inviteExpiresAt: Date.now() + 7 * 86400000 }));
  await ok('成員改自己的暱稱', partner.doc('households/' + H).update({ 'members.partner': '美美' }));
  await no('成員不能改別人的暱稱', partner.doc('households/' + H).update({ 'members.me': '亂改' }));
  await no('成員不能移除別人', partner.doc('households/' + H).update({ members: { me: '小明', partner: '美美' } }));
  await no('成員不能設定島帳號', partner.doc('households/' + H).update({ islandUid: 'island' }));
  await no('成員不能改建立者', partner.doc('households/' + H).update({ ownerUid: 'partner' }));
  await ok('小孩離開家庭（只移掉自己）', as('kid').doc('households/' + H).update({ members: { me: '小明', partner: '美美' } }));
  await no('建立者不能用「離開」把自己移掉', me.doc('households/' + H).update({ members: { partner: '美美' } }));
  await ok('建立者設定島帳號', me.doc('households/' + H).update({ islandUid: 'island' }));
  await no('島帳號不能同時是成員', me.doc('households/' + H).update({ islandUid: 'partner' }));

  console.log('庫存資料');
  for (const col of ['categories', 'items', 'logs', 'checks']){
    await ok('成員寫 ' + col, me.doc(`households/${H}/${col}/a1`).set({ name: 'x', by: 'me' }));
    await ok('伴侶讀 ' + col, partner.doc(`households/${H}/${col}/a1`).get());
    await no('二姊讀不到我們家的 ' + col, sister.doc(`households/${H}/${col}/a1`).get());
    await no('陌生人讀不到 ' + col, stranger.doc(`households/${H}/${col}/a1`).get());
    await no('沒登入讀不到 ' + col, anon.doc(`households/${H}/${col}/a1`).get());
  }
  await ok('伴侶列出整個物品清單', partner.collection(`households/${H}/items`).get());
  await no('二姊列不出我們家的物品', sister.collection(`households/${H}/items`).get());
  await no('我們也讀不到二姊家', me.doc('households/' + H2).get());

  console.log('個人島帳號');
  for (const col of ['categories', 'items', 'logs', 'checks']){
    await ok('島可以讀 ' + col, island.collection(`households/${H}/${col}`).get());
    await no('島不能新增 ' + col, island.doc(`households/${H}/${col}/z9`).set({ name: 'x' }));
    await no('島不能修改 ' + col, island.doc(`households/${H}/${col}/a1`).update({ name: 'y' }));
    await no('島不能刪除 ' + col, island.doc(`households/${H}/${col}/a1`).delete());
  }
  await no('島讀不到家庭本體（成員名單、邀請碼）', island.doc('households/' + H).get());
  await no('島不能改家庭', island.doc('households/' + H).update({ name: 'x' }));
  await no('島不能用邀請碼加入成為成員', island.doc('households/' + H).update({ 'members.island': '島', lastJoinCode: 'ABC234' }));
  await no('島不能建立邀請碼', island.doc('invites/ISL111').set({ hid: H, createdBy: 'island', createdAt: Timestamp.now(), expiresAt: inDays(7) }));
  await no('島讀不到二姊家', island.collection(`households/${H2}/items`).get());
  const menu = (rev, extra) => Object.assign({ week: '2026-W45', rev: rev, createdBy: 'island', createdAt: Timestamp.now(), items: [{ key: 'egg', name: '雞蛋', amount: '6 顆', dish: '番茄炒蛋' }] }, extra || {});
  await ok('島新增本週菜單', island.doc(`households/${H}/menuWeeks/2026-W45_1`).set(menu(1)));
  await ok('島新增同一週的新版本', island.doc(`households/${H}/menuWeeks/2026-W45_2`).set(menu(2)));
  await no('島不能修改已寫入的菜單', island.doc(`households/${H}/menuWeeks/2026-W45_1`).update({ items: [] }));
  await no('島不能覆蓋已寫入的菜單', island.doc(`households/${H}/menuWeeks/2026-W45_1`).set(menu(1, { items: [] })));
  await no('島不能刪除菜單', island.doc(`households/${H}/menuWeeks/2026-W45_1`).delete());
  await no('菜單的 createdBy 不能冒充別人', island.doc(`households/${H}/menuWeeks/2026-W45_3`).set(menu(3, { createdBy: 'me' })));
  await no('菜單不能夾帶多的欄位', island.doc(`households/${H}/menuWeeks/2026-W45_4`).set(menu(4, { bought: true })));
  await no('菜單的文件代碼要和週次＋版本一致', island.doc(`households/${H}/menuWeeks/whatever`).set(menu(5)));
  await no('週次格式要正確', island.doc(`households/${H}/menuWeeks/45_6`).set(menu(6, { week: '45' })));
  await no('成員不能冒充島新增菜單', me.doc(`households/${H}/menuWeeks/2026-W45_7`).set(menu(7, { createdBy: 'me' })));
  await ok('成員可以讀菜單', partner.collection(`households/${H}/menuWeeks`).get());
  await ok('成員可以刪舊菜單', me.doc(`households/${H}/menuWeeks/2026-W45_1`).delete());
  await ok('成員按「已買到」', partner.doc(`households/${H}/menuStatus/2026-W45_egg`).set({ bought: true, by: 'partner' }));
  await ok('島可以讀「已買到」狀態', island.doc(`households/${H}/menuStatus/2026-W45_egg`).get());
  await no('島不能改「已買到」狀態', island.doc(`households/${H}/menuStatus/2026-W45_egg`).set({ bought: false }));
  await no('二姊讀不到我們的菜單', sister.collection(`households/${H}/menuWeeks`).get());

  console.log('臨時加的待買項目');
  await ok('成員新增臨時項目', partner.doc(`households/${H}/shopping/s1`).set({ name: '絲瓜', amount: '2 條', status: 'open', createdBy: 'partner' }));
  await ok('另一個成員打勾已買到', me.doc(`households/${H}/shopping/s1`).update({ status: 'bought', doneBy: 'me' }));
  await ok('成員刪除臨時項目', me.doc(`households/${H}/shopping/s1`).delete());
  await me.doc(`households/${H}/shopping/s2`).set({ name: '蔥', status: 'open' });
  await ok('島可以讀臨時項目', island.collection(`households/${H}/shopping`).get());
  await no('島不能新增臨時項目', island.doc(`households/${H}/shopping/s3`).set({ name: '島加的' }));
  await no('島不能修改臨時項目', island.doc(`households/${H}/shopping/s2`).update({ status: 'bought' }));
  await no('島不能刪除臨時項目', island.doc(`households/${H}/shopping/s2`).delete());
  await no('二姊讀不到我們的臨時項目', sister.collection(`households/${H}/shopping`).get());
  await no('二姊不能寫我們的臨時項目', sister.doc(`households/${H}/shopping/s4`).set({ name: 'x' }));

  console.log('移除成員');
  await ok('建立者移除伴侶', me.doc('households/' + H).update({ members: { me: '小明' } }));
  await no('被移除後讀不到家庭', partner.doc('households/' + H).get());
  await no('被移除後讀不到物品', partner.collection(`households/${H}/items`).get());
  await no('被移除後不能寫物品', partner.doc(`households/${H}/items/a1`).update({ name: 'z' }));

  await env.cleanup();
  console.log(fails ? `\n${fails} 項失敗（${passes} 項通過）` : `\n全部通過（${passes} 項）`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
