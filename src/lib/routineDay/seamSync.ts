/**
 * 루틴 화면 값(시간대·그날만 옮김·하루 바뀌는 시각)을 서버와 맞추는 계산. 순수 함수만 둔다.
 *
 * 기기의 값이 먼저다(오프라인에서도 바로 보인다). 서버에 있다고 확인한 값(`synced`)과 다른 것만 올리고,
 * 서버는 더 늦게 바꾼 쪽을 남긴 뒤 이 계정의 현재 값을 돌려준다(`sync_routine_day`).
 * 바꾼 시각을 모르는 값(DB가 생기기 전에 기기에만 있던 값)은 서버에 값이 없을 때만 올라간다.
 */
import { PERIODS, type Period } from './periods';

export interface SeamData {
  v: 1;
  /** 항목의 기본 시간대. 열쇠: `habit:<id>` · `bundle:<id>` · `faith:<id>` · `todo:<id>` */
  slots: Record<string, Period>;
  /** 그날만 옮긴 시간대. 날짜(YYYY-MM-DD) → 항목 → 시간대 */
  moves: Record<string, Record<string, Period>>;
  /** 서버가 준비되기 전에 기기에만 남긴 신앙 루틴 '대체'. 준비되면 수행 기록으로 옮기고 비운다. */
  faithAlt: Record<string, string[]>;
  /** 하루가 바뀌는 시각 0~6시 (없으면 0시) */
  dayStart?: number;
  /** 이 기기에서 바꾼 시각(ms). 열쇠: 항목 열쇠 · `날짜|항목 열쇠` · `dayStart`. 없으면 시각을 모르는 예전 값. */
  at?: Record<string, number>;
  /** 서버에 있다고 확인한 값. 기기 값이 이것과 같으면 올릴 것이 없다. */
  synced?: { slots: Record<string, Period>; moves: Record<string, Period>; dayStart?: number };
  /** 서버가 이 값들을 받을 수 있음을 확인했다(DB 변경이 적용됨). */
  server?: true;
}

interface ServerItem { kind: string; id: string; slot: string; day?: string }
export interface ServerState { slots: ServerItem[]; moves: ServerItem[]; dayStart: number | null }
interface Outgoing {
  p_slots: { kind: string; id: string; slot: Period; at?: string }[];
  p_moves: { kind: string; id: string; day: string; slot: Period; at?: string }[];
  p_day_start: { hour: number; at?: string } | null;
  p_since: string;
}

const KINDS = ['habit', 'bundle', 'faith', 'todo'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isPeriod = (value: unknown): value is Period => PERIODS.includes(value as Period);
const moveKey = (day: string, key: string) => `${day}|${key}`;

/** `habit:<uuid>` → 서버에 보낼 종류와 id. 서버가 받을 수 없는 열쇠면 null (기기에만 둔다). */
function parseKey(key: string): { kind: string; id: string } | null {
  const cut = key.indexOf(':');
  const kind = key.slice(0, cut), id = key.slice(cut + 1);
  return cut > 0 && KINDS.includes(kind) && UUID.test(id) ? { kind, id } : null;
}

function flatMoves(moves: SeamData['moves']): Record<string, Period> {
  const flat: Record<string, Period> = {};
  for (const [day, items] of Object.entries(moves)) for (const [key, slot] of Object.entries(items)) flat[moveKey(day, key)] = slot;
  return flat;
}

const stamp = (data: SeamData, key: string) => {
  const ms = data.at?.[key];
  return typeof ms === 'number' && Number.isFinite(ms) ? { at: new Date(ms).toISOString() } : {};
};

/** 서버에 올릴 것(서버 값과 다른 것만). `since` 이후의 '그날만 옮김'을 돌려받는다. */
export function outgoing(data: SeamData, since: string): Outgoing {
  const known = data.synced ?? { slots: {}, moves: {} };
  const p_slots: Outgoing['p_slots'] = [];
  for (const [key, slot] of Object.entries(data.slots)) {
    const item = parseKey(key);
    if (item && isPeriod(slot) && known.slots[key] !== slot) p_slots.push({ ...item, slot, ...stamp(data, key) });
  }
  const p_moves: Outgoing['p_moves'] = [];
  for (const [day, items] of Object.entries(data.moves)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < since) continue;
    for (const [key, slot] of Object.entries(items)) {
      const item = parseKey(key), full = moveKey(day, key);
      if (item && isPeriod(slot) && known.moves[full] !== slot) p_moves.push({ ...item, day, slot, ...stamp(data, full) });
    }
  }
  const p_day_start = data.dayStart !== undefined && known.dayStart !== data.dayStart
    ? { hour: data.dayStart, ...stamp(data, 'dayStart') } : null;
  // 서버 한 번에 500개까지. 남은 것은 다음 번에 올라간다.
  return { p_slots: p_slots.slice(0, 500), p_moves: p_moves.slice(0, 500), p_day_start, p_since: since };
}

export function hasOutgoing(out: Outgoing) {
  return out.p_slots.length > 0 || out.p_moves.length > 0 || out.p_day_start !== null;
}

/**
 * 서버 응답을 기기 값에 합친다.
 *  - 보내는 사이 기기에서 또 바꾼 값(`before`와 다름)은 그대로 두고 다음에 다시 올린다.
 *  - 그 밖에는 서버 값을 따른다(다른 기기에서 더 늦게 바꾼 값 포함).
 *  - 전에 서버에 있었는데 이제 없는 값은 지운다. 한 번도 올라가지 못한 값은 남긴다.
 */
export function mergeServer(before: SeamData, current: SeamData, server: ServerState, since: string): SeamData {
  const known = before.synced ?? { slots: {}, moves: {} };
  const serverSlots: Record<string, Period> = {};
  for (const s of server.slots ?? []) if (isPeriod(s.slot)) serverSlots[`${s.kind}:${s.id}`] = s.slot;
  const serverMoves: Record<string, Period> = {};
  for (const m of server.moves ?? []) if (isPeriod(m.slot) && m.day) serverMoves[moveKey(m.day, `${m.kind}:${m.id}`)] = m.slot;

  const pick = (local: Record<string, Period>, sent: Record<string, Period>, remote: Record<string, Period>, was: Record<string, Period>, inScope: (key: string) => boolean) => {
    const next: Record<string, Period> = {};
    for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      if (local[key] !== sent[key] || !inScope(key)) { if (local[key]) next[key] = local[key]; }
      else if (remote[key]) next[key] = remote[key];
      else if (local[key] && !(key in was)) next[key] = local[key];
    }
    return next;
  };

  const slots = pick(current.slots, before.slots, serverSlots, known.slots, () => true);
  // 서버는 since 이후의 옮김만 돌려준다. 그보다 오래된 기기 값은 건드리지 않는다.
  const flat = pick(flatMoves(current.moves), flatMoves(before.moves), serverMoves, known.moves, key => key.slice(0, 10) >= since);
  const moves: SeamData['moves'] = {};
  for (const [full, slot] of Object.entries(flat)) {
    const day = full.slice(0, 10), key = full.slice(11);
    (moves[day] ??= {})[key] = slot;
  }

  const serverDay = Number.isInteger(server.dayStart) && server.dayStart! >= 0 && server.dayStart! <= 6 ? server.dayStart! : undefined;
  const dayStart = current.dayStart !== before.dayStart ? current.dayStart : serverDay ?? current.dayStart;

  const next: SeamData = {
    v: 1, slots, moves, faithAlt: current.faithAlt, at: current.at, server: true,
    synced: { slots: serverSlots, moves: serverMoves, ...(serverDay !== undefined ? { dayStart: serverDay } : {}) },
  };
  if (dayStart !== undefined) next.dayStart = dayStart;
  return next;
}
