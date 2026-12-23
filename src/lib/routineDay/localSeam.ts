/**
 * 루틴 화면 값의 저장 자리 (기기에 먼저 저장, 서버와 맞춤)
 *
 * 새 루틴 화면에만 있는 값들을 여기 한 곳에서 읽고 쓴다.
 *  - 습관·루틴 묶음·신앙 루틴·할 일의 시간대 (아침·점심·저녁·밤)
 *  - 오늘만 다른 시간대로 옮긴 것 (못 한 일을 지금 시간대로 옮기기)
 *  - '하루가 바뀌는 시각' 설정 (기본 0시)
 *  - 신앙 루틴의 '대체' 상태
 *
 * 값은 이 기기(localStorage, 계정별)에 먼저 남아 오프라인에서도 바로 보이고, 서버의 `sync_routine_day`로
 * 다른 기기와 맞춘다(계산은 `seamSync.ts`). 서버에 DB 변경(202612230001)이 아직 없으면 요청이 조용히 실패하고
 * 값은 기기에 그대로 남는다. 서버가 준비된 것을 확인한 뒤에만 기기의 '대체'를 수행 기록(`routine_logs.substitute`)
 * 으로 옮기고(서버의 수행 기록을 이번 실행에서 실제로 불러온 뒤에만), 그 뒤의 '대체'는 routineStore가 수행 체크와 같은 길(아웃박스)로 저장한다.
 * 서버로 올리지 못한 값은 지우지 않으며 계정이 바뀌어도 계정별로 보관한다.
 *
 * 화면 코드는 `useRoutineDayLocal`의 값과 동작만 쓴다.
 */
import { create } from 'zustand';
import type { Period } from './periods';
import { dropOldTodoSlots, hasOutgoing, mergeServer, outgoing, type SeamData, type ServerState } from './seamSync';
import { supabase, supabaseForSession } from '../supabase';
import { setDayStartHour } from '../../utils/date';
import { useRoutineStore } from '../../store/routineStore';

/** 항목 열쇠: `habit:<id>` · `bundle:<id>` · `faith:<id>` · `todo:<id>` */
type ItemKey = string;
type LocalData = SeamData;

const PREFIX = 'onju-routine-day:';
const KEEP_DAYS = 14;
const empty = (): LocalData => ({ v: 1, slots: {}, moves: {}, faithAlt: {} });

function prune(data: LocalData, todayIso: string): LocalData {
  const cut = new Date(`${todayIso}T12:00:00`);
  cut.setDate(cut.getDate() - KEEP_DAYS);
  const keep = cut.toISOString().slice(0, 10);
  const recent = <T,>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([d]) => d >= keep));
  // 바꾼 시각 가운데 지난 '그날만 옮김'의 것(`날짜|항목`)도 함께 정리한다.
  const at = data.at && Object.fromEntries(Object.entries(data.at).filter(([k]) => !/^\d{4}-\d{2}-\d{2}\|/.test(k) || k.slice(0, 10) >= keep));
  return dropOldTodoSlots({ ...data, moves: recent(data.moves), faithAlt: recent(data.faithAlt), ...(at ? { at } : {}) }, Date.now());
}

/** 서버에서 돌려받을 '그날만 옮김'의 시작 날짜 (기기에 두는 기간과 같다) */
function sinceDay(todayIso: string): string {
  const cut = new Date(`${todayIso}T12:00:00`);
  cut.setDate(cut.getDate() - KEEP_DAYS);
  return Number.isNaN(cut.getTime()) ? '1970-01-01' : cut.toISOString().slice(0, 10);
}

function read(owner: string): LocalData {
  try {
    const raw = localStorage.getItem(PREFIX + owner);
    if (!raw) return empty();
    const parsed = JSON.parse(raw) as Partial<LocalData>;
    if (parsed?.v !== 1) return empty();
    const ds = parsed.dayStart;
    return {
      v: 1, slots: parsed.slots ?? {}, moves: parsed.moves ?? {}, faithAlt: parsed.faithAlt ?? {},
      ...(Number.isInteger(ds) && ds! >= 0 && ds! <= 6 ? { dayStart: ds } : {}),
      // 아래 셋은 서버와 맞추는 데 쓴다. 없으면(DB가 생기기 전에 저장한 값) 전부 '아직 안 올린 예전 값'으로 본다.
      ...(parsed.at && typeof parsed.at === 'object' ? { at: parsed.at } : {}),
      ...(parsed.seen && typeof parsed.seen === 'object' ? { seen: parsed.seen } : {}),
      ...(parsed.synced && typeof parsed.synced === 'object' ? { synced: { ...parsed.synced, slots: parsed.synced.slots ?? {}, moves: parsed.synced.moves ?? {} } } : {}),
      ...(parsed.server === true ? { server: true as const } : {}),
    };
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
  /** 서버와 맞추기. 로그인·데이터 불러오기·온라인 복귀·값 변경 뒤에 스스로 돈다. */
  sync: () => Promise<void>;
}

const SYNC_DELAY = 1500;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;
let again = false;
/** 이번 실행에서 서버의 수행 기록을 실제로 불러온 계정. 그 뒤에만 기기의 '대체'를 수행 기록으로 옮긴다. */
let logsLoadedFor = '';

/**
 * 서버의 수행 기록(routine_logs)을 불러와 스토어에 넣은 직후 hydrate가 부른다.
 * 불러오기가 건너뛰어지거나 실패한 때에는 부르지 않으므로, 기기에 남은 옛 기록만 보고 다른 기기의 완료·쉼을 덮지 않는다.
 */
export function markRoutineLogsLoaded(owner: string) {
  logsLoadedFor = owner;
  void useRoutineDayLocal.getState().sync();
}

export const useRoutineDayLocal = create<RoutineDayLocalState>((set, get) => {
  const commit = (next: LocalData, push = true) => {
    const ok = write(get().owner, next);
    set({ data: next, saveFailed: !ok });
    if (!push) return;
    clearTimeout(timer);
    timer = setTimeout(() => { void get().sync(); }, SYNC_DELAY);
  };
  const stamped = (d: LocalData, keys: string[]) => ({ ...(d.at ?? {}), ...Object.fromEntries(keys.map(k => [k, Date.now()])) });

  /** 서버가 준비된 뒤, 기기에만 있던 '대체'를 수행 기록으로 옮긴다. 옮기지 못한 것은 기기에 남긴다. */
  const handOffFaithAlt = () => {
    const d = get().data;
    if (!d.server || !Object.keys(d.faithAlt).length || !get().owner || logsLoadedFor !== get().owner) return;
    const routines = useRoutineStore.getState();
    const known = new Set(routines.faithRoutines.map(r => r.id));
    const left: LocalData['faithAlt'] = {};
    for (const [date, ids] of Object.entries(d.faithAlt)) {
      for (const id of ids) {
        const log = useRoutineStore.getState().logs.find(l => l.routineId === id && l.date === date);
        let moved = known.has(id);
        // 이미 완료·쉼으로 기록한 날은 그 기록이 우선이다.
        if (moved && !log?.completed && !log?.skipped) {
          try { routines.setRoutineSubstitute(id, date, true); } catch { moved = false; }
        }
        if (!moved) (left[date] ??= []).push(id);
      }
    }
    commit({ ...d, faithAlt: left }, false);
  };

  const runSync = async () => {
    const owner = get().owner;
    if (!owner) return;
    const { data: auth } = await supabase.auth.getSession();
    // 다른 계정의 세션으로는 절대 올리지 않는다.
    if (auth.session?.user.id !== owner || get().owner !== owner) return;
    const before = get().data;
    const since = sinceDay(new Date().toISOString().slice(0, 10));
    // 보내는 도중 계정이 바뀌어도 이 요청은 시작한 계정의 세션으로만 간다.
    const { data: result, error } = await supabaseForSession(auth.session.access_token).rpc('sync_routine_day', outgoing(before, since));
    // 실패(오프라인, 서버에 DB 변경이 아직 없음 등)하면 기기 값을 그대로 두고 다음 기회에 다시 한다.
    if (error) {
      // 서버에 함수가 없다(DB 변경 전이거나 되돌림). '대체'를 다시 기기에만 두도록 준비 표시를 내린다.
      const missing = error.code === 'PGRST202' || error.code === '42883';
      if (missing && get().owner === owner && get().data.server) commit({ ...get().data, server: undefined }, false);
      return;
    }
    if (!result || typeof result !== 'object' || get().owner !== owner) return;
    const { data: after } = await supabase.auth.getSession();
    if (after.session?.user.id !== owner || get().owner !== owner) return;
    const next = mergeServer(before, get().data, result as ServerState, since);
    setDayStartHour(next.dayStart ?? 0);
    commit(next, false);
    handOffFaithAlt();
    // 보내는 사이 바뀐 값이나 한 번에 못 보낸 나머지가 있으면 이어서 올린다.
    if (hasOutgoing(outgoing(get().data, since))) again = true;
  };

  return {
    owner: '',
    data: empty(),
    saveFailed: false,
    load: (owner, todayIso) => {
      if (get().owner === owner) return;
      clearTimeout(timer);
      const data = owner ? prune(read(owner), todayIso) : empty();
      if (logsLoadedFor !== owner) logsLoadedFor = '';
      set({ owner, data, saveFailed: false });
      setDayStartHour(data.dayStart ?? 0);
      if (owner) void get().sync();
    },
    sync: () => {
      if (running) { again = true; return running; }
      running = (async () => {
        try { for (let round = 0; round < 5; round++) { again = false; await runSync(); if (!again) break; } }
        catch { /* 값은 기기에 남아 있다. 다음 기회에 다시 맞춘다. */ }
        finally { running = null; }
      })();
      return running;
    },
    setSlot: (key, period) => {
      const d = get().data;
      commit({ ...d, slots: { ...d.slots, [key]: period }, at: stamped(d, [key]) });
    },
    moveForDay: (date, keys, period) => {
      const d = get().data;
      const day = { ...(d.moves[date] ?? {}) };
      keys.forEach(k => { day[k] = period; });
      commit({ ...d, moves: { ...d.moves, [date]: day }, at: stamped(d, keys.map(k => `${date}|${k}`)) });
    },
    setFaithAlt: (date, routineId, on) => {
      const d = get().data;
      const list = new Set(d.faithAlt[date] ?? []);
      // 서버가 준비됐으면 수행 기록으로 저장한다(통계·연속 기록·다른 기기에 반영). 아니면 기기에만 둔다.
      let stored = false;
      if (d.server) {
        try { useRoutineStore.getState().setRoutineSubstitute(routineId, date, on); stored = true; } catch { stored = false; }
      }
      if (on && !stored) list.add(routineId); else list.delete(routineId);
      if (stored && !d.faithAlt[date]?.includes(routineId)) return;
      const faithAlt = { ...d.faithAlt, [date]: [...list] };
      if (!list.size) delete faithAlt[date];
      commit({ ...d, faithAlt }, false);
    },
    setDayStart: (hour) => {
      const d = get().data, dayStart = Math.max(0, Math.min(6, Math.round(hour)));
      setDayStartHour(dayStart);
      commit({ ...d, dayStart, at: stamped(d, ['dayStart']) });
    },
  };
});

/** 계정 삭제가 끝났을 때 그 계정의 임시 값만 지운다. */
export function removeOwnerRoutineDay(owner: string) {
  localStorage.removeItem(PREFIX + owner);
  if (useRoutineDayLocal.getState().owner === owner) {
    clearTimeout(timer);
    useRoutineDayLocal.setState({ owner: '', data: empty(), saveFailed: false });
    setDayStartHour(0);
  }
}

if (typeof window !== 'undefined') {
  const resync = () => { void useRoutineDayLocal.getState().sync(); };
  window.addEventListener('online', resync);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resync(); });
}
