// 화면에서 일어나는 동작의 흐름(확인 → 변경 → 알림). 컴포넌트는 여기 함수를 부르기만 한다.
import { bodyHash, decodeBytes, exported, mergeRoster, nextRev, parseRoster, resultCsv, resultFileName, rosterCsv, rosterSize, yymmdd } from '../model/csv';
import {
  addAttendee,
  applyFormation,
  clearPins,
  clearSub,
  copyPrevPositions,
  hasDataBeyond,
  isBlank,
  isUsed,
  moveAttendee,
  removeAttendee,
  renameAttendee,
  setConfirmed,
  setGoal,
  setMatchCount,
  setRealName,
  setScore,
  setStatus,
  setTeamSize,
  substitute,
  todayIso,
  toggleCell,
  wouldDropGoals,
} from '../model/day';
import { FORMATIONS } from '../model/formations';
import { distribute, fieldCount, fieldSize, isAvailable, restingIds } from '../model/lineup';
import { findAttendee, label, shortName } from '../model/names';
import { DEFAULT_TEAM_SIZE, NO_ASSIST, NONE, OPP, OWN_GOAL, TEAM_SIZES, type Formation, type Kind, type MatchDay, type Status } from '../model/types';
import { APP_VERSION, canShareFiles, pickFile, readFile, saveFile, shareFile } from '../platform';
import { current, getState, mutate, mutateBoth, mutateRoster, setSel, setUploadCode, startNewDay, undo, updateDay, venueOptions } from '../store/store';
import { sendDay, testConnection, type SendResult } from '../upload';
import { askCode, confirmBox, pick, promptText, toast, type Option, type OptionGroup } from './host';

const NEW = '@new';

// ---------- 출석 ----------

/** 이름을 누른 뒤: "7번 선수3, 맞습니까?" 확인 → 등록 → 몇 초 동안 취소 가능. */
export async function registerFlow(kind: Kind, name: string): Promise<boolean> {
  const d = current();
  const no = d.attendees.length + 1;
  const shown = kind === 'regular' ? `${name}(용병)` : name;
  const ok = await confirmBox({ title: `${no}번 ${shown}, 맞습니까?`, ok: '맞습니다', cancel: '아니오' });
  if (ok !== true) return false;
  let id = '';
  let late = 0;
  mutate((x) => {
    const a = addAttendee(x, kind, name);
    if (a) {
      id = a.id;
      if (a.status.type === 'late') late = a.status.from;
    }
  });
  if (!id) {
    toast('이미 출석한 이름입니다', { tone: 'warn' });
    return false;
  }
  toast(late ? `${no}번 ${shown} 출석 · 확정된 경기가 있어 ${late}경기부터 늦참` : `${no}번 ${shown} 출석`, {
    action: '취소',
    ms: 6000,
    onAction: () => {
      if (findAttendee(current(), id)) mutate((x) => removeAttendee(x, id));
      toast(`${shown} 출석을 취소했습니다`);
    },
  });
  return true;
}

export async function deleteAttendeeFlow(id: string): Promise<boolean> {
  const d = current();
  const a = findAttendee(d, id);
  if (!a) return false;
  const used = isUsed(d, id);
  const ok = await confirmBox({
    title: `${label(a)} 삭제`,
    body: used
      ? '이미 라인업이나 기록에 들어가 있습니다. 삭제하면 그 칸은 비워지고, 득점·도움은 "미지정"이 됩니다.'
      : '출석 명단에서 지우고 뒤 순번을 당깁니다.',
    ok: '삭제',
    danger: true,
  });
  if (ok !== true) return false;
  mutate((x) => removeAttendee(x, id));
  toast(`${label(a)} 삭제`, { action: '되돌리기', onAction: () => undo() });
  return true;
}

export async function moveAttendeeFlow(id: string): Promise<void> {
  const d = current();
  const from = d.attendees.findIndex((a) => a.id === id);
  if (from < 0) return;
  const v = await pick({
    title: `${label(d.attendees[from])} · 몇 번으로 옮길까요?`,
    value: String(from),
    cols: 6,
    groups: [{ options: d.attendees.map((_, i) => ({ value: String(i), label: `${i + 1}번` })) }],
  });
  if (v === undefined || Number(v) === from) return;
  mutate((x) => moveAttendee(x, id, Number(v)));
}

export async function statusFlow(id: string, type: Status['type']): Promise<void> {
  const d = current();
  if (type === 'normal') {
    mutate((x) => setStatus(x, id, { type: 'normal' }));
    return;
  }
  if (d.matchCount < 2) {
    toast('경기가 1개뿐이라 늦참·조퇴를 정할 수 없습니다', { tone: 'warn' });
    return;
  }
  const word = type === 'late' ? '늦참' : '조퇴';
  const v = await pick({
    title: type === 'late' ? '늦참 · 몇 경기부터 뛰나요?' : '조퇴 · 몇 경기부터 빠지나요?',
    groups: [{ options: Array.from({ length: d.matchCount - 1 }, (_, i) => ({ value: String(i + 2), label: `${i + 2}경기부터` })) }],
  });
  if (v === undefined) return;
  mutate((x) => setStatus(x, id, { type, from: Number(v) }));
  toast(`${word}: ${v}경기부터`);
}

export async function realNameFlow(id: string): Promise<void> {
  const a = findAttendee(current(), id);
  if (!a) return;
  const v = await promptText({ title: `${a.name} 실명 입력`, value: a.realName ?? '', placeholder: '이름', hint: '비워 두면 실명을 지웁니다. 입력하지 않아도 모든 기능을 쓸 수 있습니다.' });
  if (v === undefined) return;
  mutate((x) => setRealName(x, id, v));
}

export function renameTo(id: string, kind: Kind, name: string): void {
  let ok = false;
  mutate((x) => {
    ok = renameAttendee(x, id, kind, name);
  });
  if (!ok) toast('이미 출석한 이름입니다', { tone: 'warn' });
}

// ---------- 라인업 ----------

const TOGGLE_MSG: Record<string, string> = {
  locked: '확정된 경기입니다. 스코어 칸에서 확정을 풀면 고칠 수 있습니다',
  away: '이 경기에는 나올 수 없는 선수입니다(늦참·조퇴)',
  gk: '이 경기의 GK입니다. 심판·GK 칸에서 바꿀 수 있습니다',
};

export function tapCell(mi: number, id: string): void {
  setSel(mi);
  const d = structuredClone(current());
  const res = toggleCell(d, mi, id);
  if (res === 'added' || res === 'removed') {
    mutate((x) => void toggleCell(x, mi, id));
    return;
  }
  if (res === 'sub') return void clearSubFlow(mi, id);
  const full = `필드 ${fieldSize(d)}명을 모두 골랐습니다. 다른 선수를 먼저 빼 주세요`;
  toast(res === 'full' ? full : TOGGLE_MSG[res], { tone: 'warn' });
}

// ---------- 경기 중 교체 ----------

/** "경기 중 교체" 버튼: 나가는 선수 → 들어가는 선수를 차례로 고른다. 둘 다 그 경기에 뛴 것으로 남는다. */
export async function subFlow(mi: number): Promise<void> {
  const d = current();
  const m = d.matches[mi];
  if (m.confirmed) return void toast(TOGGLE_MSG.locked, { tone: 'warn' });
  const playing = [...m.field, ...(m.gk ? [m.gk] : [])];
  const bench = restingIds(d, mi);
  if (playing.length === 0) return void toast('먼저 이 경기에 뛸 선수를 골라 주세요', { tone: 'warn' });
  if (bench.length === 0) return void toast('대기 선수가 없어 교체할 수 없습니다', { tone: 'warn' });
  const name = (id: string) => shortName(findAttendee(d, id)!);
  const out = await pick({
    title: `${mi + 1}경기 교체 · 나가는 선수`,
    groups: [{ options: playing.map((id) => ({ value: id, label: name(id), sub: m.gk === id ? 'GK' : undefined })) }],
  });
  if (!out) return;
  const inn = await pick({
    title: `${name(out)} 대신 들어가는 선수`,
    groups: [{ options: bench.map((id) => ({ value: id, label: name(id), sub: `${fieldCount(d, id, mi)}경기 출전` })) }],
  });
  if (!inn) return;
  mutate((x) => substitute(x, mi, inn, out, true));
  toast(`교체: ${name(out)} → ${name(inn)} · 둘 다 출전으로 기록`, { action: '되돌리기', onAction: () => undo() });
}

/** 표에서 "교체" 칸을 눌렀을 때: 잘못 넣은 교체 기록을 지운다. */
async function clearSubFlow(mi: number, id: string): Promise<void> {
  const a = findAttendee(current(), id);
  if (!a) return;
  const ok = await confirmBox({
    title: `${shortName(a)} · ${mi + 1}경기 교체로 나간 선수`,
    body: '교체 기록을 지울까요? 지우면 이 경기에 뛰지 않은 것으로 바뀝니다.',
    ok: '교체 기록 지우기',
    danger: true,
  });
  if (ok === true) mutate((x) => clearSub(x, mi, id));
}

export async function autoDistributeFlow(): Promise<void> {
  const d = current();
  if (d.attendees.length === 0) {
    toast('먼저 출석을 받아 주세요', { tone: 'warn' });
    return;
  }
  const open = d.matches.slice(0, d.matchCount).filter((m) => !m.confirmed);
  if (open.length === 0) {
    toast('모든 경기가 확정돼 있습니다', { tone: 'warn' });
    return;
  }
  const hasPins = open.some((m) => Object.keys(m.pins).length > 0);
  const hasAny = open.some((m) => m.field.length > 0);
  let reset = false;
  if (hasAny) {
    const r = await confirmBox({
      title: '자동 분배',
      body: hasPins
        ? '확정하지 않은 경기의 라인업을 다시 나눕니다. 직접 고른 칸은 그대로 둘까요?'
        : '확정하지 않은 경기의 라인업을 다시 나눕니다.',
      ok: hasPins ? '고른 칸 유지하고 분배' : '분배',
      alt: hasPins ? '전부 새로 분배' : undefined,
    });
    if (r === false) return;
    reset = r === 'alt';
  }
  mutate((x) => {
    if (reset) clearPins(x);
    Object.assign(x, distribute(x));
  });
  const after = current();
  const short = after.matches.slice(0, after.matchCount).some((m) => !m.confirmed && (m.field.length < fieldSize(after) || !m.gk));
  toast(short ? '분배했습니다. 인원이 모자란 경기는 있는 인원으로 채웠습니다' : '분배했습니다', {
    action: '되돌리기',
    onAction: () => undo(),
  });
}

export async function formationFlow(mi: number): Promise<void> {
  const m = current().matches[mi];
  if (m.confirmed) return void toast(TOGGLE_MSG.locked, { tone: 'warn' });
  const v = await pick({
    title: `${mi + 1}경기 포메이션`,
    value: m.formation,
    cols: 5,
    groups: [{ options: FORMATIONS.map((f) => ({ value: f, label: f })) }],
  });
  if (v === undefined) return;
  mutate((x) => applyFormation(x, mi, v as Formation));
}

export function copyPrevFlow(mi: number): void {
  const d = current();
  if (d.matches[mi].confirmed) return void toast(TOGGLE_MSG.locked, { tone: 'warn' });
  if (mi === 0 || Object.keys(d.matches[mi - 1].pos).length === 0) return void toast('이전 경기에 배치가 없습니다', { tone: 'warn' });
  mutate((x) => void copyPrevPositions(x, mi));
  toast(`${mi}경기 배치를 가져왔습니다`, { action: '되돌리기', onAction: () => undo() });
}

/** 사람 고르기 목록: 그 경기에 쉬는 사람을 먼저 보여준다. */
export function peopleGroups(d: MatchDay, mi: number, restFirst: boolean, exclude: string[] = []): OptionGroup[] {
  const m = d.matches[mi];
  const rest = new Set(restingIds(d, mi));
  const opt = (id: string): Option => ({ value: id, label: shortName(findAttendee(d, id)!) });
  const ok = (id: string) => !exclude.includes(id);
  const playing = [...m.field, ...(m.gk ? [m.gk] : [])].filter(ok);
  const resting = d.attendees.map((a) => a.id).filter((id) => rest.has(id) && ok(id));
  const away = d.attendees.filter((a) => !isAvailable(a, mi + 1)).map((a) => a.id).filter(ok);
  const g1: OptionGroup = { title: '이 경기 출전', options: playing.map(opt) };
  const g2: OptionGroup = { title: '쉬는 선수', options: resting.map(opt) };
  const g3: OptionGroup = { title: '늦참·조퇴', options: away.map(opt) };
  return restFirst ? [g2, g1, g3] : [g1, g2, g3];
}

// ---------- 기록 ----------

export async function scoreFlow(mi: number, side: 'gt' | 'opp', n: number): Promise<void> {
  const m = current().matches[mi];
  if (m.confirmed) return void toast('확정을 풀어야 고칠 수 있습니다', { tone: 'warn' });
  if (side === 'gt' && n < m.gt && wouldDropGoals(m, n)) {
    const ok = await confirmBox({
      title: `GT 득점을 ${n}으로 줄일까요?`,
      body: `이미 입력한 득점자 줄 ${m.gt - n}개가 사라집니다.`,
      ok: '줄이기',
      danger: true,
    });
    if (ok !== true) return;
  }
  mutate((x) => setScore(x, mi, side, n));
}

export async function scorerFlow(mi: number, idx: number): Promise<void> {
  const d = current();
  const g = d.matches[mi].goals[idx];
  if (!g) return;
  const groups = peopleGroups(d, mi, false);
  groups.push({ title: '기타', options: [{ value: OWN_GOAL, label: '상대 자책골' }, { value: NONE, label: '미지정', tone: 'mute' }] });
  const v = await pick({ title: `${mi + 1}경기 ${idx + 1}번째 골 · 득점자`, value: g.scorer, groups, cols: 6 });
  if (v === undefined) return;
  mutate((x) => setGoal(x, mi, idx, { scorer: v }));
}

export async function assistFlow(mi: number, idx: number): Promise<void> {
  const d = current();
  const g = d.matches[mi].goals[idx];
  if (!g || g.scorer === OWN_GOAL) return;
  const groups: OptionGroup[] = [
    { options: [{ value: NO_ASSIST, label: '없음' }, { value: NONE, label: '미지정', tone: 'mute' }] },
    ...peopleGroups(d, mi, false, [g.scorer]),
  ];
  const v = await pick({ title: `${mi + 1}경기 ${idx + 1}번째 골 · 도움`, value: g.assist, groups, cols: 6 });
  if (v === undefined) return;
  mutate((x) => setGoal(x, mi, idx, { assist: v }));
}

export function confirmMatch(mi: number, v: boolean): void {
  mutate((x) => setConfirmed(x, mi, v));
  toast(v ? `${mi + 1}경기 확정 · 라인업과 기록을 잠갔습니다` : `${mi + 1}경기 확정을 풀었습니다`);
}

// ---------- 경기 정보 ----------

const TIMES = [
  '06:00~09:00', '06:00~08:00', '06:00~08:30', '07:00~09:00',
  '07:00~10:00', '08:00~10:00', '08:00~11:00', '09:00~11:00',
  '10:00~12:00', '12:00~14:00', '14:00~16:00', '16:00~18:00',
  '18:00~20:00', '19:00~21:00', '20:00~22:00',
];

export async function timeFlow(): Promise<void> {
  const d = current();
  const v = await pick({ title: '시간', value: d.time, cols: 4, groups: [{ options: TIMES.map((t) => ({ value: t, label: t })) }] });
  if (v) mutate((x) => void (x.time = v));
}

export async function venueFlow(): Promise<void> {
  const d = current();
  const list = venueOptions(getState().roster);
  const options = [...new Set([...list, d.venue])].map((n) => ({ value: n, label: n }));
  const v = await pick({ title: '경기장', value: d.venue, cols: 3, groups: [{ options }, { options: [{ value: NEW, label: '새 경기장 추가', tone: 'accent' }] }] });
  if (v === undefined) return;
  if (v !== NEW) return void mutate((x) => void (x.venue = v));
  const name = await promptText({ title: '새 경기장 이름', placeholder: '경기장 이름', ok: '추가' });
  if (!name) return;
  mutateBoth((x, r) => {
    if (r.venues.length === 0) r.venues.push(...list);
    if (!r.venues.includes(name)) r.venues.push(name);
    x.venue = name;
  });
}

export async function opponentFlow(): Promise<void> {
  const d = current();
  const list = getState().roster.opponents;
  const groups: OptionGroup[] = [
    { options: list.map((n) => ({ value: n, label: n })) },
    { options: [{ value: NEW, label: '새 팀 추가', tone: 'accent' }] },
  ];
  const v = await pick({ title: '상대 팀', value: d.opponent, cols: 4, groups });
  if (v === undefined) return;
  if (v !== NEW) return void mutate((x) => void (x.opponent = v));
  const name = await promptText({ title: '새 상대 팀 이름', placeholder: '팀 이름', ok: '추가', hint: '한 번 입력하면 다음부터는 목록에서 고를 수 있습니다.' });
  if (!name) return;
  mutateBoth((x, r) => {
    if (!r.opponents.includes(name)) r.opponents.push(name);
    x.opponent = name;
  });
}

export async function matchCountFlow(): Promise<void> {
  const d = current();
  const v = await pick({
    title: '경기 수 · 경기 인원',
    value: [`n${d.matchCount}`, `s${d.teamSize}`],
    cols: 6,
    groups: [
      { title: '전체 경기 수', options: [1, 2, 3, 4, 5, 6].map((n) => ({ value: `n${n}`, label: `${n}경기` })) },
      {
        title: '경기 인원 · 상대 인원이 모자랄 때만 바꿉니다',
        options: TEAM_SIZES.map((s) => ({ value: `s${s}`, label: `${s}대${s}`, sub: s === DEFAULT_TEAM_SIZE ? '기본' : `필드 ${s - 1}명 + GK` })),
      },
    ],
  });
  if (v === undefined) return;
  if (v.startsWith('s')) return teamSizeChange(Number(v.slice(1)));
  const n = Number(v.slice(1));
  if (n < d.matchCount && hasDataBeyond(d, n)) {
    const ok = await confirmBox({
      title: `${n}경기로 줄일까요?`,
      body: `${n + 1}경기부터 입력한 라인업과 기록이 지워집니다.`,
      ok: '줄이기',
      danger: true,
    });
    if (ok !== true) return;
  }
  mutate((x) => setMatchCount(x, n));
}

function teamSizeChange(size: number): void {
  const d = current();
  if (size === d.teamSize) return;
  mutate((x) => setTeamSize(x, size));
  const lined = d.matches.slice(0, d.matchCount).some((m) => !m.confirmed && m.field.length > 0);
  const what = size === DEFAULT_TEAM_SIZE ? '11대11(기본)' : `${size}대${size}`;
  toast(`경기 인원 ${what}${lined ? ' · "다시 분배"를 눌러 주세요' : ''}`, { action: '되돌리기', onAction: () => undo() });
}

// ---------- 결과 파일 ----------

export function resultTitle(d: MatchDay): string {
  return `GT FC ${yymmdd(d.date)} ${d.opponent || '상대 팀'}`;
}

/** 결과 파일을 만든다. 저장한 뒤 내용을 고쳤으면 고유번호는 그대로 두고 수정 차수만 올린다. */
export async function saveResultFlow(mode: 'save' | 'share'): Promise<boolean> {
  const d = current();
  const rev = nextRev(d);
  const text = resultCsv(d, rev, APP_VERSION);
  const name = resultFileName(d);
  if (mode === 'share') {
    const ok = await shareFile(name, text, resultTitle(d));
    if (!ok) return false;
  } else {
    saveFile(name, text);
  }
  mutate(
    (x) => {
      x.rev = rev;
      x.savedRev = rev;
      x.savedHash = bodyHash(x);
    },
    { undoable: false },
  );
  toast(mode === 'share' ? `결과 파일을 공유했습니다 (수정 ${rev}차)` : `${name} 저장 (수정 ${rev}차)`);
  return true;
}

export { canShareFiles };

// ---------- 결과 업로드(받는 곳은 사용자의 구글 시트지만 화면에서는 "업로드"라고만 한다) ----------

/** 업로드 암호를 숫자판으로 받는다. 태블릿마다 한 번만 넣으면 된다. */
export async function uploadCodeFlow(): Promise<boolean> {
  const code = await askCode({ title: '업로드 암호', hint: '운영 담당자에게 받은 숫자 암호를 눌러 주세요. 이 태블릿에 한 번만 넣으면 됩니다.' });
  if (!code) return false;
  setUploadCode(code);
  return true;
}

const SEND_FAIL: Record<Exclude<SendResult, 'sent' | 'code'>, string> = {
  offline: '인터넷에 연결되지 않아 업로드하지 못했습니다 · 연결되면 자동으로 올립니다',
  setup: '받는 쪽 설정이 끝나지 않았습니다 · 운영 담당자에게 알려 주세요',
  rejected: '업로드가 거절됐습니다 · 결과 파일을 저장해서 전달해 주세요',
  unset: '업로드할 곳이 아직 연결되지 않았습니다',
};

/** 지금 경기일의 결과를 업로드한다. 인터넷이 안 되면 "업로드 대기"로 남고, 연결되면 자동으로 올린다. */
export async function sendResultFlow(): Promise<boolean> {
  const id = current().id;
  if (!getState().upload.url) return void toast(SEND_FAIL.unset, { tone: 'warn' }), false;
  if (!getState().upload.code && !(await uploadCodeFlow())) return false;
  for (let tries = 0; tries < 3; tries++) {
    // 보내는 도중에 꺼져도 다음에 켰을 때 이어서 보내도록 먼저 표시해 둔다
    updateDay(id, (x) => void (x.sendWanted = true));
    const r = await sendDay(id);
    if (r === 'sent') {
      const d = getState().days.find((x) => x.id === id);
      toast(`결과를 업로드했습니다 (수정 ${d?.sentRev ?? 1}차)`);
      return true;
    }
    if (r !== 'code') return void toast(SEND_FAIL[r], { tone: 'warn', ms: 6000 }), false;
    toast('업로드 암호가 맞지 않습니다 · 다시 넣어 주세요', { tone: 'warn' });
    if (!(await uploadCodeFlow())) return false;
  }
  return false;
}

/** 관리 → 앱 정보: 주소와 암호가 맞는지 확인만 한다(결과는 보내지 않는다). */
export async function testUploadFlow(): Promise<boolean> {
  if (!getState().upload.code && !(await uploadCodeFlow())) return false;
  const r = await testConnection();
  if (r === 'sent') return void toast('연결 확인 완료 · 이 태블릿에서 결과를 업로드할 수 있습니다', { ms: 5000 }), true;
  if (r === 'code') return void toast('업로드 암호가 맞지 않습니다 · "암호 바꾸기"로 다시 넣어 주세요', { tone: 'warn', ms: 6000 }), false;
  toast(r === 'offline' ? '연결하지 못했습니다 · 인터넷 연결을 확인해 주세요' : SEND_FAIL[r], { tone: 'warn', ms: 6000 });
  return false;
}

// ---------- 명단 ----------

export function exportRosterFlow(): void {
  const r = getState().roster;
  saveFile(`GTFC_명단_${yymmdd(todayIso())}.csv`, rosterCsv(r));
  toast('명단 파일을 저장했습니다');
}

export async function importRosterFlow(): Promise<boolean> {
  const file = await pickFile();
  if (!file) return false;
  return importRosterFile(file);
}

export async function importRosterFile(file: File): Promise<boolean> {
  let parsed;
  try {
    parsed = parseRoster(decodeBytes(await readFile(file)));
  } catch {
    toast('파일을 읽지 못했습니다', { tone: 'warn' });
    return false;
  }
  const inc = parsed.roster;
  if (rosterSize(inc) === 0) {
    await confirmBox({
      title: '명단을 찾지 못했습니다',
      body: '첫 열에 구분(회원, 용병, 상대팀, 경기장), 둘째 열에 이름이 있는 CSV 파일인지 확인해 주세요.',
      ok: '확인',
      cancel: '닫기',
    });
    return false;
  }
  const summary = `회원 ${inc.members.length}명, 용병 ${inc.regulars.length}명, 상대 팀 ${inc.opponents.length}곳, 경기장 ${inc.venues.length}곳을 읽었습니다.`;
  const base = getState().roster;
  let mode: 'replace' | 'merge' = 'replace';
  if (rosterSize(base) > 0) {
    const r = await confirmBox({ title: '명단 불러오기', body: `${summary} 기존 명단을 어떻게 할까요?`, ok: '없는 이름만 추가', alt: '기존 명단을 바꾸기' });
    if (r === false) return false;
    mode = r === 'alt' ? 'replace' : 'merge';
  }
  mutateRoster((r) => Object.assign(r, mergeRoster(base, inc, mode)));
  toast(`명단을 불러왔습니다 · ${summary}`, { ms: 4500 });
  return true;
}

// ---------- 경기일 ----------

export async function newDayFlow(): Promise<boolean> {
  const d = current();
  if (!isBlank(d)) {
    const unsaved = !exported(d);
    const ok = await confirmBox({
      title: '새 경기를 시작할까요?',
      body: unsaved
        ? '지금 경기는 결과 파일을 아직 저장하지 않았습니다. 지워지지는 않고 "최근 경기"에 "결과 파일 미저장"으로 남습니다.'
        : '지금 경기는 "최근 경기"에서 다시 열 수 있습니다. 최근 4경기일만 보관합니다.',
      ok: '새 경기 시작',
    });
    if (ok !== true) return false;
  }
  startNewDay();
  toast('새 경기를 시작했습니다');
  return true;
}

export { OPP };
