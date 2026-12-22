// 대화 URL 의 생성 그림을 위에서부터 차례로 전부 저장(되살리기·백업용).
//   node savefrom.mjs <대화 URL> <출력 접두어>   → <접두어>_01.png … + <접두어>_manifest.json
// 턴이 가상 스크롤이라 화면 근처만 DOM 에 있다 → 맨 위로 올린 뒤 조금씩 내리며 보이는 턴의 그림을 그때그때 받는다.
// manifest 에 턴 키와 그 턴의 사용자 글 첫머리를 남긴다 — 어느 요청의 그림인지 파일명만으로는 모른다.
import fs from 'node:fs';
import path from 'node:path';
import { acquireLock, connect, fetchBytes, GEN_ALT, MIN_W } from './lib.mjs';

const [url, pre] = process.argv.slice(2);
if (!url || !pre) { console.error('사용: node savefrom.mjs <대화 URL> <출력 접두어>'); process.exit(2); }
fs.mkdirSync(path.dirname(path.resolve(pre)), { recursive: true });

acquireLock();
const { p } = await connect();
await p.bringToFront();
if (!p.url().startsWith(url)) { await p.goto(url); await p.waitForTimeout(8000); }

const HOST = '[data-mcp-app-scroll-host], [role="region"][aria-label="대화"]';
const scrollTo = (y) => p.evaluate(({ sel, y }) => { const h = document.querySelector(sel); if (!h) return null; h.scrollTop = y; return { top: h.scrollTop, max: h.scrollHeight - h.clientHeight, step: h.clientHeight * 0.7 }; }, { sel: HOST, y });

const seen = new Set(); const manifest = []; let k = 0;
let pos = await scrollTo(0);
if (!pos) { console.error('FAIL 대화 스크롤 영역을 찾지 못했습니다(DOM 변경?)'); process.exit(1); }
for (let guard = 0; guard < 400; guard++) {
  await p.waitForTimeout(1800);
  const turns = await p.evaluate(({ alt, minW }) => [...document.querySelectorAll('[data-turn-key]')].map((t) => ({
    key: t.getAttribute('data-turn-key'),
    user: (t.querySelector('[data-user-message-bubble]')?.innerText || '').slice(0, 80),
    srcs: [...new Set([...t.querySelectorAll('img')].filter((i) => (i.alt || '').startsWith(alt) && i.complete && i.naturalWidth >= minW).map((i) => i.currentSrc || i.src))],
  })), { alt: GEN_ALT, minW: MIN_W });
  for (const t of turns) {
    t.srcs.forEach((s, idx) => {
      const id = `${t.key}#${idx}`; if (seen.has(id)) return; seen.add(id);
      manifest.push({ id, key: t.key, idx, user: t.user, src: s });
    });
  }
  // 받는 건 보이는 동안에(가상 스크롤로 빠지면 blob 이 풀릴 수 있음)
  for (const m of manifest.filter((x) => !('file' in x))) {
    try {
      const buf = await fetchBytes(p, m.src);
      m.file = `${pre}_${String(++k).padStart(2, '0')}.png`; fs.writeFileSync(m.file, buf);
      console.log('saved', m.file, buf.length, m.user.slice(0, 30));
    } catch { m.file = null; console.log('WARN 받지 못함', m.id); }
    delete m.src;
  }
  if (pos.top >= pos.max - 2) break;
  pos = await scrollTo(pos.top + pos.step);
}
fs.writeFileSync(`${pre}_manifest.json`, JSON.stringify(manifest, null, 1));
await p.screenshot({ path: `${pre}_page.png` });
console.log('done', k, 'images', `${pre}_manifest.json`);
process.exit(0);
