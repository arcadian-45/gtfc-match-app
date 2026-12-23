// 경기일(MatchDay)을 바꾸는 모든 동작. 인자로 받은 day를 직접 고친다(스토어가 복사본을 넘겨준다).
import { formationSlots, GK_POS, layout } from './formations';
import { fieldSize, isAvailable, subOut, syncPositions } from './lineup';
import {
  DEFAULT_FORMATION,
  DEFAULT_MATCH_COUNT,
  DEFAULT_TEAM_SIZE,
  DEFAULT_TIME,
  DEFAULT_VENUE,
  MAX_ATTENDEES,
  MAX_MATCHES,
  NONE,
  TEAM_SIZES,
  type Attendee,
  type Formation,
  type Kind,
  type Match,
  type MatchDay,
  type Pos,
  type Roster,
  type Status,
} from './types';

export function emptyMatch(): Match {
  return {
    field: [],
    gk: '',
    gkManual: false,
    pins: {},
    refs: [NONE, NONE, NONE],
    gt: 0,
    opp: 0,
    goals: [],
    confirmed: false,
    formation: DEFAULT_FORMATION,
    pos: {},
    subs: [],
  };
}

export function todayIso(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 글자(0/O, 1/I) 제외

export function newId(): string {
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  const s = Array.from(buf, (b) => ID_CHARS[b % ID_CHARS.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

export function newDay(roster: Roster, date = todayIso()): MatchDay {
  return {
    id: newId(),
    rev: 1,
    savedRev: 0,
    savedHash: '',
    createdAt: Date.now(),
    date,
    time: DEFAULT_TIME,
    venue: roster.venues.includes(DEFAULT_VENUE) ? DEFAULT_VENUE : (roster.venues[0] ?? DEFAULT_VENUE),
    opponent: '',
    matchCount: DEFAULT_MATCH_COUNT,
    teamSize: DEFAULT_TEAM_SIZE,
    attendees: [],
    matches: Array.from({ length: MAX_MATCHES }, emptyMatch),
    stale: false,
    distributed: false,
  };
}

/** 아무것도 입력하지 않은 경기일인지(자동 정리 대상). */
export function isBlank(d: MatchDay): boolean {
  return d.attendees.length === 0 && d.matches.every((m) => m.gt === 0 && m.opp === 0 && !m.confirmed);
}

// ---------- 출석 ----------

function nextAttendeeId(d: MatchDay): string {
  const used = new Set(d.attendees.map((a) => a.id));
  for (;;) {
    const id = `p${Math.random().toString(36).slice(2, 8)}`;
    if (!used.has(id)) return id;
  }
}

export function isRegistered(d: MatchDay, kind: Kind, name: string): boolean {
  return d.attendees.some((a) => a.kind === kind && a.name === name);
}

/** 출석 등록. 같은 사람을 두 번 넣지 않는다. 확정된 경기가 있으면 다음 경기부터 늦참으로 둔다. */
export function addAttendee(d: MatchDay, kind: Kind, name: string): Attendee | null {
  if (d.attendees.length >= MAX_ATTENDEES || isRegistered(d, kind, name)) return null;
  let lastConfirmed = 0;
  for (let i = 0; i < d.matchCount; i++) if (d.matches[i].confirmed) lastConfirmed = i + 1;
  const status: Status =
    lastConfirmed > 0 ? { type: 'late', from: Math.min(d.matchCount, lastConfirmed + 1) } : { type: 'normal' };
  const a: Attendee = { id: nextAttendeeId(d), kind, name, status };
  d.attendees.push(a);
  if (d.distributed) d.stale = true;
  return a;
}

/** 라인업·심판·기록 어디든 들어가 있는지(삭제 전 확인용). */
export function isUsed(d: MatchDay, id: string): boolean {
  return d.matches.some(
    (m) =>
      m.field.includes(id) ||
      m.gk === id ||
      m.refs.includes(id) ||
      m.subs.some((s) => s.out === id) ||
      m.goals.some((g) => g.scorer === id || g.assist === id),
  );
}

function stripFromMatch(m: Match, id: string, withRecords: boolean): void {
  m.field = m.field.filter((x) => x !== id);
  if (m.gk === id) {
    m.gk = '';
    m.gkManual = false;
  }
  delete m.pins[id];
  delete m.pos[id];
  m.subs = m.subs.filter((s) => s.out !== id).map((s) => (s.in === id ? { ...s, in: NONE } : s));
  m.refs = m.refs.map((r) => (r === id ? NONE : r)) as Match['refs'];
  if (withRecords) {
    for (const g of m.goals) {
      if (g.scorer === id) g.scorer = NONE;
      if (g.assist === id) g.assist = NONE;
    }
  }
}

/** 삭제하면 뒤 순번은 저절로 당겨지고, 그 사람이 들어간 라인업·심판·기록은 비워진다. */
export function removeAttendee(d: MatchDay, id: string): void {
  d.attendees = d.attendees.filter((a) => a.id !== id);
  for (const m of d.matches) stripFromMatch(m, id, true);
  if (d.distributed) d.stale = true;
}

export function moveAttendee(d: MatchDay, id: string, toIndex: number): void {
  const from = d.attendees.findIndex((a) => a.id === id);
  if (from < 0) return;
  const [a] = d.attendees.splice(from, 1);
  d.attendees.splice(Math.max(0, Math.min(d.attendees.length, toIndex)), 0, a);
}

/** 상태를 바꾸면, 나올 수 없게 된 미확정 경기의 라인업·심판에서 뺀다. */
export function setStatus(d: MatchDay, id: string, status: Status): void {
  const a = d.attendees.find((x) => x.id === id);
  if (!a) return;
  a.status = status;
  for (let i = 0; i < MAX_MATCHES; i++) {
    const m = d.matches[i];
    if (m.confirmed || isAvailable(a, i + 1)) continue;
    stripFromMatch(m, id, false);
  }
  if (d.distributed) d.stale = true;
}

export function renameAttendee(d: MatchDay, id: string, kind: Kind, name: string): boolean {
  const a = d.attendees.find((x) => x.id === id);
  if (!a || d.attendees.some((x) => x.id !== id && x.kind === kind && x.name === name)) return false;
  a.kind = kind;
  a.name = name;
  if (kind !== 'guest') delete a.realName;
  return true;
}

export function setRealName(d: MatchDay, id: string, realName: string): void {
  const a = d.attendees.find((x) => x.id === id);
  if (!a) return;
  const v = realName.trim();
  if (v) a.realName = v;
  else delete a.realName;
}

/** 명단에 적어 둔 포지션을 출석자에게 옮겨 적는다(새 용병은 포지션이 없다). */
export function syncRoles(d: MatchDay, roster: Roster): void {
  for (const a of d.attendees) {
    const r = a.kind === 'guest' ? undefined : roster.roles?.[a.name];
    if (r) a.role = r;
    else delete a.role;
  }
}

// ---------- 라인업 ----------

export type ToggleResult = 'added' | 'removed' | 'full' | 'locked' | 'away' | 'gk' | 'sub';

/**
 * 표의 칸을 눌렀을 때: 대기 → 출전(선택 순서 번호가 1 늘어남), 출전 → 대기(뒤 번호가 당겨짐).
 * 필드는 경기 인원에서 GK를 뺀 수(기본 10명)까지만 고를 수 있다. 직접 바꾼 칸은 고정(pin)으로 남아 재분배 때 유지된다.
 */
export function toggleCell(d: MatchDay, mi: number, id: string): ToggleResult {
  const m = d.matches[mi];
  const a = d.attendees.find((x) => x.id === id);
  if (!a || !isAvailable(a, mi + 1)) return 'away';
  if (m.confirmed) return 'locked';
  if (m.gk === id) return 'gk';
  if (m.field.includes(id)) {
    removeFromField(m, id);
    return 'removed';
  }
  if (subOut(m, id)) return 'sub'; // 교체로 나간 선수: 기록을 지울지 화면에서 묻는다
  if (m.field.length >= fieldSize(d)) return 'full';
  m.field.push(id);
  m.pins[id] = 'in';
  syncPositions(d, mi);
  return 'added';
}

function removeFromField(m: Match, id: string): void {
  m.field = m.field.filter((x) => x !== id);
  // 직접 고른 칸을 되돌리면 흔적을 남기지 않고, 자동으로 들어간 칸을 빼면 "빼 둠"으로 고정한다
  if (m.pins[id] === 'in') delete m.pins[id];
  else m.pins[id] = 'out';
  delete m.pos[id];
}

/** GK 지정. id가 ''이면 GK를 비운다. 필드에 있던 사람이면 필드에서 뺀다. */
export function setGk(d: MatchDay, mi: number, id: string): void {
  const m = d.matches[mi];
  if (m.confirmed) return;
  if (id) {
    m.field = m.field.filter((x) => x !== id);
    delete m.pins[id];
    m.refs = m.refs.map((r) => (r === id ? NONE : r)) as Match['refs'];
  }
  m.gk = id;
  m.gkManual = !!id;
  syncPositions(d, mi);
}

/** 한 사람을 확정되지 않은 모든 경기의 GK로 지정(나올 수 없는 경기는 건너뜀). */
export function setGkAll(d: MatchDay, id: string): void {
  const a = d.attendees.find((x) => x.id === id);
  if (!a) return;
  for (let i = 0; i < d.matchCount; i++) {
    if (d.matches[i].confirmed || !isAvailable(a, i + 1)) continue;
    setGk(d, i, id);
  }
}

export function setRef(d: MatchDay, mi: number, slot: 0 | 1 | 2, value: string): void {
  const m = d.matches[mi];
  if (m.confirmed) return;
  // 같은 사람이 두 자리를 맡지 않게 한다
  if (value && !value.startsWith('@')) m.refs = m.refs.map((r) => (r === value ? NONE : r)) as Match['refs'];
  m.refs[slot] = value;
}

/** 직접 고른 칸(고정)을 모두 푼다. 확정된 경기는 그대로. */
export function clearPins(d: MatchDay): void {
  for (let i = 0; i < d.matchCount; i++) {
    const m = d.matches[i];
    if (m.confirmed) continue;
    m.pins = {};
    if (!m.gkManual) m.gk = '';
    m.field = [];
    m.subs = [];
    m.pos = m.gk ? { [m.gk]: { ...GK_POS } } : {};
  }
}

// ---------- 그라운드 ----------

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function movePos(d: MatchDay, mi: number, id: string, p: Pos): void {
  const m = d.matches[mi];
  if (m.confirmed || !m.pos[id]) return;
  m.pos[id] = { x: clamp(p.x, 4, 96), y: clamp(p.y, 4, 96) };
}

/** 그라운드 위의 두 말을 맞바꾼다. 한쪽이 GK면 역할도 함께 바뀐다. */
export function swapOnPitch(d: MatchDay, mi: number, a: string, b: string): void {
  const m = d.matches[mi];
  if (m.confirmed || a === b || !m.pos[a] || !m.pos[b]) return;
  [m.pos[a], m.pos[b]] = [m.pos[b], m.pos[a]];
  const gk = m.gk === a ? a : m.gk === b ? b : '';
  if (gk) {
    const other = gk === a ? b : a;
    m.field = m.field.map((x) => (x === other ? gk : x));
    m.pins[gk] = 'in';
    delete m.pins[other];
    m.gk = other;
    m.gkManual = true;
  }
}

/**
 * 대기 선수를 출전 선수 위에 놓으면 그 자리와 선택 번호를 물려받아 바뀐다.
 * record가 true면 "경기 중 교체"로 남겨서 나간 선수도 그 경기에 뛴 것으로 센다.
 */
export function substitute(d: MatchDay, mi: number, benchId: string, targetId: string, record = false): void {
  const m = d.matches[mi];
  if (m.confirmed || !m.pos[targetId] || m.field.includes(benchId) || m.gk === benchId) return;
  const wasGk = m.gk === targetId;
  const p = m.pos[targetId];
  delete m.pos[targetId];
  if (m.gk === targetId) {
    m.gk = benchId;
    m.gkManual = true;
    delete m.pins[benchId];
  } else {
    m.field = m.field.map((x) => (x === targetId ? benchId : x));
    m.pins[benchId] = 'in';
    m.pins[targetId] = 'out';
  }
  m.refs = m.refs.map((r) => (r === benchId ? NONE : r)) as Match['refs'];
  m.pos[benchId] = p;
  if (record) m.subs = [...m.subs.filter((s) => s.out !== targetId), { out: targetId, in: benchId, gk: wasGk }];
}

/** 방금 바꾼 두 선수를 "경기 중 교체"로 기록한다(inId는 지금 뛰는 선수, outId는 나간 선수). */
export function recordSub(d: MatchDay, mi: number, outId: string, inId: string): boolean {
  const m = d.matches[mi];
  const playing = m.gk === inId || m.field.includes(inId);
  if (m.confirmed || !playing || m.gk === outId || m.field.includes(outId)) return false;
  m.subs = [...m.subs.filter((s) => s.out !== outId), { out: outId, in: inId, gk: m.gk === inId }];
  return true;
}

/** 교체 기록을 지운다. 나간 선수는 그 경기에 뛰지 않은 것이 된다. */
export function clearSub(d: MatchDay, mi: number, outId: string): void {
  const m = d.matches[mi];
  if (m.confirmed) return;
  m.subs = m.subs.filter((s) => s.out !== outId);
}

/** 대기 선수를 그라운드 빈 곳에 놓으면 그 자리로 출전한다(필드 인원까지). */
export function addToFieldAt(d: MatchDay, mi: number, id: string, p: Pos): ToggleResult {
  const m = d.matches[mi];
  if (m.confirmed) return 'locked';
  if (m.field.includes(id) || m.gk === id) return 'added';
  if (m.field.length >= fieldSize(d)) return 'full';
  m.field.push(id);
  m.pins[id] = 'in';
  m.pos[id] = { x: clamp(p.x, 4, 96), y: clamp(p.y, 4, 96) };
  return 'added';
}

/** 출전 선수를 그라운드 밖으로 끌어내면 대기가 된다. */
export function sendToBench(d: MatchDay, mi: number, id: string): void {
  const m = d.matches[mi];
  if (m.confirmed) return;
  if (m.gk === id) {
    m.gk = '';
    m.gkManual = false;
    delete m.pos[id];
  } else if (m.field.includes(id)) {
    removeFromField(m, id);
  }
}

/** 포메이션을 고르면 포지션에 맞는 줄에, 나머지는 선택 순서대로 자리에 놓는다. */
export function applyFormation(d: MatchDay, mi: number, f: Formation): void {
  const m = d.matches[mi];
  if (m.confirmed) return;
  m.formation = f;
  m.pos = layout(f, m.field, m.gk, Object.fromEntries(d.attendees.map((a) => [a.id, a.role])));
}

/** 이전 경기의 배치를 가져온다. 두 경기 모두 뛰는 사람은 같은 자리, 나머지는 빈 자리에. */
export function copyPrevPositions(d: MatchDay, mi: number): boolean {
  if (mi <= 0) return false;
  const m = d.matches[mi];
  const prev = d.matches[mi - 1];
  if (m.confirmed || Object.keys(prev.pos).length === 0) return false;
  m.formation = prev.formation;
  const pos: Record<string, Pos> = {};
  for (const id of m.field) if (prev.field.includes(id) && prev.pos[id]) pos[id] = { ...prev.pos[id] };
  const spots = [
    ...prev.field.filter((id) => !m.field.includes(id) && prev.pos[id]).map((id) => prev.pos[id]),
    ...formationSlots(m.formation),
  ];
  for (const id of m.field) {
    if (pos[id]) continue;
    const taken = Object.values(pos);
    const i = spots.findIndex((s) => !taken.some((p) => Math.hypot(p.x - s.x, p.y - s.y) < 9));
    pos[id] = i >= 0 ? { ...spots.splice(i, 1)[0] } : { x: 50, y: 50 };
  }
  if (m.gk) pos[m.gk] = { ...GK_POS };
  m.pos = pos;
  return true;
}

// ---------- 기록 ----------

/** GT 득점을 바꾸면 득점자 줄 수를 그 숫자에 맞춘다. */
export function setScore(d: MatchDay, mi: number, side: 'gt' | 'opp', n: number): void {
  const m = d.matches[mi];
  if (m.confirmed) return;
  const v = clamp(Math.round(n), 0, 10);
  if (side === 'opp') {
    m.opp = v;
    return;
  }
  m.gt = v;
  while (m.goals.length < v) m.goals.push({ scorer: NONE, assist: NONE });
  m.goals.length = v;
}

/** 득점을 줄일 때 사라지는 줄에 이미 입력한 내용이 있는지. */
export function wouldDropGoals(m: Match, n: number): boolean {
  return m.goals.slice(n).some((g) => g.scorer !== NONE || g.assist !== NONE);
}

export function setGoal(d: MatchDay, mi: number, idx: number, patch: { scorer?: string; assist?: string }): void {
  const m = d.matches[mi];
  const g = m.goals[idx];
  if (m.confirmed || !g) return;
  if (patch.scorer !== undefined) {
    g.scorer = patch.scorer;
    if (g.scorer.startsWith('@')) g.assist = NONE; // 자책골이면 도움 없음
    else if (g.assist === g.scorer) g.assist = NONE; // 득점자 본인은 도움이 될 수 없다
  }
  if (patch.assist !== undefined && patch.assist !== g.scorer) g.assist = patch.assist;
}

export function setConfirmed(d: MatchDay, mi: number, v: boolean): void {
  d.matches[mi].confirmed = v;
}

/** 전체 경기 수를 줄일 때 뒤쪽 경기에 입력한 내용이 있는지. */
export function hasDataBeyond(d: MatchDay, count: number): boolean {
  return d.matches.slice(count).some((m) => m.field.length > 0 || m.gk || m.gt > 0 || m.opp > 0 || m.confirmed);
}

/** 경기 인원(GK 포함). 이미 짠 라인업은 건드리지 않고 "다시 분배" 표시만 한다. */
export function setTeamSize(d: MatchDay, size: number): void {
  if (!TEAM_SIZES.includes(size) || size === d.teamSize) return;
  d.teamSize = size;
  if (d.distributed) d.stale = true;
}

export function setMatchCount(d: MatchDay, count: number): void {
  d.matchCount = clamp(count, 1, MAX_MATCHES);
  for (let i = d.matchCount; i < MAX_MATCHES; i++) d.matches[i] = emptyMatch();
  for (const a of d.attendees) {
    if (a.status.type !== 'normal' && a.status.from > d.matchCount) a.status = { type: 'normal' };
  }
}
