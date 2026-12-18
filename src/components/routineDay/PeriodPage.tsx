import type { CSSProperties } from 'react';
import { Sunrise, Sun, Sunset, Moon } from '../../icons';
import type { DayItem } from '../../lib/routineDay/dayItems';
import { PERIOD_LABEL, type Period } from '../../lib/routineDay/periods';
import pebIdle from '../../assets/pebble/idle.webp';
import pebSleepy from '../../assets/pebble/sleepy.webp';
import pebHop from '../../assets/pebble/hop.webp';
import pebProud from '../../assets/pebble/proud.webp';

const ICON: Record<Period, typeof Sun> = { am: Sunrise, noon: Sun, ev: Sunset, night: Moon };

export interface BuddyReaction { kind: 'hop' | 'joy'; tip?: string; n: number }

/** 이 칸의 하늘: 지금 칸은 실제 시각의 색·해·달·별, 다른 칸은 그 시간대 고정 색 */
export interface PageSky {
  top: string;
  bottom: string;
  dark: boolean;
  stars: number;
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
  onToggle: (item: DayItem) => void;
  onBuddy: () => void;
}

const CHECK = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;

function stateNote(item: DayItem, missed: boolean) {
  if (item.state === 'done') return <small><b className="rd-sb">완료</b>{item.at}</small>;
  if (item.state === 'alt') return <small><b className="rd-sb">대체</b>{item.altText}</small>;
  if (item.state === 'rest') return <small><b className="rd-sb">쉼</b>오늘은 쉬어요</small>;
  if (missed) return <small className="rd-miss">못 했어요</small>;
  if (item.source === 'bundle') return <small>습관 {item.size}개</small>;
  return null;
}

function Row({ item, missed, just, onToggle }: { item: DayItem; missed: boolean; just: boolean; onToggle: () => void }) {
  const checked = item.state !== 'none';
  const cls = ['rd-ev', item.kind === 'todo' ? 'is-todo' : 'is-routine', `is-${item.state}`, missed ? 'is-missed' : '', just ? 'is-just' : ''].join(' ');
  return (
    <div className={cls}>
      <p className="rd-nm">{item.title}{stateNote(item, missed)}</p>
      <button type="button" className="rd-cc" onClick={onToggle} aria-pressed={checked}
        aria-label={`${item.title} ${checked ? '체크 풀기' : '체크'}`}>
        <span>{CHECK}</span>
      </button>
    </div>
  );
}

function Column({ kind, items, missed, justChecked, onToggle }: { kind: 'routine' | 'todo'; items: DayItem[]; missed: boolean; justChecked: string | null; onToggle: (i: DayItem) => void }) {
  return (
    <div className={`rd-col ${kind === 'todo' ? 'is-todo' : 'is-routine'}`}>
      <h3><i aria-hidden="true" />{kind === 'todo' ? '할 일' : '루틴'}</h3>
      {items.length === 0 && <p className="rd-empty">없어요</p>}
      {items.map(item => <Row key={item.key} item={item} missed={missed && item.state === 'none'} just={justChecked === item.key} onToggle={() => onToggle(item)} />)}
    </div>
  );
}

function Track({ period, when, fraction, reaction, onBuddy }: Pick<Props, 'period' | 'when' | 'fraction' | 'reaction' | 'onBuddy'>) {
  const fill = when === 'past' ? 1 : when === 'now' ? fraction : 0;
  const base = period === 'night' ? pebSleepy : pebIdle;
  const face = reaction ? (reaction.kind === 'joy' ? pebProud : pebHop) : base;
  return (
    <div className="rd-mid">
      <i className="rd-trk" aria-hidden="true"><u style={{ height: `${fill * 100}%` }} /></i>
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

export default function PeriodPage({ period, when, fraction, items, sky, justChecked, reaction, onToggle, onBuddy }: Props) {
  const Icon = ICON[period];
  const done = items.filter(x => x.state !== 'none').length;
  const style = { '--rd-top': sky.top, '--rd-bottom': sky.bottom, '--rd-stars': sky.stars } as CSSProperties;
  return (
    <section className={`rd-page${sky.dark ? ' is-dark' : ''}`} data-p={period} style={style} aria-label={`${PERIOD_LABEL[period]} ${done}/${items.length}`}>
      <i className="rd-stars" aria-hidden="true" />
      {sky.sun && sky.sun.opacity > 0 && (
        <i aria-hidden="true" className="rd-cel is-sun"
          style={{ left: `${sky.sun.x * 100}%`, top: `${sky.sun.y * 100}%`, opacity: sky.sun.opacity, '--sc': sky.sun.color } as CSSProperties} />
      )}
      {sky.moon && sky.moon.opacity > 0 && (
        <i aria-hidden="true" className="rd-cel is-moon" style={{ left: `${sky.moon.x * 100}%`, top: `${sky.moon.y * 100}%`, opacity: sky.moon.opacity }} />
      )}
      <div className="rd-pgh">
        <span className="rd-pic" aria-hidden="true"><Icon size={24} strokeWidth={1.9} /></span>
        <h2>{PERIOD_LABEL[period]}{when === 'now' && <span className="rd-nowb">지금</span>}</h2>
        <b className={`rd-cnt${items.length && done === items.length ? ' is-all' : ''}`}>{done}/{items.length}</b>
      </div>
      <div className="rd-cols">
        <Column kind="routine" items={items.filter(x => x.kind === 'routine')} missed={when === 'past'} justChecked={justChecked} onToggle={onToggle} />
        <Track period={period} when={when} fraction={fraction} reaction={reaction} onBuddy={onBuddy} />
        <Column kind="todo" items={items.filter(x => x.kind === 'todo')} missed={when === 'past'} justChecked={justChecked} onToggle={onToggle} />
      </div>
    </section>
  );
}
