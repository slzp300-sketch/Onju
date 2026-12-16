/**
 * 온주 대화 비서의 경계(인터페이스).
 * 화면은 이 타입만 알고, 응답을 만드는 쪽(지금은 예시 응답, 나중에 실제 AI)은 `getAssistant()` 뒤에서 바꿔 끼운다.
 */

/** 아침 브리핑 등에 들어가는 오늘의 실천 한 줄 */
interface BriefItem {
  id: string;
  title: string;
  /** 제목 옆의 작은 설명 (예: "출근길") */
  note?: string;
  /** 바뀐 값 표시 (예: { from: '30분', to: '20분' }) */
  change?: { from: string; to: string };
  done: boolean;
}

/** 비서가 무언가를 바꾸기 전에 받는 확인 */
interface ConfirmRequest {
  acceptLabel: string;
  declineLabel: string;
  state: 'pending' | 'accepted' | 'declined';
}

/** 비서가 실제로 바꾼 내용 — 되돌리기를 함께 보여 준다 */
interface AppliedChanges {
  changes: string[];
  undone: boolean;
}

export interface AssistantTurn {
  text: string;
  brief?: { title: string; items: BriefItem[] };
  confirm?: Omit<ConfirmRequest, 'state'>;
  applied?: { changes: string[] };
  /** 다른 화면으로 이동하는 버튼 */
  link?: { label: string; to: string };
}

export type ChatMessage =
  | { id: string; role: 'user'; text: string; at: number }
  | {
      id: string;
      role: 'assistant';
      at: number;
      text: string;
      brief?: { title: string; items: BriefItem[] };
      confirm?: ConfirmRequest;
      applied?: AppliedChanges;
      link?: { label: string; to: string };
    };

export interface AssistantContext {
  /** 사용자 이름(없으면 빈 문자열) */
  userName: string;
  now: Date;
}

export interface OnjuAssistant {
  /** 실제 AI가 아닌 예시 응답이면 true — 화면에 안내를 띄운다 */
  readonly isSample: boolean;
  /** 대화를 열 때 온주가 먼저 거는 말 */
  opening(ctx: AssistantContext): Promise<AssistantTurn>;
  /** 사용자가 쓴 말에 대한 응답 */
  reply(text: string, history: ChatMessage[], ctx: AssistantContext): Promise<AssistantTurn>;
  /** 확인 카드에서 고른 결과에 대한 응답 */
  answerConfirm(messageId: string, accepted: boolean, history: ChatMessage[], ctx: AssistantContext): Promise<AssistantTurn>;
  /** 바꾼 내용을 되돌린 뒤의 응답 */
  undo(messageId: string, history: ChatMessage[], ctx: AssistantContext): Promise<AssistantTurn>;
}
