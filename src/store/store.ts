// 앱 상태. 입력 즉시 IndexedDB에 저장하고, 다시 켜면 마지막 상태로 복원한다.
import { useEffect, useState } from 'preact/hooks';
import { decodeBytes, emptyRoster, exported, parseRoster, syncRoster } from '../model/csv';
import { isBlank, newDay, todayIso } from '../model/day';
import { demoDay, DEMO_ROSTER } from '../model/demo';
import { DEFAULT_TEAM_SIZE, DEFAULT_VENUE, type MatchDay, type Roster } from '../model/types';
import { dbGetAll, dbWrite } from './db';

export const KEEP_DAYS = 4;
const UNDO_LIMIT = 30;

interface Snap {
  day: MatchDay;
  roster: Roster;
  sel: number;
}

export interface PwaState {
  supported: boolean;
  offlineReady: boolean; // 필요한 파일이 모두 저장됨
  updateReady: boolean; // 새 버전이 대기 중
  persisted: boolean | null; // 저장소 영구 보관 여부(null: 알 수 없음)
  standalone: boolean; // 홈 화면 앱(주소창 없는 화면)으로 열려 있음
  installable: boolean; // 브라우저가 설치할 수 있다고 알려 줌(설치 버튼을 보여 준다)
  installed: boolean; // 방금 이 화면에서 설치함
}

/** 화면 전체를 덮는 보기. 꺼졌다 켜져도 보던 화면으로 돌아오도록 함께 저장한다. */
export type View = 'main' | 'big' | 'attend' | 'show' | 'result';
const VIEWS: View[] = ['main', 'big', 'attend', 'show', 'result'];
const asView = (v: unknown): View => (VIEWS.includes(v as View) ? (v as View) : 'main');

/** 구글 시트로 결과 보내기. 받는 주소는 앱과 함께 배포하고(public/upload.json), 암호는 태블릿마다 한 번 넣는다. */
export interface UploadState {
  url: string; // 받는 주소. 비어 있으면 보내기 기능을 숨긴다
  code: string; // 보내기 암호(숫자). 저장소에는 넣지 않는다
}

export interface State {
  loaded: boolean;
  roster: Roster;
  days: MatchDay[];
  currentId: string;
  sel: number; // 선택한 경기(0부터)
  view: View; // 보고 있던 화면(출석 받기, 크게 보기, 보여주기, 결과)
  saveFailed: boolean; // 마지막 저장이 실패함(화면에 경고를 띄운다)
  upload: UploadState; // 구글 시트로 결과 보내기 설정
  undo: Snap[];
  pwa: PwaState;
  demo: boolean; // 시안·테스트용 예시 데이터(저장하지 않음)
}

let state: State = {
  loaded: false,
  roster: emptyRoster(),
  days: [],
  currentId: '',
  sel: 0,
  view: 'main',
  saveFailed: false,
  upload: { url: '', code: '' },
  undo: [],
  pwa: { supported: false, offlineReady: false, updateReady: false, persisted: null, standalone: false, installable: false, installed: false },
  demo: false,
};

const listeners = new Set<() => void>();

function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getState(): State {
  return state;
}

export function useStore(): State {
  const [, force] = useState(0);
  const seen = state;
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    // 화면이 그려진 뒤 구독하기 전에 값이 바뀌었으면(첫 불러오기가 빨리 끝난 경우) 한 번 더 그린다
    if (state !== seen) l();
    return () => {
      listeners.delete(l);
    };
  }, []);
  return state;
}

export function current(): MatchDay {
  return state.days.find((d) => d.id === state.currentId)!;
}

// ---------- 저장 ----------

let writeChain: Promise<void> = Promise.resolve();
export let lastSaveError: unknown = null;

function persist(entries: Record<string, unknown>): void {
  if (state.demo) return;
  writeChain = writeChain
    .then(() => dbWrite(entries))
    .then(() => {
      if (state.saveFailed) set({ saveFailed: false });
    })
    .catch((e) => {
      lastSaveError = e;
      console.error('저장 실패', e);
      if (!state.saveFailed) set({ saveFailed: true });
    });
}

/** 저장이 끝날 때까지 기다린다(테스트용). */
export function flush(): Promise<void> {
  return writeChain;
}

const meta = () => ({ currentId: state.currentId, sel: state.sel, view: state.view });

// ---------- 시작 ----------

/** 예전 버전에서 저장한 경기일에 나중에 생긴 항목(경기 인원, 교체 기록)을 채운다. */
function upgradeDay(d: MatchDay): MatchDay {
  d.teamSize ??= DEFAULT_TEAM_SIZE;
  d.sentRev ??= 0;
  d.sentHash ??= '';
  d.sendWanted ??= false;
  for (const m of d.matches) m.subs ??= [];
  return d;
}

/**
 * 앱에 함께 들어 있는 기본 명단(public/roster.csv). 설치하면 오프라인 파일로 함께 저장되므로
 * 태블릿마다 명단 파일을 따로 넘길 필요가 없다. 새 버전을 적용해야 새 명단이 보인다.
 */
async function bundledRoster(): Promise<Roster | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 4000);
  try {
    const res = await fetch('./roster.csv', { signal: stop.signal });
    if (!res.ok) return null;
    return parseRoster(decodeBytes(await res.arrayBuffer())).roster;
  } catch {
    return null; // 받지 못하면 이번에는 건너뛰고 다음에 열 때 다시 본다
  } finally {
    clearTimeout(timer);
  }
}

/** 앱에 함께 들어 있는 결과 받는 주소(public/upload.json). 없거나 비어 있으면 보내기 기능을 숨긴다. */
async function bundledUploadUrl(): Promise<string> {
  try {
    const res = await fetch('./upload.json');
    if (!res.ok) return '';
    const url = ((await res.json()) as { url?: unknown }).url;
    return typeof url === 'string' && /^https?:\/\//.test(url) ? url : '';
  } catch {
    return '';
  }
}

export async function init(): Promise<void> {
  const query = new URLSearchParams(location.search);
  const demoN = Number(query.get('demo'));
  const asked = query.get('open'); // 시안·검증용: 주소로 화면을 지정해 연다
  if (demoN > 0) {
    const day = demoDay(demoN);
    // 시안용: ?upload=1이면 보내기 화면이 보이게 가짜 주소와 암호를 넣는다(예시 화면은 실제로 보내지 않는다)
    const upload = query.get('upload') ? { url: 'https://example.invalid/exec', code: '0000' } : state.upload;
    set({ loaded: true, demo: true, roster: { ...DEMO_ROSTER }, days: [day], currentId: day.id, sel: 2, view: asView(asked), upload });
    return;
  }
  let all: Record<string, unknown> = {};
  try {
    all = await dbGetAll();
  } catch (e) {
    lastSaveError = e;
    console.error('불러오기 실패', e);
  }
  let roster = { ...emptyRoster(), ...((all.roster as Roster) ?? {}) };
  // 기본 명단이 지난번에 반영한 것과 다르면 바뀐 부분만 태블릿 명단에 반영한다
  const bundled = await bundledRoster();
  if (bundled) {
    const base = { ...emptyRoster(), ...((all.rosterBase as Roster) ?? {}) };
    if (JSON.stringify(bundled) !== JSON.stringify(base)) {
      roster = syncRoster(roster, base, bundled);
      persist({ roster, rosterBase: bundled });
    }
  }
  const days = Object.keys(all)
    .filter((k) => k.startsWith('day:'))
    .map((k) => upgradeDay(all[k] as MatchDay));
  const m = (all.meta as { currentId?: string; sel?: number; view?: string }) ?? {};
  let currentId = m.currentId && days.some((d) => d.id === m.currentId) ? m.currentId : '';
  if (!currentId && days.length) currentId = sortDays(days)[0].id;
  // 보던 화면은 같은 경기일을 다시 열 때만 되살린다
  const view = asked ? asView(asked) : currentId && currentId === m.currentId ? asView(m.view) : 'main';
  const upload = { url: await bundledUploadUrl(), code: typeof all.uploadCode === 'string' ? all.uploadCode : '' };
  state = { ...state, roster, days, currentId, sel: m.sel ?? 0, view, upload };
  if (!currentId) {
    startNewDay();
  } else {
    const d = current();
    set({ loaded: true, sel: Math.min(state.sel, d.matchCount - 1) });
  }
  set({ loaded: true });
}

export function sortDays(days: MatchDay[]): MatchDay[] {
  return [...days].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}

/**
 * 최근 4경기일만 남긴다. 결과를 한 번도 내보내지 않은(파일 저장도, 구글 시트로 보내기도 안 한) 경기일은 지우지 않는다.
 * 아무것도 입력하지 않은 빈 경기일은 정리한다.
 */
export function pruneDays(days: MatchDay[], keepId: string): { keep: MatchDay[]; drop: MatchDay[] } {
  const keep: MatchDay[] = [];
  const drop: MatchDay[] = [];
  const kept = sortDays(days.filter((d) => d.id === keepId || !isBlank(d)));
  for (const d of days) if (!kept.includes(d)) drop.push(d);
  kept.forEach((d, i) => {
    if (i >= KEEP_DAYS && exported(d) && d.id !== keepId) drop.push(d);
    else keep.push(d);
  });
  return { keep, drop };
}

// ---------- 경기일 ----------

export function startNewDay(date = todayIso()): void {
  const day = newDay(state.roster, date);
  const { keep, drop } = pruneDays([...state.days, day], day.id);
  state = { ...state, days: keep, currentId: day.id, sel: 0, view: 'main', undo: [] };
  const entries: Record<string, unknown> = { [`day:${day.id}`]: day, meta: meta() };
  for (const d of drop) entries[`day:${d.id}`] = undefined;
  persist(entries);
  set({});
}

export function openDay(id: string): void {
  if (!state.days.some((d) => d.id === id)) return;
  const { keep, drop } = pruneDays(state.days, id);
  state = { ...state, days: keep, currentId: id, sel: 0, view: 'main', undo: [] };
  const entries: Record<string, unknown> = { meta: meta() };
  for (const d of drop) entries[`day:${d.id}`] = undefined;
  persist(entries);
  set({});
}

export function deleteDay(id: string): void {
  if (id === state.currentId) return;
  set({ days: state.days.filter((d) => d.id !== id) });
  persist({ [`day:${id}`]: undefined });
}

// ---------- 바꾸기 ----------

function pushUndo(): Snap[] {
  return [...state.undo, { day: current(), roster: state.roster, sel: state.sel }].slice(-UNDO_LIMIT);
}

/** 현재 경기일을 바꾼다. fn은 복사본을 받아 직접 고친다. */
export function mutate(fn: (d: MatchDay) => void, opts: { undoable?: boolean } = {}): void {
  const before = current();
  const draft = structuredClone(before);
  fn(draft);
  const undo = opts.undoable === false ? state.undo : pushUndo();
  const sel = Math.min(state.sel, draft.matchCount - 1);
  set({ days: state.days.map((d) => (d.id === draft.id ? draft : d)), undo, sel });
  persist({ [`day:${draft.id}`]: draft, meta: meta() });
}

export function mutateRoster(fn: (r: Roster) => void): void {
  const draft = structuredClone(state.roster);
  fn(draft);
  set({ roster: draft, undo: pushUndo() });
  persist({ roster: draft });
}

/** 명단과 현재 경기일을 한 번에 바꾼다(새 상대 팀 추가처럼 둘이 함께 바뀌는 경우). */
export function mutateBoth(fn: (d: MatchDay, r: Roster) => void): void {
  const day = structuredClone(current());
  const roster = structuredClone(state.roster);
  fn(day, roster);
  set({ days: state.days.map((d) => (d.id === day.id ? day : d)), roster, undo: pushUndo() });
  persist({ [`day:${day.id}`]: day, roster });
}

/** 경기일 하나를 고유번호로 찾아 고친다(되돌리기 대상이 아닌 보내기 상태 기록용. 열려 있지 않은 경기일도 고친다). */
export function updateDay(id: string, fn: (d: MatchDay) => void): void {
  const before = state.days.find((d) => d.id === id);
  if (!before) return;
  const draft = structuredClone(before);
  fn(draft);
  set({ days: state.days.map((d) => (d.id === id ? draft : d)) });
  persist({ [`day:${id}`]: draft });
}

export function setUploadCode(code: string): void {
  set({ upload: { ...state.upload, code } });
  persist({ uploadCode: code });
}

export function canUndo(): boolean {
  return state.undo.length > 0;
}

/** 직전 동작 되돌리기. 결과 파일 저장 기록(수정 차수)은 되돌리지 않는다. */
export function undo(): boolean {
  const snap = state.undo[state.undo.length - 1];
  if (!snap) return false;
  const cur = current();
  const day: MatchDay = {
    ...snap.day,
    rev: cur.rev,
    savedRev: cur.savedRev,
    savedHash: cur.savedHash,
    sentRev: cur.sentRev,
    sentHash: cur.sentHash,
    sendWanted: cur.sendWanted,
  };
  set({
    days: state.days.map((d) => (d.id === day.id ? day : d)),
    roster: snap.roster,
    sel: Math.min(snap.sel, day.matchCount - 1),
    undo: state.undo.slice(0, -1),
  });
  persist({ [`day:${day.id}`]: day, roster: snap.roster, meta: meta() });
  return true;
}

export function setSel(mi: number): void {
  if (mi === state.sel) return;
  set({ sel: mi });
  persist({ meta: meta() });
}

/** 화면을 바꾼다. 꺼졌다 켜져도 이 화면으로 돌아오도록 바로 저장한다. */
export function setView(view: View): void {
  if (view === state.view) return;
  set({ view });
  persist({ meta: meta() });
}

export function setPwa(patch: Partial<PwaState>): void {
  set({ pwa: { ...state.pwa, ...patch } });
}

/** 경기장 목록: 명단이 비어 있어도 기본 경기장은 고를 수 있게 한다. */
export function venueOptions(r: Roster): string[] {
  return r.venues.length ? r.venues : [DEFAULT_VENUE];
}
