// 흰 배경 그림 → 투명 정사각 webp(스티커·아이콘 등). 브라우저 캔버스로 처리 — 별도 이미지 도구 불필요.
//   node to-sticker.mjs <출력 폴더> <파일…> [--size 512] [--pad 12] [--th 232] [--keep-bg] [--q 0.85]
// - 가장자리에서 이어진 밝은 픽셀(R·G·B 모두 > th)만 투명으로 뺀다 → 눈 흰자처럼 선으로 둘러싸인 흰 면은 남는다.
//   흰 옷·소품처럼 흰 부분이 외곽선 없이 배경에 닿으면 같이 지워지니 결과를 반드시 열어 볼 것(그럴 땐 --th 를 올림).
// - 투명 경계의 밝은 테두리(흰 띠)는 밝기에 비례해 반투명으로 다듬는다.
// - 그림 영역만 잘라 정사각 가운데에 pad 여백으로 맞춘다.
// - 크기 기본 512. 프로젝트 규격이 다르면 --size 로(규격은 각 프로젝트 스킬에 적혀 있다).
// - --keep-bg: 이미 투명한 PNG 이거나 배경을 지우지 않을 때.
// 출력 파일명은 원본 이름 그대로 .webp. 업로드·배포는 사용자 확인 뒤 따로.
import fs from 'node:fs';
import path from 'node:path';
import { chromium, parseArgs } from './lib.mjs';

const a = parseArgs(process.argv.slice(2));
const [outDir, ...files] = a._;
if (!outDir || !files.length) { console.error('사용: node to-sticker.mjs <출력 폴더> <파일…> [--size 512] [--pad 12] [--th 232] [--keep-bg] [--q 0.85]'); process.exit(2); }
const opt = { S: Number(a.size || 512), pad: Number(a.pad ?? 12), th: Number(a.th || 232), keepBg: !!a['keep-bg'], q: Number(a.q || 0.85) };
fs.mkdirSync(outDir, { recursive: true });
const b = await chromium.launch(); const pg = await b.newPage();
for (const f of files) {
  const ext = path.extname(f).toLowerCase(); const m = ext === '.webp' ? 'webp' : ext.startsWith('.jp') ? 'jpeg' : 'png';
  const url = `data:image/${m};base64,${fs.readFileSync(f).toString('base64')}`;
  const res = await pg.evaluate(async ({ url, o }) => {
    const img = new Image(); img.src = url; await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    const a = document.createElement('canvas'); a.width = w; a.height = h;
    const g = a.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h); const p = d.data;
    let removed = 0;
    if (!o.keepBg) {
      const bg = new Uint8Array(w * h), st = [];
      const light = (i) => p[i * 4] > o.th && p[i * 4 + 1] > o.th && p[i * 4 + 2] > o.th;
      for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x);
      for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
      while (st.length) {
        const i = st.pop(); if (bg[i] || !light(i)) continue; bg[i] = 1; p[i * 4 + 3] = 0; removed++;
        const x = i % w, y = (i / w) | 0;
        if (x > 0) st.push(i - 1); if (x < w - 1) st.push(i + 1); if (y > 0) st.push(i - w); if (y < h - 1) st.push(i + w);
      }
      // 경계 다듬기: 배경과 맞닿은 밝은 픽셀은 밝을수록 투명하게(흰 띠 제거)
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x; if (bg[i]) continue;
        if (!(bg[i - 1] || bg[i + 1] || bg[i - w] || bg[i + w])) continue;
        const mn = Math.min(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]);
        if (mn > 180) p[i * 4 + 3] = Math.round(255 * Math.max(0, (255 - mn) / 75));
      }
      g.putImageData(d, 0, 0);
    }
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (p[(y * w + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return { err: '그림이 전부 지워졌습니다(--th 확인)' };
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const c = document.createElement('canvas'); c.width = c.height = o.S;
    const k = Math.min((o.S - o.pad * 2) / bw, (o.S - o.pad * 2) / bh);
    const cg = c.getContext('2d'); cg.imageSmoothingQuality = 'high';
    cg.drawImage(a, x0, y0, bw, bh, (o.S - bw * k) / 2, (o.S - bh * k) / 2, bw * k, bh * k);
    return { data: c.toDataURL('image/webp', o.q), removedPct: Math.round((removed / (w * h)) * 100) };
  }, { url, o: opt });
  if (res.err) { console.log('FAIL', f, res.err); continue; }
  const out = path.join(outDir, path.basename(f, path.extname(f)) + '.webp');
  fs.writeFileSync(out, Buffer.from(res.data.split(',')[1], 'base64'));
  console.log('OK', out, `배경 ${res.removedPct}% 제거`);
}
await b.close();
