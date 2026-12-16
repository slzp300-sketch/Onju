// 사용자가 카드에서 승인한 AI 비서 제안을 앱의 기존 저장 경로(스토어 → 아웃박스 → save_* RPC)로 반영하고 되돌린다.
// 서버가 검사해 돌려준 변경만 받지만, 그 사이 이 기기의 기록이 달라졌을 수 있어 반영 직전에 한 번 더 대조한다.
import type { ChangeAction, GoalFields, PracticeFields } from '../../supabase/functions/onju-assistant/actions.ts';
import { useAuthStore } from '../store/authStore';
import { useGoalStore } from '../store/goalStore';
import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import type { DailyRoutine, Habit, MonthlyGoal } from '../types';
import { today } from '../utils/date';
import { canLinkMonthlyGoal } from '../utils/goalRules';
import { newId } from '../utils/id';

/** 되돌리기에 필요한 것. 화면이 메시지와 함께 들고 있다가 되돌리기를 누르면 넘긴다. */
export type UndoStep =
  | { type: 'archive_created'; target: 'habit' | 'routine'; id: string; revision: string; title: string }
  | { type: 'restore_fields'; target: 'habit' | 'routine'; id: string; revision: string; title: string; fields: PracticeFields }
  | { type: 'unarchive'; target: 'habit' | 'routine'; id: string; revision: string; title: string }
  | { type: 'delete_created_goal'; id: string; revision: string; title: string }
  | { type: 'restore_goal_fields'; id: string; revision: string; title: string; fields: GoalFields }

export interface ApplyResult {
  ok: boolean;
  /** 반영한 변경의 되돌리기 단계(반영한 순서). 일부만 반영되고 실패했을 때도 반영된 만큼 들어 있다. */
  undo: UndoStep[];
  /** 실패했을 때 사용자에게 보여 줄 안내문 */
  message?: string;
  /** 이 기기에서 이미 반영을 시작한 제안이라 다시 반영하지 않았다. 서버에 failed를 알리지 않는다. */
  already?: boolean;
}

export interface UndoResult { undone: number; skipped: string[] }

// 반영을 시작한 제안 id를 계정별로 기기에 남긴다. 승인 응답이 끊겨 같은 목록을 다시 받아도 두 번 반영하지 않기 위해서다.
const APPLIED_KEY = 'onju-assistant-applied:';
const APPLIED_KEEP = 50;
function appliedIds(ownerId: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(APPLIED_KEY + ownerId) ?? '[]');
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch { return []; }
}
/** 이 기기에서 이미 반영을 시작한 제안인지. */
export const wasAssistantProposalApplied = (proposalId: string, ownerId: string) => appliedIds(ownerId).includes(proposalId);
/** 기기에 남기지 못하면(저장 공간 등) 예외가 나고, 그때는 반영하지 않는다. */
function markApplied(proposalId: string, ownerId: string) {
  localStorage.setItem(APPLIED_KEY + ownerId, JSON.stringify([...appliedIds(ownerId), proposalId].slice(-APPLIED_KEEP)));
}

const CHANGED = '그 사이 기록이 바뀌어서 반영하지 않았어요. 다시 말씀해 주세요.';
const WRONG_ACCOUNT = '로그인한 계정이 바뀌어서 반영하지 않았어요.';
const ALREADY = '이미 반영한 제안이에요. 목록에서 확인해 주세요.';
const NOT_SAVED = '반영하지 못했어요. 잠시 후 다시 시도해 주세요.';

const sameDays = (a: number[], b: number[]) => a.length === b.length && a.every((d, i) => d === b[i]);
const frequencyOf = (days: number[]): 'daily' | 'weekdays' | 'weekends' | null =>
  days.length === 7 ? 'daily' : sameDays(days, [1, 2, 3, 4, 5]) ? 'weekdays' : sameDays(days, [0, 6]) ? 'weekends' : null;
const habitSchedule = (days: number[]): Pick<Habit, 'frequency' | 'customDays'> => {
  const frequency = frequencyOf(days);
  return frequency ? { frequency, customDays: undefined } : { frequency: 'custom', customDays: days };
};
const routineSchedule = (days: number[]): DailyRoutine['frequency'] => frequencyOf(days) ?? days;
const daysOf = (item: Habit | DailyRoutine): number[] => {
  const f = item.frequency;
  if (Array.isArray(f)) return [...f].sort((a, b) => a - b);
  if (f === 'daily') return [0, 1, 2, 3, 4, 5, 6];
  if (f === 'weekdays') return [1, 2, 3, 4, 5];
  if (f === 'weekends') return [0, 6];
  return [...('customDays' in item ? item.customDays ?? [] : [])].sort((a, b) => a - b);
};

const habits = () => useHabitStore.getState();
const routines = () => useRoutineStore.getState();
const goals = () => useGoalStore.getState();
const findHabit = (id: string) => habits().habits.find(h => h.id === id);
const findRoutine = (id: string) => { const s = routines(); return [...s.personalRoutines, ...s.faithRoutines].find(r => r.id === id); };
const findPractice = (target: 'habit' | 'routine', id: string) => target === 'habit' ? findHabit(id) : findRoutine(id);
const findGoal = (id: string) => goals().monthlyGoals.find(g => g.id === id);
const sameAccount = (ownerId: string) => !!ownerId && useAuthStore.getState().user?.id === ownerId;

/** 서버가 제안을 만들 때 본 값(before)이 이 기기의 지금 값과 같은지. */
function practiceMatches(item: Habit | DailyRoutine, before: PracticeFields): boolean {
  return (before.title === undefined || item.title === before.title)
    && (before.emoji === undefined || (item.emoji ?? '') === before.emoji)
    && (before.when === undefined || (item.when ?? '') === before.when)
    && (before.twoMinuteHabit === undefined || (item.twoMinuteHabit ?? '') === before.twoMinuteHabit)
    && (before.days === undefined || sameDays(daysOf(item), before.days));
}
function goalMatches(goal: MonthlyGoal, before: GoalFields): boolean {
  return (before.title === undefined || goal.title === before.title)
    && (before.description === undefined || (goal.description ?? '') === before.description);
}

function practicePatch(target: 'habit' | 'routine', fields: PracticeFields) {
  const text = {
    ...(fields.title !== undefined ? { title: fields.title } : {}),
    ...(fields.emoji !== undefined ? { emoji: fields.emoji } : {}),
    ...(fields.when !== undefined ? { when: fields.when } : {}),
    ...(fields.twoMinuteHabit !== undefined ? { twoMinuteHabit: fields.twoMinuteHabit || undefined } : {}),
  };
  if (fields.days === undefined) return text;
  return target === 'habit' ? { ...text, ...habitSchedule(fields.days) } : { ...text, frequency: routineSchedule(fields.days) };
}
function updatePractice(target: 'habit' | 'routine', id: string, fields: PracticeFields): string {
  const patch = practicePatch(target, fields);
  if (target === 'habit') habits().updateHabit(id, patch as Partial<Habit>); else routines().updateRoutine(id, patch as Parameters<ReturnType<typeof routines>['updateRoutine']>[1]);
  return findPractice(target, id)?.revision ?? '';
}
function goalPatch(fields: GoalFields): Partial<MonthlyGoal> {
  return {
    // 앱에서는 목표 이름과 "나는 …하는 사람이야" 문장이 같은 값이다.
    ...(fields.title !== undefined ? { title: fields.title, toBeStatement: fields.title } : {}),
    // 기간은 여기서 바꾸지 않는다(변경 전/후 진척 확인이 필요해 앱의 목표 수정 화면에서만 바꾼다).
    ...(fields.description !== undefined ? { description: fields.description || undefined } : {}),
  };
}

/** 하나라도 지금 기록과 맞지 않으면 아무것도 반영하지 않는다. */
function precheck(actions: ChangeAction[]): boolean {
  const date = today();
  let newGoals = 0;
  for (const a of actions) {
    if (a.type === 'create_practice') {
      const goal = a.goalId ? findGoal(a.goalId) : undefined;
      if (a.goalId && (!goal || !canLinkMonthlyGoal(goal, a.kind === 'habit' ? 'personal' : 'faith', date))) return false;
    } else if (a.type === 'update_practice') {
      const item = findPractice(a.target, a.id);
      if (!item || item.archivedAt || !practiceMatches(item, a.before)) return false;
    } else if (a.type === 'archive_practice') {
      const item = findPractice(a.target, a.id);
      if (!item || item.archivedAt) return false;
    } else if (a.type === 'create_goal') {
      newGoals += 1;
    } else {
      const goal = findGoal(a.id);
      if (!goal || !goalMatches(goal, a.before)) return false;
    }
  }
  const { monthlyGoals, goalSlots } = goals();
  return newGoals === 0 || monthlyGoals.filter(g => g.endDate >= date).length + newGoals <= goalSlots;
}

function applyOne(a: ChangeAction): UndoStep {
  const createdAt = new Date().toISOString();
  if (a.type === 'create_practice') {
    const id = newId();
    const extra = { ...(a.twoMinuteHabit ? { twoMinuteHabit: a.twoMinuteHabit } : {}), ...(a.goalId ? { goalId: a.goalId } : {}) };
    if (a.kind === 'habit') {
      const schedule = habitSchedule(a.days);
      habits().addHabit({ id, userId: '', createdAt, title: a.title, emoji: a.emoji, frequency: schedule.frequency,
        ...(schedule.customDays ? { customDays: schedule.customDays } : {}), when: a.when, ...extra });
    } else {
      routines().addRoutine({ id, userId: '', type: 'faith', isActive: true, order: routines().faithRoutines.length, createdAt,
        title: a.title, emoji: a.emoji, frequency: routineSchedule(a.days), when: a.when, ...extra });
    }
    const target = a.kind === 'habit' ? 'habit' : 'routine';
    return { type: 'archive_created', target, id, revision: findPractice(target, id)?.revision ?? '', title: a.title };
  }
  if (a.type === 'update_practice') {
    return { type: 'restore_fields', target: a.target, id: a.id, revision: updatePractice(a.target, a.id, a.after), title: a.title, fields: a.before };
  }
  if (a.type === 'archive_practice') {
    if (a.target === 'habit') habits().removeHabit(a.id); else routines().removeRoutine(a.id);
    return { type: 'unarchive', target: a.target, id: a.id, revision: findPractice(a.target, a.id)?.revision ?? '', title: a.title };
  }
  if (a.type === 'create_goal') {
    const id = newId();
    goals().addMonthlyGoal({ id, userId: '', title: a.title, toBeStatement: a.title, month: Number(a.startDate.slice(5, 7)), year: Number(a.startDate.slice(0, 4)),
      startDate: a.startDate, endDate: a.endDate, status: 'active', createdAt, category: a.category, ...(a.description ? { description: a.description } : {}) });
    return { type: 'delete_created_goal', id, revision: findGoal(id)?.revision ?? '', title: a.title };
  }
  goals().updateMonthlyGoal(a.id, goalPatch(a.after));
  return { type: 'restore_goal_fields', id: a.id, revision: findGoal(a.id)?.revision ?? '', title: a.title, fields: a.before };
}

/**
 * 승인된 변경을 반영한다. ownerId는 승인을 누른 순간 로그인해 있던 계정, proposalId는 승인한 제안이다.
 * ok면 화면은 서버에 'applied'를, ok가 false면(already 제외) 'failed'를 알린다(reportAssistantProposal).
 * undo가 있으면 되돌리기를 제안한다. 같은 제안은 이 기기에서 한 번만 반영한다.
 */
export function applyAssistantChanges(actions: ChangeAction[], ownerId: string, proposalId: string): ApplyResult {
  if (!sameAccount(ownerId)) return { ok: false, undo: [], message: WRONG_ACCOUNT };
  if (wasAssistantProposalApplied(proposalId, ownerId)) return { ok: false, undo: [], message: ALREADY, already: true };
  if (!actions.length || !precheck(actions)) return { ok: false, undo: [], message: CHANGED };
  try { markApplied(proposalId, ownerId); } catch { return { ok: false, undo: [], message: NOT_SAVED }; }
  const undo: UndoStep[] = [];
  try {
    for (const action of actions) undo.push(applyOne(action));
  } catch {
    // 스토어가 거절했다(기기 보관 실패, 같은 항목 저장 대기 등). 앞에서 반영된 것은 undo에 남아 있다.
    return { ok: false, undo, message: undo.length ? '일부만 반영했어요. 목록에서 확인해 주세요.' : NOT_SAVED };
  }
  return { ok: true, undo };
}

function undoOne(step: UndoStep): boolean {
  if (step.type === 'delete_created_goal' || step.type === 'restore_goal_fields') {
    const goal = findGoal(step.id);
    // 반영한 뒤 사용자가 직접 고친 것은 덮지 않는다.
    if (!goal || goal.revision !== step.revision) return false;
    if (step.type === 'delete_created_goal') goals().removeMonthlyGoal(step.id, goal); else goals().updateMonthlyGoal(step.id, goalPatch(step.fields));
    return true;
  }
  const item = findPractice(step.target, step.id);
  if (!item || item.revision !== step.revision) return false;
  if (step.type === 'restore_fields') updatePractice(step.target, step.id, step.fields);
  else if (step.type === 'unarchive') { if (step.target === 'habit') habits().restoreHabit(step.id); else routines().restoreRoutine(step.id); }
  else if (step.target === 'habit') habits().removeHabit(step.id); else routines().removeRoutine(step.id);
  return true;
}

/**
 * 반영의 역순으로 되돌린다. 새로 만든 습관·루틴은 지우지 않고 보관하고(앱에 삭제가 없다), 새로 만든 목표는 삭제를 요청한다.
 * 그 뒤 사용자가 직접 고친 항목은 건드리지 않고 skipped에 이름을 담는다. 하나라도 되돌렸으면 화면은 서버에 'undone'을 알린다.
 */
export function undoAssistantChanges(steps: UndoStep[], ownerId: string): UndoResult {
  const result: UndoResult = { undone: 0, skipped: [] };
  if (!sameAccount(ownerId)) return { undone: 0, skipped: steps.map(s => s.title) };
  for (const step of [...steps].reverse()) {
    let done: boolean;
    try { done = undoOne(step); } catch { done = false; }
    if (done) result.undone += 1; else result.skipped.push(step.title);
  }
  return result;
}
