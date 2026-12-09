// ChatGPT 웹에서 그림 1회 생성 → 저장.
//   새 대화(+시트 첨부): node generate.mjs --out <x.png> --prompt <p.txt> --attach <sheet.png> [--attach …]
//   기존 대화에 이어서:  node generate.mjs --url <대화 URL> --out <x.png> --prompt <p.txt> [--attach …]
// 출력: SAVED <파일> / CHAT <대화 URL> (기록해 둘 것). 실패 시 종료 코드 1, 같은 이름 _FAIL.png 캡처.
// WARN 이 나오면(기존 저장본과 바이트 동일·프롬프트 불일치) 그림을 열어 확인하기 전까지 쓰지 말 것.
import fs from 'node:fs';
import { acquireLock, connect, parseArgs, attach, typeAndSend, turnSnapshot, isBusy, waitForNewTurnImages, saveAll } from './lib.mjs';

const a = parseArgs(process.argv.slice(2));
if (!a.out || !a.prompt) { console.error('사용: node generate.mjs [--url <대화>] --out <x.png> --prompt <p.txt> [--attach <파일> …]'); process.exit(2); }
if (!fs.existsSync(a.prompt)) { console.error('FAIL --prompt 는 프롬프트 글이 아니라 프롬프트 파일 경로입니다:', String(a.prompt).slice(0, 60)); process.exit(2); }
const prompt = fs.readFileSync(a.prompt, 'utf8');
const failShot = a.out.replace(/\.\w+$/, '') + '_FAIL.png';

acquireLock();
const { p } = await connect();
await p.bringToFront();

if (a.url) {
  // 이어서 생성 — 같은 대화가 아니면 이동. 이전 답이 아직 생성 중이면 보내지 않는다.
  if (!p.url().startsWith(a.url)) { await p.goto(a.url); await p.waitForTimeout(8000); }
} else {
  if (!a.attach.length) console.log('WARN 새 대화인데 첨부가 없습니다 — 캐릭터 시트 없이 생성하면 캐릭터가 달라집니다.');
  // 새 대화 화면이 확실히 뜰 때까지(주소에 /c/ 없음 + 턴 0개) 기다린다.
  // 이전 대화 화면이 남은 채로 보내면 그 대화의 옛 그림을 새 그림으로 저장한다(2026-12-08 두 번 발생).
  await p.goto('https://chatgpt.com/');
  let fresh = false;
  for (let i = 0; i < 20 && !fresh; i++) {
    await p.waitForTimeout(1000);
    fresh = !/\/c\//.test(p.url()) && (await turnSnapshot(p)).count === 0;
  }
  if (!fresh) { await p.screenshot({ path: failShot }); console.error('FAIL 새 대화 화면이 뜨지 않아 보내지 않았습니다', p.url(), failShot); process.exit(1); }
}
const prevUrl = p.url();
const before = await turnSnapshot(p);
if (await isBusy(p, before)) { console.error('FAIL 이 대화는 아직 생성 중입니다 — 끝난 뒤 다시 실행하세요.'); process.exit(1); }

await attach(p, a.attach, failShot);
await typeAndSend(p, prompt);

// 새 대화는 보낸 뒤 주소가 새 /c/<id> 로 바뀌어야 한다 — 안 바뀌면 다른 대화 화면을 보고 있는 것.
if (!a.url) {
  let moved = false;
  for (let i = 0; i < 60 && !moved; i++) { await p.waitForTimeout(1000); moved = /\/c\/[\w-]+/.test(p.url()) && p.url() !== prevUrl; }
  if (!moved) { await p.screenshot({ path: failShot }); console.error('FAIL 보낸 뒤 새 대화 주소가 생기지 않았습니다', p.url(), failShot); process.exit(1); }
  console.log('CHAT', p.url(), '(새 대화)');
}

// 사용자 글 대조용 첫머리(첫 줄 앞 20자) — 맞지 않는 턴의 그림은 받지 않는다(lib 에서 계속 기다림).
const head = prompt.trim().split(/\r?\n/)[0].slice(0, 20);
const r = await waitForNewTurnImages(p, before, head);
if (!r.srcs.length) {
  await p.screenshot({ path: failShot });
  console.error('FAIL 새 턴에서 생성 그림을 찾지 못했습니다', failShot, p.url(), r.last ? `(turn=${r.last.lastKey} state=${r.last.lastState})` : '');
  process.exit(1);
}
if (!r.headOk) console.log('WARN 마지막 턴의 사용자 글에 프롬프트 첫머리가 없습니다 — 다른 대화·다른 턴일 수 있으니 화면을 확인할 것');
if (r.srcs.length > 1) console.log(`NOTE 그림 ${r.srcs.length}장(여러 안) — 사용자에게 고르게 할 것`);
const { warn } = await saveAll(p, r.srcs, a.out);
console.log('CHAT', p.url(), `${r.secs}s`, `turn=${r.turnKey ?? '-'}`);
process.exit(warn || !r.headOk ? 4 : 0);
