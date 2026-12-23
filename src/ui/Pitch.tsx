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
  return { x: Math.max(7, Math.min(93, x)), y: 7 + (p.x / 100) * 86 };
}

export function Token({ name, no, gk, cls = '' }: { name: string; no?: number; gk?: boolean; cls?: string }) {
  // 이름이 길수록 글자를 조금 줄여 둥근 모양을 유지한다
  const len = [...name].length;
  const size = len >= 5 ? 'n5' : len === 4 ? 'n4' : '';
  return (
    <div class={`tk ${size} ${gk ? 'gk' : ''} ${cls}`}>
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
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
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
