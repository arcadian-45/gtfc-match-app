// 그라운드와 말. 세로(편집용)와 가로(보여주기용) 두 방향으로 그린다.
import type { ComponentChildren, Ref } from 'preact';
import { findAttendee, jerseyNo, shortName } from '../model/names';
import type { MatchDay, Pos } from '../model/types';
import { useStore } from '../store/store';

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

/** 가로 그라운드에서는 말이 커서, 가장자리에 놓아도 말이 그라운드 밖으로 나가지 않게 한다. */
const inside = (v: number, size: string) => `clamp(calc(var(${size}) / 2 + 2px), ${v}%, calc(100% - var(${size}) / 2 - 2px))`;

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

/**
 * 말: 팀 유니폼 그림에 등번호, 그 아래 타원에 이름.
 * 크기는 이름 길이와 상관없이 같고, 이름이 길면 글자만 줄인다(--u를 app.css의 .tk-name이 쓴다).
 * 등번호가 없으면 번호 없이 유니폼만 그린다(GK는 "GK").
 */
export function Token({ name, no, gk, cls = '' }: { name: string; no?: string; gk?: boolean; cls?: string }) {
  const label = no || (gk ? 'GK' : '');
  return (
    <div class={`tk ${gk ? 'gk' : ''} ${cls}`} style={{ '--u': nameUnits(name).toFixed(2) }}>
      <span class="tk-kit">{label && <b class={`tk-no ${label.length >= 3 ? 'n3' : ''}`}>{label}</b>}</span>
      <span class="tk-name">
        <em>{name}</em>
      </span>
    </div>
  );
}

export function Pitch({ day, mi, landscape, innerRef, dragging, target, onTokenDown, children }: Props) {
  const { roster } = useStore();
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
              style={landscape ? { left: inside(p.x, '--tk-w'), top: inside(p.y, '--tk-h') } : { left: `${p.x}%`, top: `${p.y}%` }}
              onPointerDown={onTokenDown ? (e) => onTokenDown(id, e) : undefined}
            >
              <Token name={shortName(a)} no={jerseyNo(roster, a)} gk={gk} />
            </div>
          );
        })}
        {children}
      </div>
    </div>
  );
}
