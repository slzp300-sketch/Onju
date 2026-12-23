/**
 * 온주 대화의 경계(인터페이스).
 * 화면은 이 타입만 알고, 답을 만드는 쪽은 `getAssistant()` 뒤에서 바꿔 끼운다.
 * 지금은 기기에 있는 오늘 기록만 읽어 답한다. 실제 AI(제안·승인·되돌리기)는 연결할 때 여기에 더한다.
 */
import type { DayItem } from '../routineDay/dayItems';
import type { Period } from '../routineDay/periods';
import type { WeekRecap } from './dayRecords';

export interface AssistantContext {
  /** 기록하는 날짜 (하루가 바뀌는 시각 반영) */
  date: string;
  current: Period;
  /** 그날의 루틴·할 일 */
  items: DayItem[];
  week: WeekRecap;
}

export interface AssistantTurn {
  text: string;
  /** 답 아래에 보여 줄 오늘 항목의 key. 화면은 항상 지금 체크 상태로 그린다. */
  itemKeys?: string[];
  /** 다른 화면으로 이동하는 버튼 */
  link?: { label: string; to: string };
}

export type ChatMessage =
  | { id: string; role: 'user'; text: string }
  /** date = 답이 말하는 날짜. 날이 바뀌면 항목 목록은 더 보여 주지 않는다. */
  | ({ id: string; role: 'assistant'; date: string } & AssistantTurn);

export interface OnjuAssistant {
  reply(text: string, ctx: AssistantContext): Promise<AssistantTurn>;
}
