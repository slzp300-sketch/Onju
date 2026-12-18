import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { Flame, Plus, X } from '../icons';
import OverlayDialog from '../components/ui/OverlayDialog';
import PeriodPage, { type BuddyReaction, type PageSky } from '../components/routineDay/PeriodPage';
import MissedBar from '../components/routineDay/MissedBar';
import { useRoutineDay } from '../hooks/useRoutineDay';
import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import { calcStreak } from '../utils/completion';
import { missedItems, periodCount, type DayItem } from '../lib/routineDay/dayItems';
import {
  DAY_START_CHOICES, celestialPos, PERIODS, PERIOD_LABEL, fixedSky, formatClock, isDarkSky, liveSky, mixRgb, periodFraction, periodIndex, rgb,
} from '../lib/routineDay/periods';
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
  const { minutes, date, dayStart, setDayStart, current, items, toggle, moveToNow, saveFailed } = useRoutineDay();
  const { habits, habitLogs } = useHabitStore();
  const { faithRoutines, logs } = useRoutineStore();
  const streak = calcStreak(faithRoutines, logs, date, habits, habitLogs).current;

  const snapRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(() => periodIndex(current));
  const [scrollPos, setScrollPos] = useState(() => periodIndex(current));
  const [dayOpen, setDayOpen] = useState(false);
  const dayTitle = useId();
  const [justChecked, setJustChecked] = useState<string | null>(null);
  const [reaction, setReaction] = useState<BuddyReaction | null>(null);
  const [addOpen, setAddOpen] = useState(false);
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

  // PC 마우스 휠: 한 칸씩 넘긴다. (휠 한 번은 칸 높이보다 짧아서 그냥 두면 제자리로 튕겨 떨려 보인다)
  useEffect(() => {
    const sn = snapRef.current;
    if (!sn) return;
    let sum = 0;
    let quietAt = 0;
    let lockUntil = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      const now = performance.now();
      if (now < lockUntil) { lockUntil = Math.max(lockUntil, now + 140); return; }
      if (now - quietAt > 220) sum = 0;
      quietAt = now;
      sum += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * sn.clientHeight : e.deltaY;
      if (Math.abs(sum) < 40) return;
      const at = Math.round(sn.scrollTop / sn.clientHeight);
      const to = Math.max(0, Math.min(3, at + (sum > 0 ? 1 : -1)));
      sum = 0;
      lockUntil = now + 600;
      if (to !== at) {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        sn.scrollTo({ top: to * sn.clientHeight, behavior: reduce ? 'auto' : 'smooth' });
      }
    };
    sn.addEventListener('wheel', onWheel, { passive: false });
    return () => sn.removeEventListener('wheel', onWheel);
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

  const onToggle = (item: DayItem) => {
    const checked = toggle(item);
    setJustChecked(checked ? item.key : null);
    if (!checked) { toast.info('체크를 풀었어요'); return; }
    if (item.period !== current) return;
    const rest = items.filter(x => x.period === current && x.key !== item.key && x.state === 'none');
    if (rest.length === 0) { react('joy', '다 했다!'); toast.success(`${PERIOD_LABEL[current]} 다 했어요!`); }
    else react('hop', '좋아요!');
  };

  const onMove = (xs: DayItem[]) => {
    moveToNow(xs.map(x => x.key));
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
        sun: night ? undefined : { ...live.sun, ...at },
        moon: night ? { ...at, opacity: 1 } : undefined,
      };
    }
    const f = fixedSky(k);
    return { top: rgb(f.top), bottom: rgb(f.bottom), dark: isDarkSky(f.top), stars: k === 'night' ? 1 : 0 };
  });
  const tops = PERIODS.map((k, i) => (i === curIdx ? live.top : fixedSky(k).top));
  const lo = Math.max(0, Math.min(3, Math.floor(scrollPos)));
  const head = mixRgb(tops[lo], tops[Math.min(3, lo + 1)], scrollPos - lo);
  const dark = isDarkSky(head);
  const missed = missedItems(items, current);

  return (
    <div className={`rd${dark ? ' is-dark' : ''}`} style={{ '--rd-head': `rgb(${head.join(',')})` } as CSSProperties}>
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

      <MissedBar items={missed} current={current} onToggle={onToggle} onMove={onMove} />
      {saveFailed && <p role="alert" className="rd-warn">시간대를 이 기기에 저장하지 못했어요. 기기 저장 공간을 확인해 주세요.</p>}

      <div className="rd-snapw">
        <div className="rd-snap" ref={snapRef} onScroll={onScroll}>
          <div className="rd-pages">
            {PERIODS.map((k, i) => (
              <PeriodPage key={k} period={k} when={i < curIdx ? 'past' : i === curIdx ? 'now' : 'next'}
                fraction={i === curIdx ? periodFraction(k, minutes, dayStart) : 0}
                items={items.filter(x => x.period === k)} sky={skies[i]} justChecked={justChecked}
                reaction={i === curIdx ? reaction : null} onToggle={onToggle} onBuddy={onBuddy} />
            ))}
          </div>
        </div>
      </div>

      <OverlayDialog isOpen={dayOpen} onClose={() => setDayOpen(false)} labelledBy={dayTitle} variant="sheet">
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

      <OverlayDialog isOpen={addOpen} onClose={() => setAddOpen(false)} labelledBy={addTitle} variant="sheet">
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
        </div>
      </OverlayDialog>
    </div>
  );
}
