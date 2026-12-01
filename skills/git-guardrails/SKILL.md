---
name: git-guardrails
description: "되돌릴 수 없는 git 명령(reset --hard, clean -f, branch -D, checkout ., restore .)과 운영 브랜치(main·main-web) 삭제·운영 브랜치 head PR 을 훅으로 막는 안전장치 설치 가이드. 프로젝트에 git 안전 훅을 설치하거나, 운영 브랜치가 머지 때 지워지는 사고를 막을 때 사용. 일반 git push는 차단 대상이 아니다."
---

# Git 위험 명령어 하드블록 (opt-in)

> 원본: [mattpocock/skills — git-guardrails-claude-code](https://github.com/mattpocock/skills/tree/main/skills/misc/git-guardrails-claude-code)를 이 팀 상황에 맞게 축소.
> **원본과의 차이**: `git push`/`push --force`는 차단 목록에서 제외했다. 각 프로젝트 `.claude/settings.json`의
> "ask" 권한으로 이미 매번 확인받고 있고, push는 정상 업무에서 수시로 필요한 명령이라 하드블록하면
> 정상 워크플로우가 막힌다. 여기서 막는 건 **정상 업무에서 쓸 일이 거의 없고 되돌릴 수 없는** 명령어만이다.

## 뭐가 다른가 — "ask" 권한과의 차이

지금도 `.claude/settings.json`의 `permissions.ask`에 `git reset --hard`, `git clean` 등이 들어있는 프로젝트가 많다.
하지만 "ask"는 **사람이 확인 버튼을 잘못 누르면 그대로 실행된다.** 이 훅은 Bash 도구 실행 자체를 가로채서
패턴에 걸리면 **확인 절차 없이 무조건 거부**한다 — 실수로 승인하는 경로 자체를 없앤다.

## 차단 대상

- `git reset --hard`
- `git clean -f` / `git clean -fd`
- `git branch -D`
- `git checkout .` / `git restore .`

(`git push`, `git push --force`는 의도적으로 제외 — 위 설명 참조)

## 설치 방법

프로젝트별로 opt-in — 필요한 레포에만 설치한다.

1. `scripts/block-dangerous-git.sh`를 그 레포의 `.claude/hooks/block-dangerous-git.sh`로 복사
2. 실행 권한 부여: `chmod +x .claude/hooks/block-dangerous-git.sh`
3. 그 레포의 `.claude/settings.json`에 아래 추가 (기존 `hooks.PreToolUse`가 있으면 배열에 병합):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/block-dangerous-git.sh"
          }
        ]
      }
    ]
  }
}
```

4. 검증:
   ```bash
   echo '{"tool_input":{"command":"git reset --hard"}}' | .claude/hooks/block-dangerous-git.sh
   ```
   종료 코드 2, stderr에 `BLOCKED: ...` 메시지가 나오면 정상.

> 주의: 이 스크립트는 `jq` 가 필요하다. Windows Git Bash 에는 기본으로 없어서, 없으면 명령을 못 읽고 아무것도 막지 못한다.

## 운영 브랜치 삭제 방지 (2026-12-01 — 머신마다 설치, 권장)

**왜**: 무료 요금제 비공개 레포는 브랜치 보호·규칙 세트를 쓸 수 없다(API 403 「Upgrade to GitHub Pro」). 그런데 레포 설정
「머지 시 head 브랜치 자동 삭제」(`delete_branch_on_merge`)가 켜져 있으면, **운영 브랜치를 head 로 연 PR(역머지 등)을 머지하는 순간
운영 브랜치가 지워진다** — `--delete-branch` 옵션을 안 줘도 그렇다(2026-12-01 asp `main`·mobile `main-web` 연속 삭제).
서버에서 막을 수단이 없으니 에이전트 명령 단계에서 막는다.

`scripts/protect-release-branches.sh` 가 막는 것(확인 없이 거부):

| 명령 | 예 |
|------|-----|
| 운영 브랜치를 head 로 PR 생성 | `gh pr create -B dev -H main`, `--head=owner:main-web` |
| 운영 브랜치 삭제 push | `git push origin --delete main`, `-d main-web`, `:main`, `:refs/heads/main` |
| 운영 브랜치 ref 삭제 API | `gh api -X DELETE repos/…/git/refs/heads/main` |

`jq` 가 없으면 입력 JSON 원문을 그대로 검사하므로 Windows 에서도 동작한다. 운영 브랜치 이름은 `main`·`main-web`·`master`
(`feat/main-thing`·`main2` 등은 통과).

**못 막는 것** — 규칙(workflow 스킬 「핫픽스」 역머지 절)으로 막는다:
- 운영 브랜치를 체크아웃한 채 `-H` 없이 `gh pr create`(현재 브랜치가 head 가 된다)
- GitHub 웹 화면에서 사람이 직접 연 PR

**역머지 올바른 방법**: `git push origin origin/main:refs/heads/sync/main-to-dev-<MMDD>` → 그 브랜치에서 dev 로 PR → merge commit 으로 머지 →
`git ls-remote origin main` 으로 남아 있는지 확인.

**설치(사용자 스코프 — 이 머신의 모든 레포·세션에 적용)**: 위 기본 차단 목록과 달리 정상 업무를 막지 않으므로 전역에 건다.

1. 스크립트를 동기화 대상이 아닌 고정 위치로 복사(`sync-agent-skills.sh` 는 `~/.claude/skills` 를 통째로 갈아끼우므로 그 안을 직접 가리키지 않는다):
   ```bash
   mkdir -p ~/.claude/hooks
   cp skills/git-guardrails/scripts/protect-release-branches.sh ~/.claude/hooks/
   ```
2. `~/.claude/settings.json` 의 `hooks.PreToolUse` 에 추가(기존 배열이 있으면 병합):
   ```json
   { "matcher": "Bash", "hooks": [ { "type": "command", "command": "bash \"$HOME/.claude/hooks/protect-release-branches.sh\"" } ] }
   ```
3. 검증 — 차단은 종료 코드 2, 통과는 0:
   ```bash
   echo '{"tool_input":{"command":"gh pr create -B dev -H main"}}' | bash ~/.claude/hooks/protect-release-branches.sh; echo $?   # 2
   echo '{"tool_input":{"command":"gh pr create -B dev -H sync/main-to-dev-1201"}}' | bash ~/.claude/hooks/protect-release-branches.sh; echo $?   # 0
   ```
4. 스크립트를 고치면 1번 복사를 다시 한다.