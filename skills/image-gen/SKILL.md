---
name: image-gen
description: 채팅 에이전트(ChatGPT 웹 등)로 이미지를 생성할 때 사용 — 캐릭터·마스코트·일러스트·채팅 스티커·캐릭터 시트를 레퍼런스(시트) 첨부로 같은 캐릭터·그림체로 뽑는다. 실제 Chrome(CDP) 조작, 순차 실행, 대화 이어서 생성, 다듬기 요령, 축소 비교 검수, 배경 제거·webp 변환 스크립트를 담는다. 프로젝트별 캐릭터·레퍼런스·규격·계정은 각 프로젝트 스킬이 정한다.
---

# 채팅 에이전트로 이미지 생성

채팅형 이미지 생성 에이전트(지금은 **ChatGPT 웹**)를 실제 Chrome 으로 조작해 그림을 만든다. 이 스킬은 프로젝트와 무관한 절차·스크립트만 담는다.

> **먼저 프로젝트 스킬을 읽는다.** 캐릭터 고정 특징·레퍼런스(캐릭터 시트) 위치·결과물 규격(크기·경로)·대화 URL 기록 자리·쓸 계정은
> 각 프로젝트 스킬에 있다(예: kuru 는 `kuru-mascot`). 생성 계정은 **프로젝트 스킬이 정한 계정**만 쓴다 — 정해지지 않았으면 API 키·다른 서비스를 임의로 쓰지 말고 사용자에게 묻는다.

두 방식 중 사용자가 고른다.
- **기본**: 에이전트가 프롬프트(아래 템플릿)를 써 주고 사용자가 직접 생성 → 받은 그림의 검수·후처리는 에이전트.
- **위탁**: 에이전트가 아래 스크립트로 직접 조작. 자동 조작은 서비스 약관상 계정 제한 위험이 있음을 사용자가 알고 있어야 한다.

스크립트는 이 스킬 폴더 `scripts/` 에 있다(배포 뒤 `~/.claude/skills/image-gen/scripts`·`~/.agents/skills/image-gen/scripts`). playwright 는 **실행한 폴더**(playwright 가 설치된 워크스페이스 루트) 또는 환경변수 `PLAYWRIGHT_DIR` 의 `node_modules` 에서 찾는다.

```bash
cd <playwright 가 설치된 워크스페이스 루트>
G=~/.claude/skills/image-gen/scripts
```

## 1. 브라우저 (실제 Chrome, CDP 9250)

Playwright 내장 Chromium 은 Cloudflare 「사람인지 확인」이 무한 반복돼 못 쓴다. **진짜 Chrome** 을 전용 프로필로 따로 띄운다. 포트는 기본 9250(`IMAGE_GEN_CDP_PORT` 로 변경), e2e-qa 의 9243 과 나눈다.

```bash
curl -s http://127.0.0.1:9250/json/version >/dev/null && echo "이미 떠 있음 — 재사용"
# 없을 때만 (Windows Git Bash 예, Bash run_in_background 로)
"/c/Program Files/Google/Chrome/Application/chrome.exe" --remote-debugging-port=9250 \
  --user-data-dir="$LOCALAPPDATA\\Temp\\claude\\chrome-chatgpt-image" --no-first-run https://chatgpt.com/
```

- 로그인·Cloudflare 확인 체크는 **사용자에게 요청**한다. 에이전트가 체크박스를 누르지 않는다.
- Chrome 전체 종료 금지 — 사용자의 다른 Chrome 도 죽는다.
- 스크립트는 `connectOverCDP` 로 붙어 **chatgpt.com 탭 하나**를 쓴다. 다른 작업이 그 탭을 쓰는 중이면 보내기·페이지 이동을 하지 않는다(확인은 `evaluate` 로 읽기만).

## 2. 생성

### 순차 실행 원칙

탭이 하나라 작업은 **반드시 한 번에 하나씩**. 병렬 실행·대기 큐로 같은 탭을 동시에 쓰면 다른 대화에 프롬프트가 섞인다. `generate.mjs`·`savefrom.mjs` 는 잠금 파일(`<임시폴더>/claude/chatgpt-image.lock`)로 동시 실행을 막고, 다른 작업이 잡고 있으면 바로 실패한다(종료 코드 3).

### 레퍼런스 첨부·일관성 원칙

- 새 대화는 **항상 캐릭터 시트(레퍼런스)를 첨부**한다. 시트 없이 보내면 캐릭터가 딴판이 된다(실제 사고). 스크립트는 첨부 미리보기 수가 모자라면 보내지 않고 실패한다.
- **같은 캐릭터 연작**(스티커 세트 등)은 **한 대화에서 이어서**: 첫 장은 시트 첨부 새 대화, 이후는 그 대화 URL 로 이어서.
- **다른 캐릭터·다른 세트는 대화를 나눈다.** 대화 URL(스크립트 출력 `CHAT …`)을 프로젝트 스킬이 정한 자리에 기록한다.
- 대화가 길어져 그림체가 흐트러지면 시트를 다시 첨부해 이어서 요청하거나 새 대화로.

### 명령

```bash
# 새 대화 + 시트 첨부 (첫 장·시트 변형)
node $G/generate.mjs --out <스크래치>/st/a.png --prompt <스크래치>/prompts/a.txt --attach <시트.png> [--attach …]

# 같은 대화에 이어서
node $G/generate.mjs --url https://chatgpt.com/c/<id> --out <스크래치>/st/b.png --prompt <스크래치>/prompts/b.txt

# 대화의 생성 그림 전부 저장(되살리기) — <접두어>_NN.png + _manifest.json(턴별 요청 첫머리)
node $G/savefrom.mjs https://chatgpt.com/c/<id> <스크래치>/restore/set
```

출력 읽는 법:
- `SAVED <파일>` 저장됨, `CHAT <URL>` 기록할 대화 주소.
- `NOTE 그림 2장` — 여러 안을 줄 때가 있다. `name_1.png`·`name_2.png` 로 저장되니 **사용자에게 고르게** 한다.
- `WARN … 바이트 동일` (종료 코드 4) — 옛 그림을 잡았을 수 있다. 화면을 확인하기 전에는 쓰지 않는다.
- `FAIL 첨부가 붙지 않아 보내지 않았습니다` — 다시 실행.
- `FAIL 새 대화 화면이 뜨지 않아…` / `FAIL 보낸 뒤 새 대화 주소가 생기지 않았습니다` — 새 대화 경로에서 이전 대화 화면이 남은 경우. 화면을 보고 다시 실행(뒤쪽이면 이미 보낸 것이니 사이드바 최신 대화에서 `savefrom.mjs`).
- `--prompt` 에는 프롬프트 **파일 경로**를 준다(글을 직접 넣으면 바로 실패).

### 스크립트가 기대하는 DOM (ChatGPT 웹 한국어 UI, 2026-12-07 실측)

ChatGPT 가 화면을 바꾸면 `scripts/lib.mjs` 의 `SEL`·`GEN_ALT`·`turnSnapshot` 만 고친다. UI 언어가 다르면 aria-label·alt 문구(「보내기」「제거」「중지」「생성된 이미지」)를 맞춘다.

| 대상 | 셀렉터·판단 |
|------|------------|
| 입력창 | `form [contenteditable=true] >> visible=true` — 줄바꿈은 Shift+Enter, 글은 `keyboard.insertText` |
| 보내기 | `form button[aria-label="보내기"] >> visible=true` — 숨은 복제 버튼이 있어 visible 필수. 글을 넣어야 나타남 |
| 첨부 | `form input[type=file][accept="image/*"][multiple]` 의 `.last()` 에 `setInputFiles` |
| 첨부 확인 | `form button[aria-label$="제거"]` 수가 첨부 수만큼 늘었는지 |
| 대화 턴 | `[data-turn-key]` 1개 = 사용자 글 + 답. 상태는 안쪽 `[data-talvt-turn-state]`(`complete` = 끝). 역할은 안쪽 `h4[data-conversation-role]`(화면 읽기용 제목). `[data-message-author-role]`·`article` 은 지금 없음(옛 DOM 대비 물러서기용으로만 둠) |
| 생성 그림 | 턴 안 `[data-testid="generated-image-gallery"] img`, alt 가 「생성된 이미지」로 시작, `naturalWidth ≥ 900`(1254 정사각). src 는 blob: → 페이지 안 `fetch` 로 받음 |
| 생성 중 | `button[data-testid="stop-button"]` 또는 aria-label 「중지」, 혹은 턴 상태 ≠ `complete` |
| 스크롤 | `[data-mcp-app-scroll-host]`(= `[role=region][aria-label="대화"]`). 턴은 **가상 스크롤** — 화면 근처 턴만 DOM 에 있다 |

**옛 그림 오저장 사고(2026-12-07)**: 예전 스크립트는 「보내기 전에 없던 src」를 새 그림으로 봤다. 긴 대화에서는 위쪽 옛 턴이 가상 스크롤로 다시 그려지며 새 blob src 를 받아, 새 스티커 자리에 옛 그림(바이트 동일)이 저장됐다. 지금 `generate.mjs` 는
1. 보내기 전 턴 키 목록을 찍어 두고, **마지막 `[data-turn-key]` 가 그 목록에 없는 새 턴**일 때만,
2. 그 턴 **안의** 생성 그림만 대상으로,
3. 생성 중 표시가 사라지고 같은 그림 목록이 연속 2회(생성 중 표시를 못 봤으면 3회) 보일 때 저장하고,
4. 그 턴의 사용자 글에 프롬프트 첫머리가 **있을 때만** 받고(없으면 계속 기다리다 시간 초과로 실패), 저장본이 같은 폴더 기존 파일과 바이트가 같으면 경고한다.

**새 대화 오저장 사고(2026-12-08, 2회)**: 주소 없이(새 대화) 실행했는데 이전 대화 화면이 남아 있어, 그 대화의 옛 그림이 저장됐다(첫머리 불일치 WARN 은 떴지만 저장은 됨). 지금은 새 대화 경로에서 ① 이동 뒤 주소에 `/c/` 가 없고 턴이 0개인지 확인한 뒤에만 보내고, ② 보낸 뒤 주소가 새 `/c/<id>` 로 바뀌는지 확인하며, ③ 첫머리가 맞지 않는 턴의 그림은 받지 않는다.

## 3. 프롬프트

템플릿: `templates/sticker-first.txt`(시트 첨부 첫 장), `templates/sticker-next.txt`(이어서), `templates/charsheet-variant.txt`(차림 바꾼 시트). `{…}` 를 프로젝트 스킬의 캐릭터 특징으로 채워 스크래치패드에 저장해 쓴다.

공통으로 꼭 넣는 말:
- 「첨부 시트와 같은 캐릭터·그림체(진한 외곽선, 부드러운 음영 약간, 둥근 형태)」 — 그림체 표현은 시트에 맞춰
- 「설명 글 없이 바로 이미지를 만들어 주세요」 — 안 넣으면 프롬프트 설명만 돌려줄 때가 있다
- 스티커: 흰 단색 배경(나중에 지움), 전신 1명, 정사각형, 소품 1~2개, 글자는 지정한 문구만(없으면 「글자 없음」), 로고·워터마크 금지
- 시트: 중성 회색(#808080) 단색 배경, 4패널(정면 상반신·옆·정면 전신·후면), 라벨·색상표 없음
- 색은 hex 로 지정

### 다듬기 요령

- 고칠 점은 **두세 개만** 짚고 「그 밖의 모든 것은 방금 그림과 완전히 같게」를 붙인다.
- 단순화는 **「요소 몇 개만 빼기」** 로 요청한다(예: 「이마 줄무늬·소매 없음」). 「색 4가지·선 최소화」처럼 과하게 줄이면 그리다 만 그림이 된다.
- 자주 어긋나는 특징(눈 모양 등)은 이어서 요청할 때도 매번 한 줄로 다시 적는다.
- 원치 않는 장식(하트·반짝이 등)이 계속 붙으면 「○○ 없음」을 공통 규칙에 넣는다.

## 4. 검수 (보고 전 필수)

1. 저장한 그림을 **Read 로 직접 열어 본다** — 캐릭터(얼굴·색·옷)·그림체·글자·잘림·워터마크.
2. 실제 쓰일 크기로 축소 비교표를 만든다(채팅 스티커면 120px·72px — 작게 봐도 표정·뜻이 읽히는지):
   ```bash
   node $G/compare-sizes.mjs <스크래치>/cmp.png <a.png> <b.png> … [--sizes 120,72]
   node $G/compare-sizes.mjs <스크래치>/cmp.png <sheet.png>@0.6,0.785,0.12,0.86   # 시트는 정면 전신 패널만 잘라서(비율 x0,x1,y0,y1)
   node $G/grid.mjs <스크래치>/grid.png 4 <파일…>                                 # 여러 장 대조표
   ```
3. 비교표·대조표는 사용자에게 **보여 준다** — 원격에서도 보이게 Artifact 로 게시(`artifact-publishing` 스킬). 로컬 경로만 주지 않는다.
4. 여러 안이 나온 장·마음에 안 드는 장은 사용자가 고르거나 다듬기를 지시한 뒤 진행.

## 5. 후처리 (투명 정사각 webp)

```bash
node $G/to-sticker.mjs <출력 폴더> <파일…> [--size 512] [--pad 12] [--th 232] [--q 0.85]
node $G/to-sticker.mjs <출력 폴더> <투명.png> --keep-bg      # 이미 투명하면 배경 제거 생략
```

- 별도 이미지 도구(ImageMagick·cwebp·Python) 없이 Playwright 의 브라우저 캔버스로 처리한다.
- 배경 제거는 **가장자리에서 이어진 흰색만** 지운다 → 외곽선 안의 흰 면(눈 등)은 남는다. 외곽선 없이 배경에 닿은 흰 부분은 같이 지워지니 결과를 열어 보고 필요하면 `--th` 를 올린다.
- 크기 기본 512 — 프로젝트 규격(프로젝트 스킬)에 맞춰 `--size`.
- 결과 webp 도 compare-sizes 로 한 번 더 확인한 뒤 사용자에게 보인다.

## 6. 업로드·배포

결과물 업로드(스토리지·공유 드라이브)와 배포는 **사용자 확인 뒤**. 같은 경로 덮어쓰기로 바로 운영에 반영되는 구조가 많으니, 이전 파일 백업과 대상 환경(dev/운영)을 확인한 뒤 진행한다. 위치·절차는 프로젝트 스킬.
