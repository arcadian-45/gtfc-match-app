import { findAttendee, shortName } from '../model/names';
import { orderedField } from '../model/lineup';
import type { MatchDay, Pos } from '../model/types';

interface Props {
  day: MatchDay;
  mi: number;
  landscape?: boolean;
}

/** 세로 좌표(위가 상대 골대)를 가로 그라운드(오른쪽이 상대 골대) 좌표로 바꾼다. */
function toLandscape(p: Pos): Pos {
  const x = 8 + ((92 - p.y) / 77) * 84;
  return { x: Math.max(7, Math.min(93, x)), y: 8 + (p.x / 100) * 84 };
}

export function Pitch({ day, mi, landscape }: Props) {
  const match = day.matches[mi];
  const ids = [...orderedField(day, mi), ...(match.gk ? [match.gk] : [])];
  return (
    <div class={`pitch ${landscape ? 'h' : 'v'}`}>
      <div class="pitch-in">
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
          return (
            <div key={id} class={`tok ${gk ? 'gk' : ''}`} style={{ left: `${p.x}%`, top: `${p.y}%` }}>
              {gk && <span class="gk-tag">GK</span>}
              {shortName(a)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
