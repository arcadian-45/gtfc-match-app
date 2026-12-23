import { layout, formationSlots, GK_POS } from './formations';
import type { Attendee, Match, MatchDay } from './types';

export const FIELD_SIZE = 10;

/** m: 1부터 시작하는 경기 번호 */
export function isAvailable(a: Attendee, m: number): boolean {
  if (a.status.type === 'late') return m >= a.status.from;
  if (a.status.type === 'early') return m < a.status.from;
  return true;
}

export type CellState = 'field' | 'gk' | 'rest' | 'late' | 'early';

export function cellState(a: Attendee, match: Match, m: number): CellState {
  if (!isAvailable(a, m)) return a.status.type === 'late' ? 'late' : 'early';
  if (match.gk === a.id) return 'gk';
  if (match.field.includes(a.id)) return 'field';
  return 'rest';
}

/** 필드 선수를 출석 순번순으로 정렬해 돌려준다(원 안의 번호 = 이 배열의 위치 + 1). */
export function orderedField(day: MatchDay, mi: number): string[] {
  const set = new Set(day.matches[mi].field);
  return day.attendees.filter((a) => set.has(a.id)).map((a) => a.id);
}

export function restingIds(day: MatchDay, mi: number): string[] {
  const match = day.matches[mi];
  return day.attendees
    .filter((a) => isAvailable(a, mi + 1) && match.gk !== a.id && !match.field.includes(a.id))
    .map((a) => a.id);
}

export function fieldCount(day: MatchDay, id: string): number {
  let n = 0;
  for (let i = 0; i < day.matchCount; i++) if (day.matches[i].field.includes(id)) n++;
  return n;
}

export interface MatchWarning {
  field: number; // 필드 인원
  noGk: boolean;
  any: boolean;
}

export function matchWarning(day: MatchDay, mi: number): MatchWarning {
  const match = day.matches[mi];
  const field = match.field.length;
  const noGk = !match.gk;
  return { field, noGk, any: day.attendees.length > 0 && (field !== FIELD_SIZE || noGk) };
}

/** 한 명이 전 경기 GK로 직접 지정돼 있으면 필드 분배에서 뺀다. */
function fixedKeepers(day: MatchDay): Set<string> {
  const out = new Set<string>();
  const first = day.matches[0];
  if (!first?.gk || !first.gkManual) return out;
  for (let i = 0; i < day.matchCount; i++) {
    const m = day.matches[i];
    if (m.gk !== first.gk || !(m.gkManual || m.confirmed)) return out;
  }
  out.add(first.gk);
  return out;
}

/**
 * 자동 분배. 확정된 경기는 건드리지 않고, 직접 바꾼 칸(pins)과 직접 지정한 GK는 유지한다.
 * 규칙 우선순위: 필드 출전 수 균등(1경기 이내) > 2경기 연속 대기 회피 > 출석 순번.
 */
export function distribute(day: MatchDay): MatchDay {
  const N = day.matchCount;
  const people = day.attendees;
  const order = new Map(people.map((a, i) => [a.id, i]));
  const byId = new Map(people.map((a) => [a.id, a]));
  const matches = day.matches.map((m) => ({ ...m, field: [...m.field], pins: { ...m.pins }, pos: { ...m.pos } }));
  const keepers = fixedKeepers(day);

  // 선수 1명이 한 경기에서 필드로 뛸 기대 비율(늦참/조퇴 선수의 몫 계산용)
  let slotsTotal = 0;
  let availTotal = 0;
  for (let m = 1; m <= N; m++) {
    const c = people.filter((a) => isAvailable(a, m) && !keepers.has(a.id)).length;
    availTotal += c;
    slotsTotal += Math.min(FIELD_SIZE, c);
  }
  const rate = availTotal ? slotsTotal / availTotal : 1;

  const played = new Map<string, number>(people.map((a) => [a.id, 0]));
  const availSoFar = new Map<string, number>(people.map((a) => [a.id, 0]));
  const gkCount = new Map<string, number>(people.map((a) => [a.id, 0]));
  const restedLast = new Map<string, boolean>(people.map((a) => [a.id, false]));

  for (let mi = 0; mi < N; mi++) {
    const match = matches[mi];
    const mno = mi + 1;
    const avail = people.filter((a) => isAvailable(a, mno)).map((a) => a.id);

    if (!match.confirmed) {
      // 지금 없는 사람에 대한 지정은 지운다
      if (match.gk && (!byId.has(match.gk) || !avail.includes(match.gk))) {
        match.gk = '';
        match.gkManual = false;
      }
      if (!match.gkManual) match.gk = '';
      for (const id of Object.keys(match.pins)) if (!avail.includes(id)) delete match.pins[id];

      const cands = avail.filter((id) => id !== match.gk && !keepers.has(id) && match.pins[id] !== 'out');
      const forced = cands.filter((id) => match.pins[id] === 'in').slice(0, FIELD_SIZE);
      const free = cands.filter((id) => !forced.includes(id));
      const key = (id: string) => played.get(id)! - availSoFar.get(id)! * rate;
      free.sort(
        (a, b) =>
          key(a) - key(b) ||
          Number(restedLast.get(b)) - Number(restedLast.get(a)) ||
          order.get(a)! - order.get(b)!,
      );

      let slots = FIELD_SIZE - forced.length;
      // 인원이 모자라면(GK까지 11명이 안 되면) GK 1명을 먼저 남기고 나머지를 필드에 넣는다
      const pinnedOutAvail = avail.filter((id) => match.pins[id] === 'out' && id !== match.gk).length;
      if (!match.gk && free.length <= slots && pinnedOutAvail === 0 && free.length > 0 && forced.length + free.length > 1) {
        slots = free.length - 1;
        // GK 횟수가 가장 적은 사람을 남긴다
        const g = [...free].sort(
          (a, b) => gkCount.get(a)! - gkCount.get(b)! || played.get(b)! - played.get(a)! || order.get(a)! - order.get(b)!,
        )[0];
        free.splice(free.indexOf(g), 1);
        match.gk = g;
      }
      match.field = [...forced, ...free.slice(0, Math.max(0, slots))];

      if (!match.gk) {
        // 쉬는 선수 중 GK 횟수가 적은 사람(같으면 순번이 빠른 사람)을 제안
        const rest = avail.filter((id) => !match.field.includes(id) && !keepers.has(id));
        rest.sort((a, b) => gkCount.get(a)! - gkCount.get(b)! || order.get(a)! - order.get(b)!);
        match.gk = rest[0] ?? '';
      }
    }

    for (const id of avail) {
      availSoFar.set(id, availSoFar.get(id)! + 1);
      const inField = match.field.includes(id);
      if (inField) played.set(id, played.get(id)! + 1);
      if (match.gk === id) gkCount.set(id, gkCount.get(id)! + 1);
      restedLast.set(id, !inField && match.gk !== id);
    }
  }

  const next: MatchDay = { ...day, matches, stale: false, distributed: true };
  balance(next, keepers);
  reduceConsecutiveRest(next);
  for (let mi = 0; mi < N; mi++) if (!next.matches[mi].confirmed) syncPositions(next, mi);
  return next;
}

/** 끝까지 뛰는 선수끼리 필드 출전 수 차이가 2 이상이면 맞바꿔서 줄인다. */
function balance(day: MatchDay, keepers: Set<string>): void {
  const full = day.attendees.filter((a) => a.status.type === 'normal' && !keepers.has(a.id)).map((a) => a.id);
  for (let guard = 0; guard < 200; guard++) {
    const counts = full.map((id) => [id, fieldCount(day, id)] as const).sort((a, b) => a[1] - b[1]);
    if (counts.length < 2 || counts[counts.length - 1][1] - counts[0][1] < 2) return;
    let done = false;
    outer: for (let hi = counts.length - 1; hi > 0 && !done; hi--) {
      for (let lo = 0; lo < hi; lo++) {
        if (counts[hi][1] - counts[lo][1] < 2) break;
        if (swapOnce(day, counts[hi][0], counts[lo][0])) {
          done = true;
          break outer;
        }
      }
    }
    if (!done) return;
  }
}

/** a가 필드, b가 대기(또는 자동 GK)인 미확정 경기를 찾아 서로 바꾼다. */
function swapOnce(day: MatchDay, a: string, b: string): boolean {
  for (let mi = 0; mi < day.matchCount; mi++) {
    const m = day.matches[mi];
    if (m.confirmed || m.pins[a] || m.pins[b]) continue;
    const bp = day.attendees.find((x) => x.id === b)!;
    if (!m.field.includes(a) || m.field.includes(b) || !isAvailable(bp, mi + 1)) continue;
    if (m.gk === b && m.gkManual) continue;
    m.field = m.field.map((id) => (id === a ? b : id));
    if (m.gk === b) m.gk = a;
    return true;
  }
  return false;
}

function consecutiveRests(day: MatchDay): number {
  let n = 0;
  for (const a of day.attendees) {
    let prev = false;
    for (let mi = 0; mi < day.matchCount; mi++) {
      const m = day.matches[mi];
      const rest = isAvailable(a, mi + 1) && m.gk !== a.id && !m.field.includes(a.id);
      if (rest && prev) n++;
      prev = rest;
    }
  }
  return n;
}

/** 출전 수는 그대로 두고, 두 경기에서 두 선수의 출전/대기를 맞바꿔 연속 대기를 줄인다. */
function reduceConsecutiveRest(day: MatchDay): void {
  const N = day.matchCount;
  const isRest = (m: Match, id: string, mno: number) => {
    const a = day.attendees.find((x) => x.id === id)!;
    return isAvailable(a, mno) && m.gk !== id && !m.field.includes(id);
  };
  let best = consecutiveRests(day);
  for (let guard = 0; guard < 60 && best > 0; guard++) {
    let improved = false;
    for (let m1 = 0; m1 < N && !improved; m1++) {
      for (let m2 = 0; m2 < N && !improved; m2++) {
        if (m1 === m2) continue;
        const A = day.matches[m1];
        const B = day.matches[m2];
        if (A.confirmed || B.confirmed) continue;
        for (const a of A.field) {
          if (improved) break;
          if (A.pins[a] || B.pins[a] || !isRest(B, a, m2 + 1)) continue;
          for (const b of B.field) {
            if (A.pins[b] || B.pins[b] || !isRest(A, b, m1 + 1)) continue;
            const fa = A.field;
            const fb = B.field;
            A.field = fa.map((id) => (id === a ? b : id));
            B.field = fb.map((id) => (id === b ? a : id));
            const score = consecutiveRests(day);
            if (score < best) {
              best = score;
              improved = true;
              break;
            }
            A.field = fa;
            B.field = fb;
          }
        }
      }
    }
    if (!improved) return;
  }
}

/** 라인업이 바뀐 뒤 그라운드 말 위치를 맞춘다. 남은 사람은 제자리, 새로 들어온 사람은 빈 자리로. */
export function syncPositions(day: MatchDay, mi: number): void {
  const m = day.matches[mi];
  const field = orderedField(day, mi);
  const had = Object.keys(m.pos).length > 0;
  if (!had) {
    m.pos = layout(m.formation, field, m.gk);
    return;
  }
  const pos: typeof m.pos = {};
  const stay = field.filter((id) => m.pos[id] && !(Math.abs(m.pos[id].y - GK_POS.y) < 1 && Math.abs(m.pos[id].x - GK_POS.x) < 1));
  for (const id of stay) pos[id] = m.pos[id];
  const taken = Object.values(pos);
  const freeSlots = formationSlots(m.formation).filter((s) => !taken.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 8));
  // 나간 사람이 서 있던 자리를 먼저 쓴다
  const vacated = Object.entries(m.pos)
    .filter(([id]) => !field.includes(id) && id !== m.gk)
    .map(([, p]) => p)
    .filter((p) => Math.abs(p.y - GK_POS.y) >= 1);
  const pool = [...vacated, ...freeSlots];
  for (const id of field) {
    if (pos[id]) continue;
    pos[id] = pool.shift() ?? { x: 50, y: 36 };
  }
  if (m.gk) pos[m.gk] = { ...GK_POS };
  m.pos = pos;
}
