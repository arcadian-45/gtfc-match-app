import type { Formation, FormationId, Pos } from './types';

export const FORMATIONS: FormationId[] = ['4-4-2', '4-3-3', '4-2-3-1', '3-5-2', '3-4-3'];

export const GK_POS: Pos = { x: 50, y: 92 };

// 필드 10명의 자리. 수비 → 미드필더 → 공격 순, 각 줄은 왼쪽 → 오른쪽.
const row = (y: number, xs: number[]): Pos[] => xs.map((x) => ({ x, y }));

const SLOTS: Record<FormationId, Pos[]> = {
  '4-4-2': [...row(74, [14, 38, 62, 86]), ...row(49, [14, 38, 62, 86]), ...row(23, [34, 66])],
  '4-3-3': [...row(74, [14, 38, 62, 86]), ...row(50, [24, 50, 76]), ...row(24, [18, 50, 82])],
  '4-2-3-1': [...row(76, [14, 38, 62, 86]), ...row(60, [35, 65]), ...row(41, [18, 50, 82]), ...row(21, [50])],
  '3-5-2': [...row(75, [24, 50, 76]), ...row(50, [10, 30, 50, 70, 90]), ...row(23, [34, 66])],
  '3-4-3': [...row(75, [24, 50, 76]), ...row(50, [14, 38, 62, 86]), ...row(24, [18, 50, 82])],
};

// 포메이션을 정하지 않았을 때 새로 뽑힌 선수가 모이는 자리(그라운드 가운데)
const CENTER: Pos[] = [
  ...row(50, [40, 60, 20, 80]),
  ...row(35, [40, 60, 20, 80]),
  ...row(65, [40, 60, 20, 80]),
];

export function formationSlots(f: Formation): Pos[] {
  return (f ? SLOTS[f] : CENTER).map((p) => ({ ...p }));
}

/** 다른 말과 겹치지 않는 첫 자리를 찾는다. */
export function freeSlot(f: Formation, taken: Pos[]): Pos {
  const slots = formationSlots(f);
  const free = slots.find((s) => !taken.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 9));
  if (free) return free;
  const k = taken.length;
  return { x: 15 + ((k * 23) % 70), y: 28 + ((k * 17) % 44) };
}

/** 필드 선수(순번순)를 포메이션 자리에 차례로 놓는다. */
export function layout(f: Formation, fieldIds: string[], gk: string): Record<string, Pos> {
  const slots = formationSlots(f);
  const pos: Record<string, Pos> = {};
  fieldIds.forEach((id, i) => {
    pos[id] = slots[i] ?? freeSlot(f, Object.values(pos));
  });
  if (gk) pos[gk] = { ...GK_POS };
  return pos;
}
