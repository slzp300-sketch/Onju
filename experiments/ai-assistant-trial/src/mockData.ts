// 가짜 사용자 기록. 실제 사용자 정보·문장이 아니다. 시험마다 새로 만들어 대화끼리 섞이지 않게 한다.
// 구조는 온주 앱의 src/types/index.ts를 단순화한 것이다.

export const TODAY = '2026-12-09'; // 수요일
export const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

export type Frequency = 'daily' | 'weekdays' | 'weekends' | number[];

export interface Practice {
  id: string;
  kind: 'habit' | 'faith';
  title: string;
  emoji: string;
  frequency: Frequency;
  when: string;
  goalId?: string;
  twoMinuteHabit?: string;
  archived: boolean;
  createdAt: string;
}

export interface PersonalRoutine {
  id: string;
  title: string;
  emoji: string;
  when: string;
  habitIds: string[];
}

export interface MonthlyGoal {
  id: string;
  category: 'personal' | 'faith';
  title: string;
  toBe: string;
  startDate: string;
  endDate: string;
}

export interface WeeklyGoal {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  targetCount: number;
  linkedId: string;
}

export interface Log {
  practiceId: string;
  date: string;
  status: 'done' | 'skipped' | 'missed';
  memo?: string;
}

export interface Todo {
  id: string;
  title: string;
  date: string;
  completed: boolean;
}

export interface Diary {
  date: string;
  mood: 'great' | 'good' | 'neutral' | 'down' | 'bad';
  content: string;
}

export interface GroupMember {
  name: string;
  weeklyRate: number;
  streak: number;
  lastShare?: string;
}

export interface Group {
  id: string;
  title: string;
  category: 'faith' | 'health' | 'growth';
  goal: string;
  startDate: string;
  endDate: string;
  rules: string[];
  members: GroupMember[];
}

export interface Memory {
  id: string;
  savedAt: string;
  text: string;
}

export interface Store {
  userName: string;
  practices: Practice[];
  personalRoutines: PersonalRoutine[];
  monthlyGoals: MonthlyGoal[];
  weeklyGoals: WeeklyGoal[];
  logs: Log[];
  todos: Todo[];
  diary: Diary[];
  groups: Group[];
  memories: Memory[];
  lastWeekReview: { week: string; personalRate: number; faithRate: number; comment: string; intention: string };
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function isScheduled(freq: Frequency, date: string): boolean {
  const w = weekday(date);
  if (freq === 'daily') return true;
  if (freq === 'weekdays') return w >= 1 && w <= 5;
  if (freq === 'weekends') return w === 0 || w === 6;
  return freq.includes(w);
}

export function describeFrequency(freq: Frequency): string {
  if (freq === 'daily') return '매일';
  if (freq === 'weekdays') return '평일';
  if (freq === 'weekends') return '주말';
  return freq.map((d) => WEEKDAYS[d]).join('·');
}

const PRACTICES: Practice[] = [
  { id: 'h-stretch', kind: 'habit', title: '아침 스트레칭 10분', emoji: '🧘', frequency: 'daily', when: '기상 직후', goalId: 'g-health', twoMinuteHabit: '매트 펴기', archived: false, createdAt: '2026-10-02' },
  { id: 'h-run', kind: 'habit', title: '퇴근 후 러닝 20분', emoji: '🏃', frequency: [1, 3, 5], when: '퇴근 후 저녁 7시', goalId: 'g-health', twoMinuteHabit: '운동화 신기', archived: false, createdAt: '2026-11-01' },
  { id: 'h-english', kind: 'habit', title: '영어 단어 15개', emoji: '📚', frequency: 'weekdays', when: '출근 지하철', archived: false, createdAt: '2026-10-15' },
  { id: 'h-water', kind: 'habit', title: '물 2리터 마시기', emoji: '💧', frequency: 'daily', when: '하루 종일', archived: false, createdAt: '2026-10-02' },
  { id: 'h-phone', kind: 'habit', title: '자기 전 휴대폰 멀리 두기', emoji: '📵', frequency: 'daily', when: '밤 11시', archived: false, createdAt: '2026-11-10' },
  { id: 'h-journal', kind: 'habit', title: '감정 일기 쓰기', emoji: '📝', frequency: 'daily', when: '자기 전', archived: true, createdAt: '2026-09-20' },
  { id: 'f-word', kind: 'faith', title: '말씀 읽기 (잠언 하루 한 장)', emoji: '📖', frequency: 'weekdays', when: '출근 전 15분', goalId: 'g-faith', archived: false, createdAt: '2026-10-02' },
  { id: 'f-thanks', kind: 'faith', title: '감사 기도 3가지', emoji: '🙏', frequency: 'daily', when: '자기 전', goalId: 'g-faith', archived: false, createdAt: '2026-10-02' },
  { id: 'f-sermon', kind: 'faith', title: '주일 설교 메모', emoji: '✍️', frequency: [0], when: '주일 예배 후', archived: false, createdAt: '2026-10-04' },
];

// 날짜·습관별로 결과를 정한다. 사람이 읽고 납득할 만한 패턴을 일부러 넣었다.
function outcome(p: Practice, date: string, index: number): Log['status'] {
  const w = weekday(date);
  const wave = (index * 7 + p.id.length * 3) % 10; // 0~9 고르게 흩어지는 값
  switch (p.id) {
    case 'h-stretch':
      return wave < 8 ? 'done' : 'missed';
    case 'h-run':
      // 수요일은 거의 못 한다(야근). 월·금은 대체로 한다.
      if (w === 3) return wave < 2 ? 'done' : 'missed';
      return wave < 7 ? 'done' : wave < 8 ? 'skipped' : 'missed';
    case 'h-english':
      // 11월 말부터 거의 멈췄다.
      if (date >= '2026-11-26') return wave < 1 ? 'done' : 'missed';
      return wave < 7 ? 'done' : 'missed';
    case 'h-water':
      return wave < 6 ? 'done' : 'missed';
    case 'h-phone':
      return wave < 4 ? 'done' : 'missed';
    case 'f-word':
      return wave < 8 ? 'done' : 'missed';
    case 'f-thanks':
      return wave < 9 ? 'done' : 'missed';
    case 'f-sermon':
      return wave < 7 ? 'done' : 'missed';
    default:
      return 'missed';
  }
}

const WORD_MEMOS: Record<string, string> = {
  '2026-11-17': '잠언 12장. 부지런한 손 — 일을 미루지 말자.',
  '2026-11-24': '잠언 15장 1절. 유순한 대답이 분노를 쉬게 한다. 회의 때 기억하기.',
  '2026-12-01': '잠언 16장 9절. 계획은 내가, 걸음은 하나님이.',
  '2026-12-03': '바빠서 그냥 읽기만 했다.',
  '2026-12-07': '읽었는데 마음에 남는 게 없었다.',
};

function buildLogs(): Log[] {
  const logs: Log[] = [];
  const start = '2026-11-09';
  let i = 0;
  for (let date = start; date < TODAY; date = addDays(date, 1), i++) {
    for (const p of PRACTICES) {
      if (p.archived || date < p.createdAt || !isScheduled(p.frequency, date)) continue;
      const status = outcome(p, date, i);
      const memo = p.id === 'f-word' && status === 'done' ? WORD_MEMOS[date] : undefined;
      logs.push({ practiceId: p.id, date, status, ...(memo ? { memo } : {}) });
    }
  }
  // 오늘(수요일) 아침 것만 일부 끝냈다.
  logs.push({ practiceId: 'h-stretch', date: TODAY, status: 'done' });
  return logs;
}

export function createStore(): Store {
  return {
    userName: '지은',
    practices: PRACTICES.map((p) => ({ ...p, frequency: Array.isArray(p.frequency) ? [...p.frequency] : p.frequency })),
    personalRoutines: [{ id: 'r-morning', title: '아침 루틴', emoji: '🌅', when: '기상 직후', habitIds: ['h-stretch', 'h-water'] }],
    monthlyGoals: [
      { id: 'g-health', category: 'personal', title: '12월: 체력 회복 — 러닝 주 3회', toBe: '나는 내 몸을 챙기는 사람이야', startDate: '2026-12-01', endDate: '2026-12-31' },
      { id: 'g-faith', category: 'faith', title: '12월: 말씀과 감사로 하루 열고 닫기', toBe: '나는 하루를 말씀으로 시작하는 사람이야', startDate: '2026-12-01', endDate: '2026-12-31' },
    ],
    weeklyGoals: [
      { id: 'w-run', title: '이번 주 러닝 3번', startDate: '2026-12-07', endDate: '2026-12-13', targetCount: 3, linkedId: 'h-run' },
      { id: 'w-word', title: '이번 주 말씀 5번', startDate: '2026-12-07', endDate: '2026-12-13', targetCount: 5, linkedId: 'f-word' },
    ],
    logs: buildLogs(),
    todos: [
      { id: 't-1', title: '주간 보고서 제출', date: TODAY, completed: true },
      { id: 't-2', title: '치과 예약 전화', date: TODAY, completed: false },
      { id: 't-3', title: '연말 팀 회식 장소 알아보기', date: '2026-12-10', completed: false },
    ],
    diary: [
      { date: '2026-12-01', mood: 'good', content: '12월 시작. 이번 달은 운동을 꼭 다시 잡고 싶다.' },
      { date: '2026-12-02', mood: 'down', content: '수요일 회의 끝나고 또 야근. 러닝은 못 했다. 저녁도 대충 먹음.' },
      { date: '2026-12-04', mood: 'good', content: '금요일 러닝 성공! 생각보다 숨이 덜 찼다.' },
      { date: '2026-12-07', mood: 'neutral', content: '월요일인데 벌써 피곤. 말씀 읽기가 숙제처럼 느껴졌다.' },
      { date: '2026-12-08', mood: 'down', content: '연말 기획안 마감이 다가와서 머리가 복잡하다.' },
    ],
    groups: [
      {
        id: 'grp-word',
        title: '출근 전 말씀 30일',
        category: 'faith',
        goal: '평일 아침 말씀 한 장 읽고 한 줄 나누기',
        startDate: '2026-11-23',
        endDate: '2026-12-22',
        rules: ['평일 아침 9시 전에 인증', '한 줄 나눔은 정죄 없이 응원만'],
        members: [
          { name: '지은(나)', weeklyRate: 100, streak: 3 },
          { name: '민호', weeklyRate: 100, streak: 12, lastShare: '잠언 16:3 — 맡기면 이루어진다' },
          { name: '수아', weeklyRate: 67, streak: 1, lastShare: '아이가 아파서 이번 주는 짧게' },
          { name: '도윤', weeklyRate: 33, streak: 0 },
          { name: '하린', weeklyRate: 100, streak: 9, lastShare: '감사가 늘었다' },
        ],
      },
      {
        id: 'grp-run',
        title: '퇴근 후 러닝 크루',
        category: 'health',
        goal: '한 달에 러닝 12번',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        rules: ['러닝 후 기록 사진 1장'],
        members: [
          { name: '지은(나)', weeklyRate: 33, streak: 0 },
          { name: '태오', weeklyRate: 100, streak: 6 },
          { name: '서연', weeklyRate: 67, streak: 3 },
        ],
      },
    ],
    memories: [
      { id: 'm-1', savedAt: '2026-11-20', text: '수요일은 팀 정기 회의 때문에 야근이 잦다고 말함.' },
      { id: 'm-2', savedAt: '2026-11-28', text: '무릎이 가끔 시큰해서 러닝 강도를 무리하게 올리고 싶지 않다고 함.' },
    ],
    lastWeekReview: {
      week: '2026-11-30 ~ 2026-12-06',
      personalRate: 61,
      faithRate: 83,
      comment: '러닝은 월·금 두 번. 수요일은 또 못 했다. 말씀은 꽤 지켰다.',
      intention: '다음 주엔 러닝 3번 채우기',
    },
  };
}
