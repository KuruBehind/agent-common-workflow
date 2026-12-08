// 그림 여러 장을 격자 대조표로(파일명 표시). node grid.mjs <out.png> <열 수> <파일…>
// 투명 그림도 보이게 바탕은 연한 회청색, 칸은 흰색.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from './lib.mjs';

const [out, cols, ...imgs] = process.argv.slice(2);
if (!out || !imgs.length) { console.error('사용: node grid.mjs <out.png> <열 수> <파일…>'); process.exit(2); }
const mime = (p) => ({ '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp' }[path.extname(p).toLowerCase()] || 'png');
const cells = imgs.map((p) => `<div style="background:#fff;border-radius:8px;padding:6px;text-align:center"><img src="data:image/${mime(p)};base64,${fs.readFileSync(p).toString('base64')}" style="width:200px;height:200px;object-fit:contain"><p style="margin:2px">${path.basename(p, path.extname(p))}</p></div>`).join('');
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: Number(cols) * 220 + 20, height: 400 } });
await pg.setContent(`<body style="margin:0;padding:10px;background:#e8eef0;font:16px sans-serif;display:grid;grid-template-columns:repeat(${cols},212px);gap:8px">${cells}</body>`);
await pg.screenshot({ path: out, fullPage: true }); await b.close(); console.log(out);
