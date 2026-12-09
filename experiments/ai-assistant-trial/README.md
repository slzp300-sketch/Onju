# 온주 AI 비서 새 방식 시험 (가짜 데이터 전용)

예전 AI 코칭(긴 규칙집, 답 하나에 여러 번 호출, 서버 검사기의 거절과 재시도)을 고치지 않고,
작게 새로 만든 시험 도구입니다. 앱(`src/`), 운영 Supabase, DB, 에지 함수와 연결되지 않습니다.

## 새 방식

- 최신 모델을 빌려 쓰고, 짧은 안내문(`src/prompt.ts`)만 줍니다. AI는 자유롭게 말합니다.
- 사용자 기록을 미리 다 넣지 않습니다. AI가 필요할 때 도구(`src/tools.ts`)로 찾아봅니다.
  요약, 날짜별 기록, 통계, 일기·지난 리뷰, 소모임, 기억 찾기·저장.
- 기록을 바꾸는 일은 `propose_change`로 제안만 합니다. 사용자가 다음 말에서 확인해야 `apply_change`가 반영합니다.
  같은 차례에 만든 제안은 코드가 막습니다. 삭제 도구는 없습니다(보관만 제안 가능).
- 답 하나에 모델 호출은 최대 3번입니다. 마지막 호출은 도구를 끄고 답만 받습니다. 거절 후 재시도는 없습니다.
- 안내문과 도구 설명은 캐시합니다(`cache_control`).
- 누적 사용액을 `--ledger` 파일에 남기고, 다음 호출의 최대 비용을 더해 `--cap`(최대 5달러)을 넘을 것 같으면 호출하지 않고 멈춥니다.

가짜 사용자 '지은'의 데이터는 `src/mockData.ts`, 대화 시나리오 10개는 `src/scenarios.ts`에 있습니다. 모두 지어낸 것입니다.

## 실행

```bash
cd experiments/ai-assistant-trial
npm ci
npm test         # 실제 API를 부르지 않는 검사
npm run typecheck
# ONJU_TRIAL_API_KEY(또는 ANTHROPIC_API_KEY)가 셸 환경 변수로 있어야 합니다(.env 파일은 쓰지 않습니다).
# 클라우드 작업 공간에서는 ANTHROPIC_API_KEY가 명령에 전달되지 않으므로 ONJU_TRIAL_API_KEY 이름으로 넣습니다.
npm run trial -- --models claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5 \
  --out /mnt/project-files/ai-trial/run-1 --ledger /mnt/project-files/ai-trial/ledger.json --cap 5
```

결과: 대화마다 `<모델>__<시나리오>.md`(대화 전문, AI가 찾아본 것, 실제로 바뀐 것, 비용·시간·호출 수),
전체 요약 `SUMMARY.md`, 원자료 `results.json`.

요청은 항상 공식 API 주소(`https://api.anthropic.com`)로 보냅니다.
