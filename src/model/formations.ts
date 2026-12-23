import type { FormationId, Pos } from './types';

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

export function formationSlots(f: FormationId): Pos[] {
  return SLOTS[f].map((p) => ({ ...p }));
}

/** 필드 선수(순번순)를 포메이션 자리에 차례로 놓는다. */
export function layout(f: FormationId, fieldIds: string[], gk: string): Record<string, Pos> {
  const slots = formationSlots(f);
  const pos: Record<string, Pos> = {};
  fieldIds.forEach((id, i) => {
    pos[id] = slots[i] ?? { x: 8 + ((i - 10) % 6) * 16, y: 36 };
  });
  if (gk) pos[gk] = { ...GK_POS };
  return pos;
}
