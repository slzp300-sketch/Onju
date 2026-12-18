/**
 * ⚠️ 임시 저장 자리 (서버에 아직 자리가 없는 값)
 *
 * 새 루틴 화면에 필요한데 지금 DB에 칸이 없는 값들을 여기 한 곳에만 모았다.
 *  - 습관·루틴 묶음의 시간대 (habits·personal_routines에 시간대 칸이 없음)
 *  - '밤' 시간대 (daily_routines.time_slot은 아침/오후/저녁 3개뿐)
 *  - 할 일의 시간대 (todos에 시간대 칸이 없음)
 *  - 오늘만 다른 시간대로 옮긴 것 (못 한 일을 지금 시간대로 옮기기)
 *  - 신앙 루틴의 '대체' 상태 (routine_logs에 대체 칸이 없음. 습관은 habit_logs.substitute가 있어 서버에 저장됨)
 *  - '하루가 바뀌는 시각' 설정 (기본 0시). 설정은 원래 user_settings에 통째로 저장되지만, 예전 앱이 모르는
 *    값을 지울 수 있어 서버 저장은 DB·설정 작업 때 함께 옮긴다.
 *
 * 이 값들은 이 기기(localStorage)에 계정별로만 남고 다른 기기와 맞춰지지 않는다.
 * DB 작업(위험 작업, 별도 PR)이 끝나면 이 파일의 읽기·쓰기만 서버 저장으로 바꾸면 된다.
 * 화면 코드는 `useRoutineDayLocal`의 값과 동작만 쓰므로 고칠 곳이 이 파일로 모인다.
 */
import { create } from 'zustand';
import type { Period } from './periods';

/** 항목 열쇠: `habit:<id>` · `bundle:<id>` · `faith:<id>` · `todo:<id>` */
type ItemKey = string;

interface LocalData {
  v: 1;
  /** 항목의 기본 시간대(매일 같은 칸). 할 일은 날짜가 하나뿐이라 여기에 둔다. */
  slots: Record<ItemKey, Period>;
  /** 그날만 옮긴 시간대. 날짜(YYYY-MM-DD) → 항목 → 시간대 */
  moves: Record<string, Record<ItemKey, Period>>;
  /** 그날 '대체'로 한 신앙 루틴 id 목록 */
  faithAlt: Record<string, string[]>;
  /** 하루가 바뀌는 시각 0~6시 (없으면 0시) */
  dayStart?: number;
}

const PREFIX = 'onju-routine-day:';
const KEEP_DAYS = 14;
const empty = (): LocalData => ({ v: 1, slots: {}, moves: {}, faithAlt: {} });

function prune(data: LocalData, todayIso: string): LocalData {
  const cut = new Date(`${todayIso}T12:00:00`);
  cut.setDate(cut.getDate() - KEEP_DAYS);
  const keep = cut.toISOString().slice(0, 10);
  const recent = <T,>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([d]) => d >= keep));
  return { ...data, moves: recent(data.moves), faithAlt: recent(data.faithAlt) };
}

function read(owner: string): LocalData {
  try {
    const raw = localStorage.getItem(PREFIX + owner);
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as Partial<LocalData>;
    if (parsed?.v !== 1) return empty();
    const ds = parsed.dayStart;
    return { v: 1, slots: parsed.slots ?? {}, moves: parsed.moves ?? {}, faithAlt: parsed.faithAlt ?? {}, ...(Number.isInteger(ds) && ds! >= 0 && ds! <= 6 ? { dayStart: ds } : {}) };
  } catch {
    return empty();
  }
}

function write(owner: string, data: LocalData): boolean {
  if (!owner) return false;
  try { localStorage.setItem(PREFIX + owner, JSON.stringify(data)); return true; } catch { return false; }
}

interface RoutineDayLocalState {
  owner: string;
  data: LocalData;
  /** 마지막 저장이 기기에 남지 못했으면 true (화면에서 안내) */
  saveFailed: boolean;
  load: (owner: string, todayIso: string) => void;
  /** 항목의 기본 시간대 정하기 (추가·수정 화면 묶음에서 쓸 자리) */
  setSlot: (key: ItemKey, period: Period) => void;
  /** 그날만 다른 시간대로 옮기기 */
  moveForDay: (date: string, keys: ItemKey[], period: Period) => void;
  /** 신앙 루틴 '대체' 켜고 끄기 */
  setFaithAlt: (date: string, routineId: string, on: boolean) => void;
  /** 하루가 바뀌는 시각 바꾸기 */
  setDayStart: (hour: number) => void;
}

export const useRoutineDayLocal = create<RoutineDayLocalState>((set, get) => {
  const commit = (next: LocalData) => {
    const ok = write(get().owner, next);
    set({ data: next, saveFailed: !ok });
  };
  return {
    owner: '',
    data: empty(),
    saveFailed: false,
    load: (owner, todayIso) => {
      if (get().owner === owner) return;
      const data = owner ? prune(read(owner), todayIso) : empty();
      set({ owner, data, saveFailed: false });
    },
    setSlot: (key, period) => {
      const d = get().data;
      commit({ ...d, slots: { ...d.slots, [key]: period } });
    },
    moveForDay: (date, keys, period) => {
      const d = get().data;
      const day = { ...(d.moves[date] ?? {}) };
      keys.forEach(k => { day[k] = period; });
      commit({ ...d, moves: { ...d.moves, [date]: day } });
    },
    setFaithAlt: (date, routineId, on) => {
      const d = get().data;
      const list = new Set(d.faithAlt[date] ?? []);
      if (on) list.add(routineId); else list.delete(routineId);
      commit({ ...d, faithAlt: { ...d.faithAlt, [date]: [...list] } });
    },
    setDayStart: (hour) => {
      commit({ ...get().data, dayStart: Math.max(0, Math.min(6, Math.round(hour))) });
    },
  };
});

/** 계정 삭제가 끝났을 때 그 계정의 임시 값만 지운다. */
export function removeOwnerRoutineDay(owner: string) {
  localStorage.removeItem(PREFIX + owner);
  if (useRoutineDayLocal.getState().owner === owner) useRoutineDayLocal.setState({ owner: '', data: empty(), saveFailed: false });
}
