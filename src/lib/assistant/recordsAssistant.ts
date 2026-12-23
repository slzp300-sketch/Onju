/**
 * 기록으로 답하는 온주. AI나 서버를 부르지 않고, 화면이 넘겨준 오늘 기록에서만 답을 만든다.
 * 정해진 물음(남은 일·다음 할 일·이번 주·추가)만 알아듣고, 나머지는 아직 못 한다고 솔직히 말한다.
 */
import { PERIOD_LABEL, periodIndex } from '../routineDay/periods';
import { remainingItems } from './dayRecords';
import type { AssistantContext, AssistantTurn, OnjuAssistant } from './types';

/** 답 아래에 바로 보여 줄 항목 수. 나머지는 루틴 화면에서 본다. */
const LIST_LIMIT = 5;

/** 입력창 위 빠른 물음 */
export const QUICK_ASKS = ['오늘 뭐 남았어?', '다음 할 일은?', '이번 주 돌아보기'] as const;

const ADD_TODO = { label: '오늘 할 일 추가하기', to: '/todos/new' };
const ROUTINE = { label: '루틴 화면 열기', to: '/routine' };

function nothingLeft(ctx: AssistantContext): AssistantTurn {
  return ctx.items.length === 0
    ? { text: '오늘 정해 둔 일이 아직 없어요. 하나만 적어 볼까요?', link: ADD_TODO }
    : { text: '오늘은 남은 게 없어요. 다 했어요!' };
}

function answerRemaining(ctx: AssistantContext): AssistantTurn {
  const left = remainingItems(ctx.items, ctx.current);
  if (left.length === 0) return nothingLeft(ctx);
  const more = left.length > LIST_LIMIT;
  return {
    text: more ? `남은 건 ${left.length}개예요. 먼저 할 ${LIST_LIMIT}개를 보여 드릴게요.` : `남은 건 ${left.length}개예요.`,
    itemKeys: left.slice(0, LIST_LIMIT).map(x => x.key),
    link: more ? ROUTINE : undefined,
  };
}

function answerNext(ctx: AssistantContext): AssistantTurn {
  const next = remainingItems(ctx.items, ctx.current)[0];
  if (!next) return nothingLeft(ctx);
  const late = periodIndex(next.period) < periodIndex(ctx.current);
  const kind = next.kind === 'todo' ? '할 일' : '루틴';
  return {
    text: late ? `${PERIOD_LABEL[next.period]}에 못 한 ${kind}이 남아 있어요.` : `다음은 ${PERIOD_LABEL[next.period]} ${kind}이에요.`,
    itemKeys: [next.key],
  };
}

function answerWeek({ week }: AssistantContext): AssistantTurn {
  const link = { label: '주간 리뷰 열기', to: '/review' };
  if (week.days === 0) return { text: '이번 주는 아직 돌아볼 기록이 없어요. 오늘부터 하나씩 쌓아 봐요.' };
  const missed = week.missed ? ` 가장 많이 놓친 건 ‘${week.missed.title}’ ${week.missed.count}번이에요.` : '';
  return { text: `이번 주는 어제까지 ${week.days}일 중 ${week.kept}일을 지켰어요.${missed}`, link };
}

export function answerFromRecords(text: string, ctx: AssistantContext): AssistantTurn {
  const t = text.replace(/\s+/g, '');
  if (/(추가|등록)(해|할|하|좀|$)|적어줘/.test(t)) return { text: '오늘 할 일은 여기서 바로 추가할 수 있어요.', link: ADD_TODO };
  if (/이번주|한주/.test(t)) return answerWeek(ctx);
  if (/다음할일|다음은|다음에뭐|지금뭐|지금할일/.test(t)) return answerNext(ctx);
  if (/남았|남은|오늘뭐|오늘할일/.test(t)) return answerRemaining(ctx);
  return { text: '아직 자유로운 대화는 준비 중이에요. 지금은 오늘 남은 일, 다음 할 일, 이번 주 기록을 알려 드릴 수 있어요.' };
}

/** 답이 바로 튀어나오지 않게 잠깐 쉰다. */
export function createRecordsAssistant(delayMs = 450): OnjuAssistant {
  return {
    async reply(text, ctx) {
      await new Promise(resolve => setTimeout(resolve, delayMs));
      return answerFromRecords(text, ctx);
    },
  };
}
