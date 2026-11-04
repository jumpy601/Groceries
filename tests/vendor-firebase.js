// 把 Firebase SDK（compat 版）複製到 vendor/firebase/，網站直接從自己的網址載入
// 用法：npm install 之後 npm run vendor；升級 SDK 時改 package.json 的 firebase 版本再跑一次
const fs = require('fs');
const path = require('path');
const src = path.resolve(__dirname, '../node_modules/firebase');
const dst = path.resolve(__dirname, '../vendor/firebase');
const ver = require(path.join(src, 'package.json')).version;
fs.mkdirSync(dst, { recursive: true });
['app', 'auth', 'firestore'].forEach(n => {
  const f = 'firebase-' + n + '-compat.js';
  const code = fs.readFileSync(path.join(src, f), 'utf8').replace(/\n\/\/# sourceMappingURL=.*$/m, '');
  fs.writeFileSync(path.join(dst, f), code);
  console.log(f, (code.length / 1024).toFixed(0) + ' KB');
});
fs.writeFileSync(path.join(dst, 'VERSION'), ver + '\n');
console.log('firebase ' + ver);
