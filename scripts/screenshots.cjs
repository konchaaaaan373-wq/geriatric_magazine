// 画面確認用スクリーンショット（ローカルの静的サーバーに対して実行）
// 使い方：node scripts/screenshots.cjs <outDir> <path,path,...> <width> [baseUrl]
const { chromium } = require('playwright');
(async () => {
  const [out, list, width, base = 'http://127.0.0.1:4322'] = process.argv.slice(2);
  const w = Number(width);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1 });
  for (const path of list.split(',')) {
    await p.goto(base + path);
    await p.waitForTimeout(300);
    const ov = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const name = (path.replace(/\//g, '_').replace(/^_|_$/g, '') || 'home') + `-${w}.png`;
    await p.screenshot({ path: `${out}/${name}`, fullPage: true });
    console.log(name, 'overflow', ov);
  }
  await b.close();
})();
