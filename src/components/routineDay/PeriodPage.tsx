import type { CSSProperties, JSX } from 'react';
import type { DayItem } from '../../lib/routineDay/dayItems';
import { PERIOD_LABEL, type Period } from '../../lib/routineDay/periods';
import type { RidgeColor } from '../../lib/routineDay/scenery';
import { Hills, Moon, Sun, Trail } from './Scenery';
import pebIdle from '../../assets/pebble/idle.webp';
import pebSleepy from '../../assets/pebble/sleepy.webp';
import pebHop from '../../assets/pebble/hop.webp';
import pebProud from '../../assets/pebble/proud.webp';

/** 칸 머리 그림 (시안 그대로) */
const ICON: Record<Period, JSX.Element> = {
  am: (
    <svg viewBox="0 0 26 26" fill="none"><circle cx="13" cy="16" r="5" fill="#D9D6CF" /><path d="M4 20h18" stroke="#9DCB3E" strokeWidth="2" strokeLinecap="round" /><path d="M13 6v3M6.5 9l2 2M19.5 9l-2 2" stroke="#8C8983" strokeWidth="1.8" strokeLinecap="round" /></svg>
  ),
  noon: (
    <svg viewBox="0 0 26 26" fill="none"><circle cx="13" cy="13" r="5.5" fill="#D9D6CF" /><path d="M13 2.5v3M13 20.5v3M2.5 13h3M20.5 13h3M5.6 5.6l2.1 2.1M18.3 18.3l2.1 2.1M5.6 20.4l2.1-2.1M18.3 7.7l2.1-2.1" stroke="#8C8983" strokeWidth="1.8" strokeLinecap="round" /></svg>
  ),
  ev: (
    <svg viewBox="0 0 26 26" fill="none"><path d="M6 18a7 7 0 0 1 14 0z" fill="#8C8983" /><path d="M3 18h20M7 21.5h12" stroke="#6B6862" strokeWidth="1.8" strokeLinecap="round" /><path d="M13 5v3M6 9l1.6 1.6M20 9l-1.6 1.6" stroke="#8C8983" strokeWidth="1.8" strokeLinecap="round" /></svg>
  ),
  night: (
    <svg viewBox="0 0 26 26" fill="none"><path d="M17.5 17.5A8 8 0 0 1 9 5a8 8 0 1 0 8.5 12.5z" fill="#E4E1DA" stroke="#8C8983" strokeWidth="1.5" /><circle cx="19" cy="7" r="1.3" fill="#9DCB3E" /><circle cx="22" cy="11.5" r="1" fill="#9DCB3E" /></svg>
  ),
};

export interface BuddyReaction { kind: 'hop' | 'joy'; tip?: string; n: number }

/** 이 칸의 하늘: 지금 칸은 실제 시각의 색·해·달·별, 다른 칸은 그 시간대 고정 색 */
export interface PageSky {
  top: string;
  bottom: string;
  dark: boolean;
  stars: number;
  ridges: RidgeColor[];
  sun?: { x: number; y: number; opacity: number; color: string };
  moon?: { x: number; y: number; opacity: number };
}

interface Props {
  period: Period;
  /** 이 칸이 지금 시간대보다 앞(past)·지금(now)·뒤(next) 중 어디인지 */
  when: 'past' | 'now' | 'next';
  /** 지금 시간대가 지난 정도 0~1 (when === 'now'일 때만 씀) */
  fraction: number;
  items: DayItem[];
  sky: PageSky;
  justChecked: string | null;
  reaction: BuddyReaction | null;
  /** 서버가 삭제를 확인하는 중인 항목 */
  pendingKeys: string[];
  onToggle: (item: DayItem) => void;
  /** 이름을 눌러 팝업 열기 */
  onOpen: (item: DayItem) => void;
  onBuddy: () => void;
}

const CHECK = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;

function stateNote(item: DayItem, missed: boolean) {
  if (item.state === 'done') return <small><b className="rd-sb">완료</b>{item.at}</small>;
  if (item.state === 'alt') return <small><b className="rd-sb">대체</b>{item.altText}</small>;
  if (item.state === 'rest') return <small><b className="rd-sb">쉼</b>오늘은 쉬어요</small>;
  if (missed) return <small className="rd-miss">못 했어요</small>;
  if (item.source === 'bundle') {
    const steps = item.steps ?? [], done = steps.filter(x => x.state !== 'none').length;
    return <small>습관 {done ? `${done}/${steps.length}` : steps.length}개</small>;
  }
  if (item.hasMemo) return <small>기록 남김</small>;
  return null;
}

function Row({ item, missed, just, pending, onToggle, onOpen }: { item: DayItem; missed: boolean; just: boolean; pending: boolean; onToggle: () => void; onOpen: () => void }) {
  const checked = item.state !== 'none';
  const cls = ['rd-ev', item.kind === 'todo' ? 'is-todo' : 'is-routine', `is-${item.state}`, missed ? 'is-missed' : '', just ? 'is-just' : ''].join(' ');
  return (
    <div className={cls}>
      <button type="button" className="rd-nm" onClick={onOpen} aria-haspopup="dialog">{item.title}{pending ? <small>삭제 확인 중</small> : stateNote(item, missed)}</button>
      <button type="button" className="rd-cc" disabled={pending} onClick={onToggle} aria-pressed={checked}
        aria-label={`${item.title} ${checked ? '체크 풀기' : '체크'}`}>
        <span>{CHECK}</span>
      </button>
    </div>
  );
}

function Column({ kind, items, missed, justChecked, pendingKeys, onToggle, onOpen }: { kind: 'routine' | 'todo'; items: DayItem[]; missed: boolean } & Pick<Props, 'justChecked' | 'pendingKeys' | 'onToggle' | 'onOpen'>) {
  return (
    <div className={`rd-col ${kind === 'todo' ? 'is-todo' : 'is-routine'}`}>
      <h3><i aria-hidden="true" />{kind === 'todo' ? '할 일' : '루틴'}</h3>
      {items.length === 0 && <p className="rd-empty">없어요</p>}
      {items.map(item => <Row key={item.key} item={item} missed={missed && item.state === 'none'} just={justChecked === item.key}
        pending={pendingKeys.includes(item.key)} onToggle={() => onToggle(item)} onOpen={() => onOpen(item)} />)}
    </div>
  );
}

function Track({ period, when, fraction, dark, reaction, onBuddy }: Pick<Props, 'period' | 'when' | 'fraction' | 'reaction' | 'onBuddy'> & { dark: boolean }) {
  const fill = when === 'past' ? 1 : when === 'now' ? fraction : 0;
  const base = period === 'night' ? pebSleepy : pebIdle;
  const face = reaction ? (reaction.kind === 'joy' ? pebProud : pebHop) : base;
  return (
    <div className="rd-mid">
      <Trail walked={fill} dark={dark} moonAbove={period === 'night'} />
      {when === 'now' && (
        <button type="button" className="rd-buddy" style={{ top: `calc(30px + (100% - 46px) * ${fraction.toFixed(3)})` }}
          onClick={onBuddy} aria-label="온주 돌멩이, 지금 시간 보기">
          <span key={reaction?.n ?? 0} className={`rd-bb${reaction ? ` is-${reaction.kind}` : ''}`}><img src={face} alt="" draggable={false} /></span>
          {reaction?.tip && <span key={`t${reaction.n}`} className="rd-tip" role="status">{reaction.tip}</span>}
        </button>
      )}
    </div>
  );
}

export default function PeriodPage({ period, when, fraction, items, sky, justChecked, reaction, pendingKeys, onToggle, onOpen, onBuddy }: Props) {
  const done = items.filter(x => x.state !== 'none').length;
  const style = { '--rd-top': sky.top, '--rd-bottom': sky.bottom, '--rd-stars': sky.stars } as CSSProperties;
  return (
    <section className={`rd-page${sky.dark ? ' is-dark' : ''}`} data-p={period} style={style} aria-label={`${PERIOD_LABEL[period]} ${done}/${items.length}`}>
      <i className="rd-stars" aria-hidden="true" />
      {sky.sun && sky.sun.opacity > 0 && (
        <i aria-hidden="true" className="rd-cel is-sun"
          style={{ left: `${sky.sun.x * 100}%`, top: `${sky.sun.y * 100}%`, opacity: sky.sun.opacity }}><Sun color={sky.sun.color} /></i>
      )}
      {sky.moon && sky.moon.opacity > 0 && (
        <i aria-hidden="true" className="rd-cel is-moon" style={{ left: `${sky.moon.x * 100}%`, top: `max(${sky.moon.y * 100}%, var(--rd-moon-min))`, opacity: sky.moon.opacity }}><Moon /></i>
      )}
      <Hills colors={sky.ridges} />
      <div className="rd-pgh">
        <span className="rd-pic" aria-hidden="true">{ICON[period]}</span>
        <h2>{PERIOD_LABEL[period]}{when === 'now' && <span className="rd-nowb">지금</span>}</h2>
        <b className={`rd-cnt${items.length && done === items.length ? ' is-all' : ''}`}>{done}/{items.length}</b>
      </div>
      <div className="rd-cols">
        <Column kind="routine" items={items.filter(x => x.kind === 'routine')} missed={when === 'past'} justChecked={justChecked} pendingKeys={pendingKeys} onToggle={onToggle} onOpen={onOpen} />
        <Track period={period} when={when} fraction={fraction} dark={sky.dark} reaction={reaction} onBuddy={onBuddy} />
        <Column kind="todo" items={items.filter(x => x.kind === 'todo')} missed={when === 'past'} justChecked={justChecked} pendingKeys={pendingKeys} onToggle={onToggle} onOpen={onOpen} />
      </div>
    </section>
  );
}
