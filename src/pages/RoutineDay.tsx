import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { Flame, Plus, X } from '../icons';
import OverlayDialog from '../components/ui/OverlayDialog';
import PeriodPage, { type BuddyReaction, type PageSky } from '../components/routineDay/PeriodPage';
import MissedBar from '../components/routineDay/MissedBar';
import ReviewRecoveryBar from '../components/routineDay/ReviewRecoveryBar';
import ItemLayer, { type OpenItem } from '../components/routineDay/ItemLayer';
import OtherRoutines from '../components/routineDay/OtherRoutines';
import { useOtherRoutines } from '../hooks/useOtherRoutines';
import { usePlanDeletionIds } from '../hooks/usePlanDeletionIds';
import { useRecordDeletionIds } from '../hooks/useRecordDeletionIds';
import { useRoutineDay } from '../hooks/useRoutineDay';
import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import { calcStreak } from '../utils/completion';
import { missedItems, periodCount, type CheckState, type DayItem } from '../lib/routineDay/dayItems';
import {
  DAY_START_CHOICES, celestialPos, PERIODS, PERIOD_LABEL, fixedSky, formatClock, isDarkSky, liveSky, mixRgb, periodFraction, periodIndex, rgb,
} from '../lib/routineDay/periods';
import { ridgeColors } from '../lib/routineDay/scenery';
import { createWheelPager } from '../lib/routineDay/wheelPager';
import { toast } from '../store/toastStore';
import '../components/routineDay/routineDay.css';

const ADD_OPTIONS = [
  { label: '습관 추가', sub: '매일·요일마다 하는 한 가지', to: '/habits/new' },
  { label: '신앙 루틴 추가', sub: '기도·말씀 같은 신앙 습관', to: '/faith-routines/new' },
  { label: '루틴 묶음 만들기', sub: '습관 여러 개를 순서대로', to: '/personal-routines/new' },
  { label: '오늘 할 일 추가', sub: '오늘 한 번 하는 일', to: '/todos/new' },
];

/** 새 디자인 루틴 화면: 아침·점심·저녁·밤 네 칸을 아래로 넘기는 하루. */
export default function RoutineDay() {
  const navigate = useNavigate();
  const day = useRoutineDay();
  const { minutes, date, dayStart, setDayStart, current, items, saveFailed } = day;
  const pendingKeys = [...useRecordDeletionIds(), ...usePlanDeletionIds()];
  const others = useOtherRoutines(date).length;
  const { habits, habitLogs } = useHabitStore();
  const { faithRoutines, logs } = useRoutineStore();
  const streak = calcStreak(faithRoutines, logs, date, habits, habitLogs).current;

  const rootRef = useRef<HTMLDivElement>(null);
  const snapRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(() => periodIndex(current));
  const [scrollPos, setScrollPos] = useState(() => periodIndex(current));
  const [dayOpen, setDayOpen] = useState(false);
  const dayTitle = useId();
  const [justChecked, setJustChecked] = useState<string | null>(null);
  const [reaction, setReaction] = useState<BuddyReaction | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [othersOpen, setOthersOpen] = useState(false);
  const [opened, setOpened] = useState<OpenItem | null>(null);
  const addTitle = useId();
  const curIdx = periodIndex(current);

  // 처음 열 때와 시간대가 바뀔 때 지금 시간대 칸으로
  useLayoutEffect(() => {
    const sn = snapRef.current;
    if (sn) sn.scrollTop = curIdx * sn.clientHeight;
  }, [curIdx]);

  const onScroll = useCallback(() => {
    const sn = snapRef.current;
    if (!sn || !sn.clientHeight) return;
    requestAnimationFrame(() => {
      setPage(Math.max(0, Math.min(3, Math.round(sn.scrollTop / sn.clientHeight))));
      setScrollPos(sn.scrollTop / sn.clientHeight);
    });
  }, []);

  // 이 화면은 바깥 문서가 스크롤되지 않게 한다. 맨 위 "전송 대기" 같은 띠가 생겨도
  // 화면 높이를 남은 자리에 맞춰, 바깥과 안쪽 칸이 따로 움직이는 이중 스크롤을 막는다.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const html = document.documentElement;
    const prev = [html.style.overflow, document.body.style.overflow];
    html.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    window.scrollTo(0, 0);
    const fit = () => {
      const top = root.getBoundingClientRect().top + window.scrollY;
      root.style.setProperty('--rd-h', `${Math.max(320, window.innerHeight - top)}px`);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(document.body);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
      [html.style.overflow, document.body.style.overflow] = prev;
    };
  }, []);

  // PC 마우스 휠·터치패드: 굴림 한 번에 한 칸 (규칙은 wheelPager). 화면 어디서 굴려도 같다.
  useEffect(() => {
    const root = rootRef.current;
    const sn = snapRef.current;
    if (!root || !sn) return;
    const pager = createWheelPager();
    let target = -1;
    let targetAt = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      // 안쪽에 따로 스크롤되는 목록(못 한 일 펼침 등)은 그 목록이 먼저 움직인다
      const inner = (e.target as Element | null)?.closest?.('[data-rd-scroll]');
      if (inner && inner.scrollHeight > inner.clientHeight) return;
      e.preventDefault();
      const now = performance.now();
      const dir = pager.step(e.deltaY, e.deltaMode, now, sn.clientHeight);
      if (!dir) return;
      const at = target >= 0 && now - targetAt < 800 ? target : Math.round(sn.scrollTop / sn.clientHeight);
      const to = Math.max(0, Math.min(3, at + dir));
      if (to === at) return;
      target = to;
      targetAt = now;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      sn.scrollTo({ top: to * sn.clientHeight, behavior: reduce ? 'auto' : 'smooth' });
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, []);

  const goPage = (i: number) => {
    const sn = snapRef.current;
    if (!sn) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    sn.scrollTo({ top: i * sn.clientHeight, behavior: reduce ? 'auto' : 'smooth' });
  };

  useEffect(() => {
    if (!reaction) return;
    const t = setTimeout(() => setReaction(null), reaction.kind === 'joy' ? 1600 : 1800);
    return () => clearTimeout(t);
  }, [reaction]);

  const react = (kind: BuddyReaction['kind'], tip?: string) => setReaction(r => ({ kind, tip, n: (r?.n ?? 0) + 1 }));

  /** 체크 상태를 바꾸고 돌멩이가 반응한다. 저장하지 못했으면 안내하고 false. */
  const mark = (item: DayItem, target: CheckState): boolean => {
    try { day.setState(item, target); }
    catch (error) { toast.error(error instanceof Error ? error.message : '저장하지 못했어요. 다시 시도해 주세요.'); return false; }
    setJustChecked(target === 'none' ? null : item.key);
    if (target === 'none') { toast.info('체크를 풀었어요'); return true; }
    if (target === 'alt') toast.success(item.altText ? `대체로 했어요: ${item.altText}` : '대체로 했어요');
    if (target === 'rest') toast.info('오늘은 쉬어 가요');
    if (item.period !== current) return true;
    // 묶음 안의 습관 하나를 했으면, 그 묶음은 나머지 습관까지 끝나야 다 한 것으로 본다
    const left = items.some(x => x.period === current && x.key !== item.key && x.state === 'none'
      && !(x.steps?.some(s => s.key === item.key) && x.steps.every(s => s.key === item.key || s.state !== 'none')));
    if (!left) { react('joy', '다 했다!'); toast.success(`${PERIOD_LABEL[current]} 다 했어요!`); }
    else if (target !== 'rest') react('hop', target === 'alt' ? '이것도 충분해요' : '좋아요!');
    return true;
  };
  const onToggle = (item: DayItem) => { mark(item, item.state === 'none' ? 'done' : 'none'); };
  const onOpen = (item: DayItem) => setOpened({ key: item.key, open: true });

  const onMove = (xs: DayItem[]) => {
    day.moveTo(xs.map(x => x.key), current);
    toast.success(xs.length > 1 ? `${xs.length}개를 ${PERIOD_LABEL[current]}으로 옮겼어요` : `${PERIOD_LABEL[current]}으로 옮겼어요`);
  };

  const onBuddy = () => {
    const left = items.filter(x => x.period === current && x.state === 'none').length;
    react('hop', `${formatClock(minutes)} · ${PERIOD_LABEL[current]} ${Math.round(periodFraction(current, minutes, dayStart) * 100)}% 지났어요${left ? ` · ${left}개 남음` : ''}`);
  };

  // 지금 칸 = 실제 시각의 하늘(계속 서서히 변함), 다른 칸 = 그 시간대 고정 색
  const live = liveSky(minutes);
  const skies: PageSky[] = PERIODS.map((k, i) => {
    if (i === curIdx) {
      // 색·별·해 색깔은 실제 시각, 자리는 시안처럼 이 시간대가 지난 만큼 칸을 가로지른다
      const at = celestialPos(k, periodFraction(k, minutes, dayStart));
      const night = k === 'night' || live.sun.opacity === 0;
      return {
        top: rgb(live.top), bottom: rgb(live.bottom), dark: isDarkSky(live.top), stars: live.stars,
        ridges: ridgeColors(k, live.bottom, isDarkSky(live.top)),
        sun: night ? undefined : { ...live.sun, ...at },
        moon: night ? { ...at, opacity: 1 } : undefined,
      };
    }
    const f = fixedSky(k);
    return { top: rgb(f.top), bottom: rgb(f.bottom), dark: isDarkSky(f.top), stars: k === 'night' ? 1 : 0, ridges: ridgeColors(k, f.bottom, isDarkSky(f.top)) };
  });
  const tops = PERIODS.map((k, i) => (i === curIdx ? live.top : fixedSky(k).top));
  const lo = Math.max(0, Math.min(3, Math.floor(scrollPos)));
  const head = mixRgb(tops[lo], tops[Math.min(3, lo + 1)], scrollPos - lo);
  const dark = isDarkSky(head);
  const missed = missedItems(items, current);

  return (
    <>
    <div ref={rootRef} className={`rd${dark ? ' is-dark' : ''}`} style={{ '--rd-head': `rgb(${head.join(',')})` } as CSSProperties}>
      <header className="rd-head">
        <div>
          <h1>오늘</h1>
          <button type="button" className="rd-dt" onClick={() => setDayOpen(true)} aria-haspopup="dialog"
            aria-label={`${format(new Date(`${date}T12:00:00`), 'M월 d일 EEEE', { locale: ko })}, 하루가 바뀌는 시각 ${dayStart}시 바꾸기`}>
            {format(new Date(`${date}T12:00:00`), 'M월 d일 EEEE', { locale: ko })}<span aria-hidden="true"> ▾</span>
          </button>
        </div>
        <div className="rd-head-r">
          <button type="button" className="rd-stk" onClick={() => navigate('/streak')} aria-label={`연속 기록 ${streak}일`}>
            <Flame size={16} strokeWidth={2} />{streak}일
          </button>
          <button type="button" className="rd-plus" onClick={() => setAddOpen(true)} aria-label="추가하기"><Plus size={22} strokeWidth={2.6} /></button>
        </div>
      </header>

      <div className="rd-tabs" role="tablist" aria-label="시간대">
        <i className="rd-knob" style={{ transform: `translateX(${page * 100}%)` }} aria-hidden="true" />
        {PERIODS.map((k, i) => {
          const c = periodCount(items, k);
          return (
            <button key={k} type="button" role="tab" aria-selected={page === i} className={page === i ? 'is-on' : ''} onClick={() => goPage(i)}>
              {PERIOD_LABEL[k]}<em>{c.done}/{c.total}</em>
            </button>
          );
        })}
      </div>

      <ReviewRecoveryBar />
      <MissedBar items={missed} current={current} onToggle={onToggle} onOpen={onOpen} onMove={onMove} />
      {saveFailed && <p role="alert" className="rd-warn">시간대를 이 기기에 저장하지 못했어요. 기기 저장 공간을 확인해 주세요.</p>}

      <div className="rd-snapw">
        <div className="rd-snap" ref={snapRef} onScroll={onScroll}>
          <div className="rd-pages">
            {PERIODS.map((k, i) => (
              <PeriodPage key={k} period={k} when={i < curIdx ? 'past' : i === curIdx ? 'now' : 'next'}
                fraction={i === curIdx ? periodFraction(k, minutes, dayStart) : 0}
                items={items.filter(x => x.period === k)} sky={skies[i]} justChecked={justChecked} pendingKeys={pendingKeys}
                reaction={i === curIdx ? reaction : null} onToggle={onToggle} onOpen={onOpen} onBuddy={onBuddy} />
            ))}
          </div>
        </div>
      </div>

    </div>

      {/* 팝업은 .rd 바깥에 둔다: 팝업 안에서 굴린 휠이 시간대 칸을 넘기지 않게 */}
      <ItemLayer day={day} opened={opened} setOpened={setOpened} pendingKeys={pendingKeys} mark={mark}
        onMoved={to => goPage(periodIndex(to))} />

      <OverlayDialog isOpen={dayOpen} onClose={() => setDayOpen(false)} labelledBy={dayTitle} className="rdi-dialog">
        <div className="flex items-center gap-2 px-5 pt-4 pb-1">
          <h2 id={dayTitle} className="min-w-0 flex-1 text-headline1 font-bold">하루가 바뀌는 시각</h2>
          <button type="button" aria-label="닫기" className="icon-button" onClick={() => setDayOpen(false)}><X size={20} /></button>
        </div>
        <p className="px-5 text-body2 text-label-alt">이 시각이 되면 새 하루가 시작돼요. 늦게 자는 편이면 새벽으로 늦춰 보세요.</p>
        <div className="rd-day-chips" role="radiogroup" aria-label="하루가 바뀌는 시각">
          {DAY_START_CHOICES.map(h => (
            <button key={h} type="button" role="radio" aria-checked={dayStart === h} className={dayStart === h ? 'is-on' : ''}
              onClick={() => { setDayStart(h); toast.success(h === 0 ? '밤 12시에 하루가 바뀌어요' : `새벽 ${h}시에 하루가 바뀌어요`); }}>
              {h === 0 ? '0시' : `${h}시`}
            </button>
          ))}
        </div>
        <p className="px-5 pb-5 text-caption1 text-label-assistive">지금은 이 기기에만 저장돼요.</p>
      </OverlayDialog>

      <OverlayDialog isOpen={addOpen} onClose={() => setAddOpen(false)} labelledBy={addTitle} className="rdi-dialog">
        <div className="flex items-center gap-2 px-5 pt-4 pb-2">
          <h2 id={addTitle} className="min-w-0 flex-1 text-headline1 font-bold">무엇을 추가할까요?</h2>
          <button type="button" aria-label="닫기" className="icon-button" onClick={() => setAddOpen(false)}><X size={20} /></button>
        </div>
        <div className="px-3 pb-5">
          {ADD_OPTIONS.map(o => (
            <button key={o.to} type="button" onClick={() => { setAddOpen(false); navigate(o.to); }}
              className="flex min-h-14 w-full flex-col items-start justify-center rounded-xl px-3 py-2 text-left hover:bg-fill">
              <span className="text-body1 font-bold text-label">{o.label}</span>
              <span className="text-caption1 text-label-alt">{o.sub}</span>
            </button>
          ))}
          <div className="mx-3 my-2 border-t border-line-soft" />
          {others > 0 && <button type="button" className="rdi-row" onClick={() => { setAddOpen(false); setOthersOpen(true); }}><span>오늘 안 하는 루틴</span><small>{others}개 ›</small></button>}
          <button type="button" className="rdi-row" onClick={() => { setAddOpen(false); navigate('/faith-notes'); }}><span>말씀·기도 기록</span><small>›</small></button>
        </div>
      </OverlayDialog>
      <OtherRoutines isOpen={othersOpen} date={date} onClose={() => setOthersOpen(false)} onBack={() => { setOthersOpen(false); setAddOpen(true); }} />
    </>
  );
}
