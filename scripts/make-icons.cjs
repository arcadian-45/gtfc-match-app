// 앱 아이콘 PNG를 만든다(아이콘 디자인을 바꿀 때만 실행). 사용: node scripts/make-icons.cjs
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const font = fs.readFileSync(path.join(__dirname, '../src/assets/fonts/PretendardVariable.woff2')).toString('base64');
const html = (size, pad) => `<!doctype html><style>
@font-face{font-family:P;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:45 920}
html,body{margin:0}
.i{width:${size}px;height:${size}px;background:#191f28;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:P}
.t{color:#fff;font-weight:800;font-size:${Math.round((size - pad * 2) * 0.5)}px;letter-spacing:-0.04em;line-height:1}
.b{width:${Math.round((size - pad * 2) * 0.5)}px;height:${Math.max(4, Math.round(size * 0.035))}px;background:#257de0;border-radius:99px;margin-top:${Math.round(size * 0.05)}px}
</style><div class="i"><div class="t">GT</div><div class="b"></div></div>`;

(async () => {
  const b = await chromium.launch();
  const out = path.join(__dirname, '../public/icons');
  for (const [name, size, pad] of [['icon-192.png', 192, 0], ['icon-512.png', 512, 0], ['maskable-512.png', 512, 80], ['apple-touch-icon.png', 180, 0]]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(html(size, pad));
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(out, name) });
    await p.close();
  }
  await b.close();
})();
