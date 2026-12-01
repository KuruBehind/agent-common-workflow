# skills/

기술 스택에 무관하게 재사용 가능한 공통 워크플로우 스킬(정본). 프로젝트 고유 값(자격증명·PATH·릴리즈 주기 등)은 넣지 않고, 각 워크스페이스의 `skills/`·`.agents/skills/` 에 둔다.

- **스킬 목록·언제 쓰는지**: 레포 루트 `AGENTS.md` 라우팅 표가 정본이다. 여기에 목록을 다시 적지 않는다(갈라진다).
- **로드 방식**: `workflow`·`communication`·`code-conventions` 은 `CLAUDE.md` 가 상시 `@import`. 나머지는 `tools/sync-agent-skills.sh` 가 `~/.claude/skills/`·`~/.agents/skills/` 로 배포해 description 매칭으로 조건부 로드된다.
- **영문 원본을 이식한 스킬**(brainstorming·writing-plans·subagent-dev·diagnosing-bugs 등)은 본문을 고치지 않고, 맨 위 「우선 규칙」 블록으로 이 환경의 규칙을 덮는다.

## 고친 뒤

```bash
cd ~/Desktop/dev/agent-common-workflow && git pull --ff-only
bash tools/sync-agent-skills.sh ../<워크스페이스>   # 사용자 스코프·워크스페이스 .claude/skills 갱신
```
