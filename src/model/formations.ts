import type { Formation, FormationId, Pos, Role } from './types';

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

/** 그 자리가 어느 줄인지(우리 골대 쪽이 수비, 상대 골대 쪽이 공격). */
export function lineOf(p: Pos): Role {
  return p.y >= 68 ? 'DF' : p.y <= 30 ? 'FW' : 'MF';
}

const near = (a: Pos, b: Pos) => Math.hypot(a.x - b.x, a.y - b.y) < 9;

/** 포지션에 맞는 줄의 빈 자리(가운데부터). 포지션이 없거나 GK이거나 그 줄이 다 찼으면 undefined. */
export function slotForRole(slots: Pos[], taken: Pos[], role: Role | undefined): Pos | undefined {
  if (!role || role === 'GK') return undefined;
  return slots
    .filter((s) => lineOf(s) === role && !taken.some((p) => near(p, s)))
    .sort((a, b) => Math.abs(a.x - 50) - Math.abs(b.x - 50) || a.x - b.x)[0];
}

/** 다른 말과 겹치지 않는 첫 자리를 찾는다. */
export function freeSlot(f: Formation, taken: Pos[]): Pos {
  const slots = formationSlots(f);
  const free = slots.find((s) => !taken.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 9));
  if (free) return free;
  const k = taken.length;
  return { x: 15 + ((k * 23) % 70), y: 28 + ((k * 17) % 44) };
}

/**
 * 필드 선수를 포메이션 자리에 놓는다.
 * 포지션(roles)이 있는 선수는 그 줄의 자리에 먼저 놓고, 나머지는 남은 자리에 고른 순서대로(수비 → 미드 → 공격) 놓는다.
 */
export function layout(f: Formation, fieldIds: string[], gk: string, roles: Record<string, Role | undefined> = {}): Record<string, Pos> {
  const slots = formationSlots(f);
  const pos: Record<string, Pos> = {};
  for (const id of fieldIds) {
    const s = slotForRole(slots, Object.values(pos), roles[id]);
    if (s) pos[id] = s;
  }
  for (const id of fieldIds) {
    if (pos[id]) continue;
    const taken = Object.values(pos);
    pos[id] = slots.find((s) => !taken.some((p) => near(p, s))) ?? freeSlot(f, taken);
  }
  if (gk) pos[gk] = { ...GK_POS };
  return pos;
}
