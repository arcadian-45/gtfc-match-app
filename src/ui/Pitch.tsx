// 그라운드와 말. 세로(편집용)와 가로(보여주기용) 두 방향으로 그린다.
import type { ComponentChildren, Ref } from 'preact';
import { findAttendee, shortName } from '../model/names';
import type { MatchDay, Pos } from '../model/types';

interface Props {
  day: MatchDay;
  mi: number;
  landscape?: boolean;
  innerRef?: Ref<HTMLDivElement>;
  dragging?: string; // 끌고 있는 말(흐리게 표시)
  target?: string; // 놓으면 자리를 바꾸게 될 말
  onTokenDown?: (id: string, e: PointerEvent) => void;
  children?: ComponentChildren;
}

/** 세로 좌표(위가 상대 골대)를 가로 그라운드(오른쪽이 상대 골대) 좌표로 바꾼다. */
function toLandscape(p: Pos): Pos {
  const x = 8 + ((92 - p.y) / 77) * 84;
  return { x: Math.max(7, Math.min(93, x)), y: 1 + p.x * 0.98 };
}

/** 가로 그라운드에서는 말이 커서, 가장자리에 놓아도 원이 그라운드 밖으로 나가지 않게 한다. */
const inside = (v: number) => `clamp(calc(var(--tk) / 2 + 2px), ${v}%, calc(100% - var(--tk) / 2 - 2px))`;

/** 이름이 차지하는 폭을 한글 글자 수로 어림한다(숫자·영문은 한글보다 좁다). */
export function nameUnits(name: string): number {
  let u = 0;
  for (const ch of name) {
    if (ch === ' ') u += 0.3;
    else if (/[0-9]/.test(ch)) u += 0.78;
    else if (/[MWmw]/.test(ch)) u += 1.2;
    else if (/[A-Z]/.test(ch)) u += 0.9;
    else if (/[\x21-\x7e]/.test(ch)) u += 0.66;
    else u += 1;
  }
  return Math.max(u, 1);
}

export function Token({ name, no, gk, cls = '' }: { name: string; no?: number; gk?: boolean; cls?: string }) {
  // 말은 항상 같은 크기의 원이다. 이름이 길면 원 대신 글자를 줄인다(--u를 app.css의 .tk-name이 쓴다).
  return (
    <div class={`tk ${gk ? 'gk' : ''} ${cls}`} style={{ '--u': nameUnits(name).toFixed(2) }}>
      <span class="tk-no">{gk ? 'GK' : (no ?? '')}</span>
      <span class="tk-name">{name}</span>
    </div>
  );
}

export function Pitch({ day, mi, landscape, innerRef, dragging, target, onTokenDown, children }: Props) {
  const match = day.matches[mi];
  const ids = [...match.field, ...(match.gk ? [match.gk] : [])];
  return (
    <div class={`pitch ${landscape ? 'h' : 'v'}`}>
      <div class="pitch-in" ref={innerRef}>
        <div class="pl half" />
        <div class="pl circle" />
        <div class="spot" />
        <div class="pl box-t" />
        <div class="pl box-b" />
        <div class="pl goal-t" />
        <div class="pl goal-b" />
        {ids.map((id) => {
          const a = findAttendee(day, id);
          const raw = match.pos[id];
          if (!a || !raw) return null;
          const p = landscape ? toLandscape(raw) : raw;
          const gk = match.gk === id;
          const cls = `${dragging === id ? 'dragging' : ''} ${target === id ? 'target' : ''}`;
          return (
            <div
              key={id}
              class={`tok ${cls}`}
              data-id={id}
              style={landscape ? { left: inside(p.x), top: inside(p.y) } : { left: `${p.x}%`, top: `${p.y}%` }}
              onPointerDown={onTokenDown ? (e) => onTokenDown(id, e) : undefined}
            >
              <Token name={shortName(a)} no={match.field.indexOf(id) + 1} gk={gk} />
            </div>
          );
        })}
        {children}
      </div>
    </div>
  );
}
