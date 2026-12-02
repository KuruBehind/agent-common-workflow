#!/bin/bash
# 운영 브랜치(main·main-web·master) 삭제 방지 훅 (2026-12-01)
#
# 무료 요금제 비공개 레포는 브랜치 보호·규칙 세트를 못 쓴다(API 403). 레포 설정 「머지 시 head 브랜치 자동 삭제」
# (delete_branch_on_merge)가 켜져 있으면, 운영 브랜치를 head 로 연 PR(역머지 등)을 머지하는 순간 운영 브랜치가 지워진다
# (2026-12-01 asp main·mobile main-web 연속 삭제). 그래서 에이전트의 Bash 명령 중
#   ① 운영 브랜치를 head 로 PR 을 여는 명령
#   ② 운영 브랜치를 지우는 push
#   ③ 운영 브랜치 ref 를 지우는 API 호출
# 을 확인 절차 없이 거부한다. 역머지는 임시 브랜치로:
#   git push origin origin/main:refs/heads/sync/main-to-dev-<MMDD>  →  그 브랜치에서 dev 로 PR
#
# 못 막는 것: 운영 브랜치를 체크아웃한 채 -H 없이 `gh pr create` 하는 경우(현재 브랜치가 head 가 됨),
# GitHub 웹 화면에서 직접 연 PR. 이 둘은 workflow 스킬의 역머지 규칙으로 막는다.

INPUT=$(cat)
# jq 가 없는 머신(Windows Git Bash 기본)도 있어서, 없으면 JSON 원문 그대로 검사한다(명령 문자열이 원문에 그대로 들어 있다)
if command -v jq >/dev/null 2>&1; then
  COMMAND=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty')
else
  COMMAND=$INPUT
fi

block() {
  echo "BLOCKED: $1 The user has prevented you from doing this." >&2
  exit 2
}

# 운영 브랜치 이름 뒤 경계 — feat/main-thing, main2 등 다른 이름과 구분
REL='(main|main-web|master)([^A-Za-z0-9/_.-]|$)'
SEG='[^|;&]*' # 한 명령 안에서만(파이프·&&·; 뒤 다른 명령으로 넘어가지 않게)

# ① -H main, --head main, --head=owner:main-web
if printf '%s' "$COMMAND" | grep -qE "gh pr create${SEG}(-H|--head)[ =]+([A-Za-z0-9_.-]+:)?${REL}"; then
  block "운영 브랜치(main·main-web·master)를 head 로 PR 을 열면 머지 때 자동 삭제로 그 브랜치가 지워집니다. 임시 브랜치(git push origin origin/<운영 브랜치>:refs/heads/sync/<운영 브랜치>-to-dev-<MMDD>)에서 PR 을 여세요."
fi

# ② git push origin --delete main / -d main / :main / :refs/heads/main
if printf '%s' "$COMMAND" | grep -qE "git push${SEG}(--delete|[ ]-d)${SEG}[ ](refs/heads/)?${REL}" \
  || printf '%s' "$COMMAND" | grep -qE "git push${SEG}[ ]:(refs/heads/)?${REL}"; then
  block "운영 브랜치(main·main-web·master) 삭제 push 는 금지입니다."
fi

# ③ gh api -X DELETE repos/…/git/refs/heads/main
if printf '%s' "$COMMAND" | grep -qE "gh api${SEG}(-X|--method)[ =]*DELETE" \
  && printf '%s' "$COMMAND" | grep -qE "git/refs/heads/${REL}"; then
  block "운영 브랜치(main·main-web·master) ref 삭제 API 호출은 금지입니다."
fi

exit 0
