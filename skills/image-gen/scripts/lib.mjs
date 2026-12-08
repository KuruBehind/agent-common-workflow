// 채팅형 이미지 생성 에이전트(지금은 ChatGPT 웹, 실제 Chrome CDP) 공통 함수. 다른 스크립트가 import 해서 쓴다.
// DOM 은 2026-12-07 실제 화면(한국어 UI)에서 확인한 값 — ChatGPT 가 화면을 바꾸면 여기만 고친다.
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// playwright 위치: 환경변수 PLAYWRIGHT_DIR(node_modules 를 가진 폴더) → 실행한 폴더(워크스페이스 루트) 순.
function loadPlaywright() {
  const bases = [process.env.PLAYWRIGHT_DIR, process.cwd()].filter(Boolean).map((d) => path.resolve(d) + '/');
  for (const base of bases) {
    try { return createRequire(base)('playwright'); } catch { /* 다음 후보 */ }
  }
  throw new Error(`playwright 를 찾지 못했습니다(찾은 곳: ${bases.join(', ')}) — playwright 가 설치된 워크스페이스 루트에서 실행하거나 PLAYWRIGHT_DIR 를 지정하세요.`);
}
export const { chromium } = loadPlaywright();

// CDP 포트는 IMAGE_GEN_CDP_PORT 로 바꿀 수 있다(기본 9250 — e2e-qa 의 9243 과 겹치지 않게).
export const CDP = `http://127.0.0.1:${process.env.IMAGE_GEN_CDP_PORT || 9250}`;
export const SEL = {
  editor: 'form [contenteditable=true] >> visible=true',
  send: 'form button[aria-label="보내기"] >> visible=true', // 숨은 복제 버튼이 있어 visible 필수
  file: 'form input[type=file][accept="image/*"][multiple]', // .last()
  attached: 'form button[aria-label$="제거"] >> visible=true', // 첨부 미리보기의 「… 제거」
  stop: 'button[data-testid="stop-button"], button[aria-label*="중지"], button:has-text("중지")',
};
export const GEN_ALT = '생성된 이미지';
export const MIN_W = 900;

/** 인자 파싱: --key value / --flag / 나머지는 위치 인자. --attach 는 여러 번 가능. */
export function parseArgs(argv) {
  const o = { _: [], attach: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const k = a.slice(2); const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) { o[k] = true; continue; }
    if (k === 'attach') o.attach.push(v); else o[k] = v;
    i++;
  }
  return o;
}

/**
 * 한 탭을 여러 작업이 동시에 쓰면 다른 대화에 프롬프트가 섞인다 → 잠금 파일로 순차 실행을 강제.
 * 살아 있는 다른 프로세스가 잡고 있으면 바로 실패한다(대기 큐 금지).
 */
export function acquireLock() {
  const lock = path.join(os.tmpdir(), 'claude', 'chatgpt-image.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  try {
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
  } catch {
    const pid = Number(fs.readFileSync(lock, 'utf8')) || 0;
    let alive = false;
    try { if (pid) { process.kill(pid, 0); alive = true; } } catch { /* 죽은 프로세스 */ }
    if (alive) { console.error(`FAIL 다른 생성 작업(pid ${pid})이 ChatGPT 탭을 쓰는 중 — 끝난 뒤 다시 실행하세요.`); process.exit(3); }
    fs.writeFileSync(lock, String(process.pid));
  }
  const release = () => { try { if (fs.readFileSync(lock, 'utf8') === String(process.pid)) fs.unlinkSync(lock); } catch { /* 없음 */ } };
  process.on('exit', release);
  return release;
}

/** CDP 포트(기본 9250)의 진짜 Chrome 에 붙어 chatgpt 탭을 돌려준다. 새 탭·새 창은 만들지 않는다. */
export async function connect() {
  let b;
  try { b = await chromium.connectOverCDP(CDP); } catch {
    console.error(`FAIL ${CDP} 브라우저가 없습니다 — image-gen SKILL.md 「1. 브라우저」대로 Chrome 을 먼저 띄우세요.`); process.exit(1);
  }
  const p = b.contexts()[0]?.pages().find((x) => /chatgpt\.com/.test(x.url()));
  if (!p) { console.error('FAIL chatgpt.com 탭이 없습니다.'); process.exit(1); }
  return { b, p };
}

/**
 * 화면의 대화 턴 목록 정보. 턴 1개 = 사용자 메시지 + 그 답(2026-12 DOM: [data-turn-key]).
 * 옛 DOM 대비로 [data-message-author-role=assistant] → article 순으로 물러선다.
 * 턴은 가상 스크롤이라 화면 근처 것만 DOM 에 있다 — 「보내기 전에 없던 src」 비교가 틀리는 이유.
 */
export async function turnSnapshot(p) {
  return p.evaluate(({ alt, minW }) => {
    let mode = 'turn-key'; let list = [...document.querySelectorAll('[data-turn-key]')];
    if (!list.length) { mode = 'author-role'; list = [...document.querySelectorAll('[data-message-author-role="assistant"]')]; }
    if (!list.length) { mode = 'article'; list = [...document.querySelectorAll('article')]; }
    const last = list.at(-1) ?? null;
    const imgs = last ? [...new Set([...last.querySelectorAll('img')]
      .filter((i) => (i.alt || '').startsWith(alt) && i.complete && i.naturalWidth >= minW)
      .map((i) => i.currentSrc || i.src))] : [];
    return {
      mode, count: list.length,
      keys: list.map((t) => t.getAttribute('data-turn-key')).filter(Boolean),
      lastKey: last?.getAttribute('data-turn-key') ?? null,
      lastState: last?.querySelector('[data-talvt-turn-state]')?.getAttribute('data-talvt-turn-state') ?? null,
      lastText: last ? last.innerText.slice(0, 4000) : '',
      imgs,
    };
  }, { alt: GEN_ALT, minW: MIN_W });
}

export async function isBusy(p, snap) {
  // 쉬는 중에도 숨은 「중지」 버튼이 DOM 에 남아 있다(2026-12-08 실측) — 보이는 것만 센다.
  const stop = await p.locator(`${SEL.stop} >> visible=true`).count().catch(() => 0);
  return stop > 0 || (snap.lastState != null && snap.lastState !== 'complete');
}

/** 첨부 → 미리보기 수 확인. 모자라면 보내지 않고 실패(시트 없이 보내면 캐릭터가 딴판이 된다 — 실제 사고). */
export async function attach(p, files, failShot) {
  if (!files.length) return;
  for (const f of files) if (!fs.existsSync(f)) { console.error('FAIL 첨부 파일 없음', f); process.exit(1); }
  const before = await p.locator(SEL.attached).count();
  await p.locator(SEL.file).last().setInputFiles(files);
  for (let i = 0; i < 30; i++) {
    await p.waitForTimeout(1000);
    if ((await p.locator(SEL.attached).count()) - before >= files.length) { await p.waitForTimeout(2000); return; }
  }
  await p.screenshot({ path: failShot });
  console.error('FAIL 첨부가 붙지 않아 보내지 않았습니다', failShot); process.exit(1);
}

/** 프롬프트 입력(줄바꿈 = Shift+Enter) → 입력 확인 → 보내기. */
export async function typeAndSend(p, prompt) {
  const ed = p.locator(SEL.editor).first();
  await ed.click();
  const pre = (await ed.innerText()).trim();
  if (pre) { console.error('FAIL 입력창에 이미 글이 있습니다(다른 작업이 쓰는 중일 수 있음):', pre.slice(0, 60)); process.exit(1); }
  const lines = prompt.trim().split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]) await p.keyboard.insertText(lines[i]);
    if (i < lines.length - 1) await p.keyboard.press('Shift+Enter');
  }
  await p.waitForTimeout(1500);
  const send = p.locator(SEL.send).first();
  for (let i = 0; i < 60 && !(await send.isEnabled().catch(() => false)); i++) await p.waitForTimeout(1000);
  await send.click();
}

/**
 * 보낸 뒤 「새로 생긴 마지막 턴」 안의 생성 그림만 기다린다.
 * - 마지막 턴이 보내기 전 목록에 없던 키여야 하고(옛 턴 지연 로딩 오인 방지), 사용자 글에 프롬프트 첫머리가 있어야 한다.
 * - 생성 중 표시(중지 버튼·턴 상태 ≠ complete)가 사라지고, 같은 그림 목록이 연속 2회 보여야 끝으로 본다.
 */
export async function waitForNewTurnImages(p, before, promptHead, { timeoutMs = 8 * 60e3 } = {}) {
  const t0 = Date.now(); let sawBusy = false, stable = 0, sig = '', last = null;
  while (Date.now() - t0 < timeoutMs) {
    await p.waitForTimeout(4000);
    const s = await turnSnapshot(p); last = s;
    const isNew = s.mode === 'turn-key' ? (s.lastKey && !before.keys.includes(s.lastKey)) : s.count > before.count;
    const busy = await isBusy(p, s);
    if (busy) sawBusy = true;
    if (!isNew || busy || !s.imgs.length) { stable = 0; continue; }
    const now = s.imgs.join('|');
    if (now === sig) stable++; else { sig = now; stable = 1; }
    // 생성 중 표시를 못 봤으면(아주 빠른 응답) 한 번 더 확인
    if (stable >= (sawBusy ? 2 : 3)) {
      const headOk = !promptHead || s.lastText.replace(/\s+/g, '').includes(promptHead.replace(/\s+/g, ''));
      // 프롬프트 첫머리가 없는 턴 = 다른 대화·옛 턴. 그 그림은 받지 않고 계속 기다린다(시간 초과 시 실패).
      if (!headOk) { stable = 0; sig = ''; continue; }
      return { srcs: s.imgs, turnKey: s.lastKey, headOk, secs: Math.round((Date.now() - t0) / 1000) };
    }
  }
  return { srcs: [], last };
}

export async function fetchBytes(p, src) {
  const arr = await p.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), src);
  return Buffer.from(arr);
}

export const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** 같은 폴더의 기존 그림과 바이트가 같으면 경고 목록을 돌려준다(옛 그림을 잘못 저장한 신호). */
export function duplicatesIn(dir, buf, self) {
  const h = sha(buf); const dup = [];
  for (const f of fs.readdirSync(dir)) {
    const fp = path.join(dir, f);
    if (path.resolve(fp) === path.resolve(self) || !/\.(png|jpe?g|webp)$/i.test(f)) continue;
    try { if (sha(fs.readFileSync(fp)) === h) dup.push(f); } catch { /* 무시 */ }
  }
  return dup;
}

/** 생성 그림 저장. 여러 장(2안)이면 name_1.png, name_2.png … 로 저장하고 사용자에게 고르게 한다. */
export async function saveAll(p, srcs, out) {
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  const ext = path.extname(out) || '.png'; const base = out.slice(0, out.length - ext.length);
  const saved = []; let warn = false;
  for (let i = 0; i < srcs.length; i++) {
    const file = srcs.length === 1 ? out : `${base}_${i + 1}${ext}`;
    const buf = await fetchBytes(p, srcs[i]);
    fs.writeFileSync(file, buf);
    const dup = duplicatesIn(path.dirname(path.resolve(file)), buf, file);
    if (dup.length) { warn = true; console.log(`WARN ${file} 가 기존 파일과 바이트 동일: ${dup.join(', ')} — 옛 그림을 저장했을 수 있음. 화면에서 확인할 것`); }
    saved.push(file); console.log('SAVED', file, buf.length);
  }
  return { saved, warn };
}
