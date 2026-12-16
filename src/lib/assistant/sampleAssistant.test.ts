import { describe, expect, it } from 'vitest';
import { createSampleAssistant, parseTime, sampleReply } from './sampleAssistant';

describe('예시 응답 비서', () => {
  it('시각 표현을 읽는다', () => {
    expect(parseTime('12시 반에 알려줘')).toBe('12:30');
    expect(parseTime('7시 5분')).toBe('7:05');
    expect(parseTime('9:15에')).toBe('9:15');
    expect(parseTime('나중에')).toBeNull();
  });

  it('알림 요청은 바꾼 내용과 함께 답한다', () => {
    const turn = sampleReply('말씀은 점심에 읽을게. 12시 반에 알려줘');
    expect(turn.text).toContain('12:30');
    expect(turn.applied?.changes).toEqual(['알림 추가']);
  });

  it('새로 만드는 요청은 바꾸기 전에 확인을 받는다', () => {
    const turn = sampleReply('스트레칭 습관 추가해줘');
    expect(turn.confirm).toBeDefined();
    expect(turn.applied).toBeUndefined();
  });

  it('모르는 말에는 예시임을 밝히고 루틴 화면을 안내한다', () => {
    const turn = sampleReply('안녕');
    expect(turn.text).toContain('미리 보기');
    expect(turn.link?.to).toBe('/routine');
  });

  it('먼저 말을 걸 때 이름과 오늘의 실천 확인 카드를 보여 준다', async () => {
    const turn = await createSampleAssistant(0).opening({ userName: '테스트', now: new Date(2026, 0, 1, 8) });
    expect(turn.text.startsWith('테스트님, 좋은 아침이에요')).toBe(true);
    expect(turn.brief?.items.length).toBeGreaterThan(0);
    expect(turn.confirm?.acceptLabel).toBeTruthy();
    expect(createSampleAssistant(0).isSample).toBe(true);
  });
});
