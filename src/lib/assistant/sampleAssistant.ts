import type { AssistantContext, AssistantTurn, OnjuAssistant } from './types';

/**
 * 예시 응답 비서 — 실제 AI가 연결되기 전 화면 흐름을 보여 주기 위한 미리 써 둔 응답.
 * 사용자 기록을 읽거나 바꾸지 않는다. 바꾼 것처럼 보이는 내용도 이 대화 화면 안에서만 표시된다.
 */

function greeting(now: Date): string {
  const h = now.getHours();
  if (h < 12) return '좋은 아침이에요';
  if (h < 17) return '좋은 오후예요';
  return '오늘 하루 수고 많았어요';
}

function callName(ctx: AssistantContext): string {
  const name = ctx.userName.trim();
  return name ? `${name}님, ` : '';
}

/** "12시 반", "7시 30분", "12:30" 같은 표현에서 시각을 읽는다 */
export function parseTime(text: string): string | null {
  const colon = text.match(/(\d{1,2}):(\d{2})/);
  if (colon) return `${Number(colon[1])}:${colon[2]}`;
  const korean = text.match(/(\d{1,2})\s*시\s*(반|(\d{1,2})\s*분)?/);
  if (!korean) return null;
  const minutes = korean[2] === '반' ? '30' : korean[3] ? korean[3].padStart(2, '0') : '00';
  return `${Number(korean[1])}:${minutes}`;
}

export function sampleReply(text: string): AssistantTurn {
  const t = text.trim();
  if (/알려|알림|깨워/.test(t)) {
    const time = parseTime(t);
    return {
      text: time
        ? `좋아요. 오늘 ${time}에 알림을 드릴게요 🌿`
        : '좋아요. 알림을 추가해 둘게요. 몇 시가 좋을지 알려 주시면 맞춰 드릴게요 🌿',
      applied: { changes: ['알림 추가'] },
    };
  }
  if (/줄여|늘려|바꿔|옮겨|미뤄/.test(t)) {
    return { text: '말씀하신 대로 오늘 일정을 바꿔 두었어요.', applied: { changes: ['일정 변경'] } };
  }
  if (/추가|만들|시작하고/.test(t)) {
    return {
      text: '새 습관으로 만들어 둘까요? 처음 2주는 주 3회로 가볍게 시작하길 추천해요.',
      confirm: { acceptLabel: '만들어 줘', declineLabel: '괜찮아요' },
    };
  }
  if (/힘들|지쳤|못 하겠|귀찮/.test(t)) {
    return {
      text: '그런 날도 있어요. 오늘은 가장 작은 것 하나만 해 볼까요? 체크는 루틴 탭에서 바로 할 수 있어요.',
      link: { label: '루틴 열기', to: '/routine' },
    };
  }
  return {
    text: '지금은 미리 보기라서 정해진 예시로만 답해요. 오늘의 기록 확인과 체크는 루틴 탭에서 할 수 있어요.',
    link: { label: '루틴 열기', to: '/routine' },
  };
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function createSampleAssistant(delayMs = 600): OnjuAssistant {
  return {
    isSample: true,
    async opening(ctx) {
      return {
        text: `${callName(ctx)}${greeting(ctx.now)}. 오늘은 저녁이 바쁠 것 같아서 이렇게 정리해 봤어요.`,
        brief: {
          title: '오늘의 실천',
          items: [
            { id: 'sample-1', title: '아침 기도 10분', done: true },
            { id: 'sample-2', title: '말씀 1장 읽기', note: '출근길', done: false },
            { id: 'sample-3', title: '저녁 걷기', change: { from: '30분', to: '20분' }, done: false },
            { id: 'sample-4', title: '보고서 초안 보내기', done: false },
          ],
        },
        confirm: { acceptLabel: '이대로 할게요', declineLabel: '고칠래요' },
      };
    },
    async reply(text) {
      await wait(delayMs);
      return sampleReply(text);
    },
    async answerConfirm(_id, accepted) {
      await wait(delayMs);
      return accepted
        ? { text: '좋아요. 그렇게 해 둘게요. 오늘도 함께해요 🌿', applied: { changes: ['오늘 계획 반영'] } }
        : { text: '어떤 걸 바꾸고 싶으세요? 편하게 말해 주세요.' };
    },
    async undo() {
      await wait(delayMs);
      return { text: '방금 바꾼 내용을 되돌렸어요.' };
    },
  };
}
