// 원본과 채팅 크기(기본 120px·72px) 축소본을 한 장에 — 작게 봐도 캐릭터·표정이 읽히는지 검수용.
//   node compare-sizes.mjs <out.png> <파일>[@x0,x1,y0,y1] …  [--sizes 120,72]
// @자르기 비율(0~1)은 캐릭터 시트에서 정면 전신 패널만 잘라 볼 때 쓴다(예: @0.6,0.785,0.12,0.86). 스티커는 생략.
// 축소본은 흰 바탕·연회색 바탕 두 칸에 그린다(채팅 말풍선 밖·안).
import fs from 'node:fs';
import path from 'node:path';
import { chromium, parseArgs } from './lib.mjs';

const a = parseArgs(process.argv.slice(2));
const [out, ...specs] = a._;
if (!out || !specs.length) { console.error('사용: node compare-sizes.mjs <out.png> <파일>[@x0,x1,y0,y1] … [--sizes 120,72]'); process.exit(2); }
const sizes = String(a.sizes || '120,72').split(',').map(Number);
const items = specs.map((s) => {
  const [file, crop] = s.split('@');
  const ext = path.extname(file).toLowerCase(); const m = ext === '.webp' ? 'webp' : ext.startsWith('.jp') ? 'jpeg' : 'png';
  return { name: path.basename(file, ext), src: `data:image/${m};base64,${fs.readFileSync(file).toString('base64')}`, crop: crop ? crop.split(',').map(Number) : [0, 1, 0, 1] };
});
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1500, height: 900 } });
await pg.setContent('<body style="margin:0;padding:16px;background:#fff;font:14px sans-serif"></body>');
await pg.evaluate(async ({ items, sizes }) => {
  const big = document.createElement('div'); big.style.cssText = `display:grid;grid-template-columns:repeat(${Math.min(items.length, 4)},1fr);gap:12px`;
  const small = document.createElement('div'); small.style.cssText = 'display:flex;flex-wrap:wrap;gap:24px;margin-top:20px;align-items:flex-end';
  for (const it of items) {
    const img = new Image(); img.src = it.src; await img.decode();
    const c = document.createElement('div'); c.innerHTML = `<b>${it.name}</b>`; img.style.cssText = 'width:100%;background:#eef2f3'; c.appendChild(img); big.appendChild(c);
    const [x0, x1, y0, y1] = it.crop; const sw = (x1 - x0) * img.naturalWidth, sh = (y1 - y0) * img.naturalHeight;
    for (const bg of ['#ffffff', '#f1f3f4']) for (const size of sizes) {
      const cv = document.createElement('canvas'); const k = size / Math.max(sw, sh); cv.width = sw * k; cv.height = sh * k;
      cv.getContext('2d').drawImage(img, x0 * img.naturalWidth, y0 * img.naturalHeight, sw, sh, 0, 0, cv.width, cv.height);
      const w = document.createElement('div'); w.style.cssText = `text-align:center;background:${bg};padding:8px;border-radius:8px`;
      w.appendChild(cv); w.insertAdjacentHTML('beforeend', `<div style="font-size:11px">${it.name} ${size}px</div>`); small.appendChild(w);
    }
  }
  document.body.append(big, Object.assign(document.createElement('p'), { textContent: `채팅 크기 비교(${sizes.join('px·')}px, 흰·회색 바탕)` }), small);
}, { items, sizes });
await pg.screenshot({ path: out, fullPage: true }); await b.close(); console.log(out);
