// 라인업 계산: 출전 가능 여부, 칸 상태, 자동 분배, 그라운드 말 위치 맞추기.
import { formationSlots, freeSlot, GK_POS, lineOf, slotForRole } from './formations';
import { DEFAULT_TEAM_SIZE, type Attendee, type Match, type MatchDay, type Pos, type Sub } from './types';

/** 한 경기의 필드 인원. 경기 인원(기본 11)에서 GK 1명을 뺀 수. */
export function fieldSize(day: MatchDay): number {
  return (day.teamSize ?? DEFAULT_TEAM_SIZE) - 1;
}

/** 경기 중 교체로 나가서 지금은 뛰지 않는 선수면 그 교체 기록을 돌려준다. */
export function subOut(m: Match, id: string): Sub | undefined {
  if (m.gk === id || m.field.includes(id)) return undefined;
  return m.subs.find((s) => s.out === id);
}

/** 그 경기에 필드로 뛰었는지(교체로 나간 선수 포함). */
export function playedField(m: Match, id: string): boolean {
  return m.field.includes(id) || m.subs.some((s) => s.out === id && !s.gk);
}

/** 그 경기에 GK로 뛰었는지(교체로 나간 GK 포함). */
export function playedGk(m: Match, id: string): boolean {
  return m.gk === id || m.subs.some((s) => s.out === id && s.gk);
}

/** m: 1부터 시작하는 경기 번호 */
export function isAvailable(a: Attendee, m: number): boolean {
  if (a.status.type === 'late') return m >= a.status.from;
  if (a.status.type === 'early') return m < a.status.from;
  return true;
}

export type CellState = 'field' | 'gk' | 'sub' | 'rest' | 'late' | 'early';

export function cellState(a: Attendee, match: Match, m: number): CellState {
  if (!isAvailable(a, m)) return a.status.type === 'late' ? 'late' : 'early';
  if (match.gk === a.id) return 'gk';
  if (match.field.includes(a.id)) return 'field';
  if (subOut(match, a.id)) return 'sub';
  return 'rest';
}

/** 그 경기에 올 수 있지만 지금 뛰고 있지 않은 사람(출석 순번순). 교체로 나간 선수도 들어 있다. */
export function restingIds(day: MatchDay, mi: number): string[] {
  const match = day.matches[mi];
  return day.attendees
    .filter((a) => isAvailable(a, mi + 1) && match.gk !== a.id && !match.field.includes(a.id))
    .map((a) => a.id);
}

/** 필드 출전 경기 수(교체로 나간 경기 포함). upto를 주면 1경기부터 그 경기(0부터 세는 번호)까지만 센다. */
export function fieldCount(day: MatchDay, id: string, upto = day.matchCount - 1): number {
  let n = 0;
  for (let i = 0; i <= upto && i < day.matchCount; i++) if (playedField(day.matches[i], id)) n++;
  return n;
}

export function gkCount(day: MatchDay, id: string): number {
  let n = 0;
  for (let i = 0; i < day.matchCount; i++) if (playedGk(day.matches[i], id)) n++;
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
  return { field, noGk, any: day.attendees.length > 0 && (field !== fieldSize(day) || noGk) };
}

/** 한 명이 전 경기 GK로 직접 지정돼 있으면 필드 분배에서 뺀다. */
export function fixedKeepers(day: MatchDay): Set<string> {
  const out = new Set<string>();
  const first = day.matches[0];
  if (!first?.gk) return out;
  for (let i = 0; i < day.matchCount; i++) {
    const m = day.matches[i];
    if (m.gk !== first.gk || !(m.gkManual || m.confirmed)) return out;
  }
  out.add(first.gk);
  return out;
}

/**
 * 자동 분배. 확정된 경기는 건드리지 않고, 직접 고른 칸(pins)과 직접 지정한 GK는 유지한다.
 * 규칙 우선순위: 필드 출전 수 균등(끝까지 뛰는 선수끼리 1경기 이내) > 2경기 연속 대기 회피 > 출석 순번.
 * 인원이 모자라 GK까지 경기 인원(기본 11명)이 안 되는 경기는 GK 1명을 먼저 세우고 나머지를 필드에 넣는다.
 */
export function distribute(day: MatchDay): MatchDay {
  const N = day.matchCount;
  const FIELD = fieldSize(day);
  const people = day.attendees;
  const order = new Map(people.map((a, i) => [a.id, i]));
  const matches = day.matches.map((m) => ({ ...m, field: [...m.field], pins: { ...m.pins }, pos: { ...m.pos }, subs: [...m.subs] }));
  const next: MatchDay = { ...day, matches, stale: false, distributed: true };
  const keepers = fixedKeepers(next);

  // 선수 1명이 한 경기에서 필드로 뛸 기대 비율(늦참/조퇴 선수의 몫 계산용)
  let slotsTotal = 0;
  let availTotal = 0;
  for (let m = 1; m <= N; m++) {
    const c = people.filter((a) => isAvailable(a, m) && !keepers.has(a.id)).length;
    availTotal += c;
    slotsTotal += Math.min(FIELD, c);
  }
  const rate = availTotal ? slotsTotal / availTotal : 1;

  const played = new Map<string, number>(people.map((a) => [a.id, 0]));
  const availSoFar = new Map<string, number>(people.map((a) => [a.id, 0]));
  const gkTimes = new Map<string, number>(people.map((a) => [a.id, 0]));
  const restedLast = new Map<string, boolean>(people.map((a) => [a.id, false]));
  const byOrder = (a: string, b: string) => order.get(a)! - order.get(b)!;

  for (let mi = 0; mi < N; mi++) {
    const match = matches[mi];
    const avail = people.filter((a) => isAvailable(a, mi + 1)).map((a) => a.id);

    if (!match.confirmed) {
      if (match.gk && !avail.includes(match.gk)) {
        match.gk = '';
        match.gkManual = false;
      }
      if (!match.gkManual) match.gk = '';
      for (const id of Object.keys(match.pins)) if (!avail.includes(id)) delete match.pins[id];

      const cands = avail.filter((id) => id !== match.gk && !keepers.has(id) && match.pins[id] !== 'out');
      // 직접 고른 선수는 고른 순서 그대로 앞에 둔다
      const forced = match.field.filter((id) => cands.includes(id) && match.pins[id] === 'in').slice(0, FIELD);
      const free = cands.filter((id) => !forced.includes(id));
      const key = (id: string) => played.get(id)! - availSoFar.get(id)! * rate;
      free.sort((a, b) => key(a) - key(b) || Number(restedLast.get(b)) - Number(restedLast.get(a)) || byOrder(a, b));

      let slots = FIELD - forced.length;
      const pinnedOut = avail.some((id) => match.pins[id] === 'out' && id !== match.gk);
      if (!match.gk && !pinnedOut && free.length > 0 && free.length <= slots && forced.length + free.length > 1) {
        // 인원 부족: GK 횟수가 가장 적은 사람을 GK로 먼저 세운다
        const g = [...free].sort((a, b) => gkTimes.get(a)! - gkTimes.get(b)! || played.get(b)! - played.get(a)! || byOrder(a, b))[0];
        free.splice(free.indexOf(g), 1);
        match.gk = g;
        slots = free.length;
      }
      const picked = free.slice(0, Math.max(0, slots)).sort(byOrder);
      match.field = [...forced, ...picked];

      if (!match.gk) {
        // 쉬는 선수 중 GK 횟수가 적은 사람(같으면 순번이 빠른 사람)을 제안
        const rest = avail.filter((id) => !match.field.includes(id) && !keepers.has(id));
        rest.sort((a, b) => gkTimes.get(a)! - gkTimes.get(b)! || byOrder(a, b));
        match.gk = rest[0] ?? '';
      }
    }

    for (const id of avail) {
      availSoFar.set(id, availSoFar.get(id)! + 1);
      const inField = playedField(match, id);
      const inGoal = playedGk(match, id);
      if (inField) played.set(id, played.get(id)! + 1);
      if (inGoal) gkTimes.set(id, gkTimes.get(id)! + 1);
      restedLast.set(id, !inField && !inGoal);
    }
  }

  balance(next, keepers);
  reduceConsecutiveRest(next);
  for (let mi = 0; mi < N; mi++) if (!matches[mi].confirmed) syncPositions(next, mi);
  return next;
}

/** 끝까지 뛰는 선수끼리 필드 출전 수 차이가 2 이상이면 맞바꿔서 줄인다. */
function balance(day: MatchDay, keepers: Set<string>): void {
  const full = day.attendees.filter((a) => a.status.type === 'normal' && !keepers.has(a.id)).map((a) => a.id);
  for (let guard = 0; guard < 200; guard++) {
    const counts = full.map((id) => [id, fieldCount(day, id)] as const).sort((a, b) => a[1] - b[1]);
    if (counts.length < 2 || counts[counts.length - 1][1] - counts[0][1] < 2) return;
    let done = false;
    outer: for (let hi = counts.length - 1; hi > 0; hi--) {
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
  const bp = day.attendees.find((x) => x.id === b)!;
  for (let mi = 0; mi < day.matchCount; mi++) {
    const m = day.matches[mi];
    if (m.confirmed || m.pins[a] || m.pins[b]) continue;
    if (!m.field.includes(a) || m.field.includes(b) || !isAvailable(bp, mi + 1)) continue;
    if (m.gk === b && m.gkManual) continue;
    m.field = m.field.map((id) => (id === a ? b : id));
    if (m.gk === b) m.gk = a;
    return true;
  }
  return false;
}

export function consecutiveRests(day: MatchDay): number {
  let n = 0;
  for (const a of day.attendees) {
    let prev = false;
    for (let mi = 0; mi < day.matchCount; mi++) {
      const m = day.matches[mi];
      const rest = isAvailable(a, mi + 1) && !playedGk(m, a.id) && !playedField(m, a.id);
      if (rest && prev) n++;
      prev = rest;
    }
  }
  return n;
}

/** 출전 수는 그대로 두고, 두 경기에서 두 선수의 출전/대기를 맞바꿔 연속 대기를 줄인다. */
function reduceConsecutiveRest(day: MatchDay): void {
  const N = day.matchCount;
  const person = new Map(day.attendees.map((a) => [a.id, a]));
  const isRest = (m: Match, id: string, mno: number) => isAvailable(person.get(id)!, mno) && !playedGk(m, id) && !playedField(m, id);
  let best = consecutiveRests(day);
  for (let guard = 0; guard < 80 && best > 0; guard++) {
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

const atGoal = (p: Pos) => Math.abs(p.x - GK_POS.x) < 1 && Math.abs(p.y - GK_POS.y) < 1;

/**
 * 라인업이 바뀐 뒤 그라운드 말 위치를 맞춘다.
 * 남은 사람은 제자리. 새로 들어온 사람은 포지션이 있으면 그 줄의 빈 자리로, 없으면 나간 사람 자리나 남은 빈 자리로.
 */
export function syncPositions(day: MatchDay, mi: number): void {
  const m = day.matches[mi];
  const pos: Record<string, Pos> = {};
  for (const id of m.field) if (m.pos[id] && !atGoal(m.pos[id])) pos[id] = m.pos[id];
  const vacated = Object.entries(m.pos)
    .filter(([id, p]) => !m.field.includes(id) && id !== m.gk && !atGoal(p))
    .map(([, p]) => p);
  const role = new Map(day.attendees.map((a) => [a.id, a.role]));
  const slots = formationSlots(m.formation);
  const far = (a: Pos, b: Pos) => Math.hypot(a.x - b.x, a.y - b.y) >= 9;
  const place = (id: string, withRole: boolean) => {
    const taken = Object.values(pos);
    const free = (s: Pos) => taken.every((p) => far(p, s));
    const r = role.get(id);
    let spot = withRole ? (slotForRole(slots, taken, r) ?? vacated.find((v) => free(v) && lineOf(v) === r)) : undefined;
    if (withRole && !spot) return; // 그 줄이 다 찼으면 아래에서 남은 자리로
    spot ??= vacated.find(free) ?? freeSlot(m.formation, taken);
    for (let i = vacated.length - 1; i >= 0; i--) if (!far(vacated[i], spot)) vacated.splice(i, 1);
    pos[id] = { ...spot };
  };
  // 포지션이 있는 선수를 먼저 제 줄에 놓고, 나머지를 남은 자리에 놓는다
  for (const id of m.field) if (!pos[id] && role.get(id) && role.get(id) !== 'GK') place(id, true);
  for (const id of m.field) if (!pos[id]) place(id, false);
  if (m.gk) pos[m.gk] = { ...GK_POS };
  m.pos = pos;
}
