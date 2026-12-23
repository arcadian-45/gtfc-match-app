// 결과 파일(경기 1일치)과 명단 파일의 CSV 형식. 형식 설명은 CLAUDE.md에 있다.
import { fieldCount, gkCount, subOut } from './lineup';
import { findAttendee, totals } from './names';
import { NONE, NO_ASSIST, OPP, OWN_GOAL, ROLE_LABEL, type Attendee, type MatchDay, type Role, type Roster, type RosterList } from './types';

export const APP_FORMAT = 'GTFC-RESULT';
export const FORMAT_VERSION = '2';

function esc(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 엑셀에서 한글이 깨지지 않도록 BOM을 붙이고 줄 끝은 CRLF로 쓴다. */
export function toCsv(rows: (string | number)[][]): string {
  return '\uFEFF' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}

const KIND_LABEL: Record<Attendee['kind'], string> = { member: '회원', regular: '용병', guest: '새 용병' };

/** 결과 파일에서 사람을 가리키는 이름: 회원·자주 오는 용병은 명단 이름, 새 용병은 "용병3". */
function who(d: MatchDay, id: string, empty: string): { no: number | ''; name: string } {
  if (id === NONE) return { no: '', name: empty };
  if (id === OPP) return { no: '', name: '상대 팀' };
  if (id === OWN_GOAL) return { no: '', name: '상대 자책골' };
  if (id === NO_ASSIST) return { no: '', name: '없음' };
  const i = d.attendees.findIndex((a) => a.id === id);
  return i < 0 ? { no: '', name: empty } : { no: i + 1, name: d.attendees[i].name };
}

/** 고유번호·수정 차수·저장 시각을 뺀 내용 부분. 저장한 뒤 내용이 바뀌었는지 비교하는 데 쓴다. */
export function resultBody(d: MatchDay): (string | number)[][] {
  const rows: (string | number)[][] = [];
  const t = totals(d);
  rows.push(['정보', '날짜', d.date]);
  rows.push(['정보', '시간', d.time]);
  rows.push(['정보', '경기장', d.venue]);
  rows.push(['정보', '상대팀', d.opponent]);
  rows.push(['정보', '경기수', d.matchCount]);
  rows.push(['정보', '경기인원', d.teamSize]);
  rows.push(['정보', '출석인원', d.attendees.length]);
  rows.push(['합계', t.gt, t.opp]);
  for (let i = 0; i < d.matchCount; i++) {
    const m = d.matches[i];
    rows.push(['경기', i + 1, m.gt, m.opp, m.confirmed ? '확정' : '미확정', m.formation]);
  }
  for (let i = 0; i < d.matchCount; i++) {
    d.matches[i].goals.forEach((g, k) => {
      const s = who(d, g.scorer, '미지정');
      const a = g.scorer === OWN_GOAL ? { no: '' as const, name: '' } : who(d, g.assist, '미지정');
      rows.push(['득점', i + 1, k + 1, s.no, s.name, a.no, a.name]);
    });
  }
  d.attendees.forEach((a, i) => {
    const st = a.status.type === 'late' ? '늦참' : a.status.type === 'early' ? '조퇴' : '정상';
    const from = a.status.type === 'normal' ? '' : a.status.from;
    rows.push(['출석', i + 1, a.name, KIND_LABEL[a.kind], a.realName ?? '', st, from, fieldCount(d, a.id), gkCount(d, a.id)]);
  });
  for (let i = 0; i < d.matchCount; i++) {
    const m = d.matches[i];
    // 교체 열: 경기 중 교체로 들어온 선수는 "들어옴", 나간 선수는 "나감"(고른 순서는 비운다)
    const cameIn = (id: string) => (m.subs.some((s) => s.in === id) ? '들어옴' : '');
    const wentOut = (gk: boolean) => m.subs.filter((s) => s.gk === gk && subOut(m, s.out) === s && findAttendee(d, s.out));
    m.field.forEach((id, k) => {
      const w = who(d, id, '');
      rows.push(['라인업', i + 1, k + 1, w.no, w.name, '필드', cameIn(id)]);
    });
    for (const s of wentOut(false)) {
      const w = who(d, s.out, '');
      rows.push(['라인업', i + 1, '', w.no, w.name, '필드', '나감']);
    }
    if (m.gk && findAttendee(d, m.gk)) {
      const w = who(d, m.gk, '');
      rows.push(['라인업', i + 1, '', w.no, w.name, 'GK', cameIn(m.gk)]);
    }
    for (const s of wentOut(true)) {
      const w = who(d, s.out, '');
      rows.push(['라인업', i + 1, '', w.no, w.name, 'GK', '나감']);
    }
  }
  for (let i = 0; i < d.matchCount; i++) {
    const [r, a1, a2] = d.matches[i].refs;
    rows.push(['심판', i + 1, who(d, r, '없음').name, who(d, a1, '없음').name, who(d, a2, '없음').name]);
  }
  return rows;
}

export function bodyHash(d: MatchDay): string {
  const s = JSON.stringify(resultBody(d));
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 33) ^ c) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

/** 지금 저장하면 붙을 수정 차수. 처음이면 1, 저장한 뒤 내용이 바뀌었으면 +1, 그대로면 유지. */
export function nextRev(d: MatchDay): number {
  if (d.savedRev === 0) return d.rev;
  return bodyHash(d) === d.savedHash ? d.savedRev : d.savedRev + 1;
}

export function resultCsv(d: MatchDay, rev: number, appVersion: string, savedAt = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${savedAt.getFullYear()}-${p(savedAt.getMonth() + 1)}-${p(savedAt.getDate())} ${p(savedAt.getHours())}:${p(savedAt.getMinutes())}`;
  const head: (string | number)[][] = [
    ['형식', APP_FORMAT, FORMAT_VERSION],
    ['정보', '고유번호', d.id],
    ['정보', '수정차수', rev],
    ['정보', '저장시각', stamp],
    ['정보', '앱버전', appVersion],
  ];
  return toCsv([...head, ...resultBody(d)]);
}

function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 20) || '상대팀';
}

export function yymmdd(iso: string): string {
  return iso.slice(2).replace(/-/g, '');
}

export function resultFileName(d: MatchDay): string {
  return `GTFC_${yymmdd(d.date)}_${safeName(d.opponent)}.csv`;
}

// ---------- 명단 파일 ----------

export function rosterCsv(r: Roster): string {
  const rows: string[][] = [['구분', '이름', '등번호', '포지션']];
  const role = (n: string) => (r.roles[n] ? ROLE_LABEL[r.roles[n]] : '');
  for (const n of r.members) rows.push(['회원', n, r.numbers[n] ?? '', role(n)]);
  for (const n of r.regulars) rows.push(['용병', n, r.numbers[n] ?? '', role(n)]);
  for (const n of r.opponents) rows.push(['상대팀', n, '', '']);
  for (const n of r.venues) rows.push(['경기장', n, '', '']);
  return toCsv(rows);
}

/** 파일 내용을 글자로 바꾼다. UTF-8이 아니면(엑셀에서 저장한 파일) 한글 완성형으로 읽는다. */
export function decodeBytes(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder('euc-kr').decode(buf);
    } catch {
      return new TextDecoder('utf-8').decode(buf);
    }
  }
}

export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const firstLine = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cur);
      cur = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += c;
  }
  if (cur !== '' || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** 등번호를 숫자만 남긴다(최대 3자리). 숫자가 없으면 빈 값. */
export function cleanNumber(v: string): string {
  const d = (v ?? '').replace(/\D/g, '').slice(0, 3);
  return d === '' ? '' : String(Number(d));
}

const KIND_KEYS: [RosterList, RegExp][] = [
  ['members', /^(회원|멤버|선수)$/],
  ['regulars', /^(용병|자주오는용병|고정용병)$/],
  ['opponents', /^(상대팀|상대|팀)$/],
  ['venues', /^(경기장|운동장|구장|장소)$/],
];

/** 포지션 글자를 읽는다: 공격/FW, 미드/MF, 수비/DF, GK/골키퍼. 모르는 글자는 빈 값. */
export function cleanRole(v: string): Role | '' {
  const t = (v ?? '').replace(/\s+/g, '').toUpperCase();
  if (/^(FW|ST|CF|WF|LW|RW|공격|공격수|포워드|윙)$/.test(t)) return 'FW';
  if (/^(MF|CM|DM|AM|LM|RM|미드|미드필더|중앙|미들)$/.test(t)) return 'MF';
  if (/^(DF|CB|LB|RB|SB|WB|수비|수비수|풀백|센터백)$/.test(t)) return 'DF';
  if (/^(GK|골키퍼|키퍼|골리)$/.test(t)) return 'GK';
  return '';
}

export function emptyRoster(): Roster {
  return { members: [], regulars: [], opponents: [], venues: [], numbers: {}, roles: {} };
}

export interface RosterParse {
  roster: Roster;
  skipped: number; // 구분을 알 수 없어 건너뛴 줄
}

export function parseRoster(text: string): RosterParse {
  const roster = emptyRoster();
  let skipped = 0;
  for (const r of parseCsv(text)) {
    const kind = (r[0] ?? '').replace(/\s+/g, '');
    const name = (r[1] ?? '').trim();
    if (kind === '구분') continue;
    const key = KIND_KEYS.find(([, re]) => re.test(kind))?.[0];
    if (!key || !name) {
      skipped++;
      continue;
    }
    if (!roster[key].includes(name)) roster[key].push(name);
    // 셋째 열(등번호)은 있어도 없어도 된다
    const no = cleanNumber(r[2] ?? '');
    if (no && (key === 'members' || key === 'regulars')) roster.numbers[name] = no;
    // 넷째 열(포지션)도 있어도 없어도 된다
    const role = cleanRole(r[3] ?? '');
    if (role && (key === 'members' || key === 'regulars')) roster.roles[name] = role;
  }
  return { roster, skipped };
}

export function rosterSize(r: Roster): number {
  return r.members.length + r.regulars.length + r.opponents.length + r.venues.length;
}

/** mode 'replace': 기존 명단을 바꾼다 / 'merge': 없는 이름만 추가한다. */
export function mergeRoster(base: Roster, incoming: Roster, mode: 'replace' | 'merge'): Roster {
  if (mode === 'replace') return structuredClone(incoming);
  const out = structuredClone(base);
  for (const k of ['members', 'regulars', 'opponents', 'venues'] as const) {
    for (const n of incoming[k]) if (!out[k].includes(n)) out[k].push(n);
  }
  // 등번호는 비어 있는 선수만 채운다
  for (const [n, no] of Object.entries(incoming.numbers)) if (!out.numbers[n]) out.numbers[n] = no;
  for (const [n, role] of Object.entries(incoming.roles)) if (!out.roles[n]) out.roles[n] = role;
  return out;
}

/**
 * 앱에 들어 있는 기본 명단이 바뀌었을 때, 태블릿 명단에 **바뀐 부분만** 반영한다.
 * - base: 지난번에 반영한 기본 명단 / next: 이번 버전의 기본 명단
 * - 기본 명단에 새로 생긴 이름은 넣고, 기본 명단에서 빠진 이름은 뺀다.
 * - 태블릿에서 직접 추가한 이름, 직접 지운 이름, 직접 고친 등번호는 건드리지 않는다
 *   (그 등번호가 기본 명단에서도 바뀐 경우만 기본 명단 값을 따른다).
 */
export function syncRoster(local: Roster, base: Roster, next: Roster): Roster {
  const out = structuredClone(local);
  for (const k of ['members', 'regulars', 'opponents', 'venues'] as const) {
    const removed = base[k].filter((n) => !next[k].includes(n));
    out[k] = out[k].filter((n) => !removed.includes(n));
    for (const n of next[k]) if (!base[k].includes(n) && !out[k].includes(n)) out[k].push(n);
  }
  for (const n of new Set([...Object.keys(base.numbers), ...Object.keys(next.numbers)])) {
    const was = base.numbers[n] ?? '';
    const now = next.numbers[n] ?? '';
    if (was === now) continue;
    if (now) out.numbers[n] = now;
    else delete out.numbers[n];
  }
  for (const n of new Set([...Object.keys(base.roles), ...Object.keys(next.roles)])) {
    if (base.roles[n] === next.roles[n]) continue;
    if (next.roles[n]) out.roles[n] = next.roles[n];
    else delete out.roles[n];
  }
  // 선수 목록에 없는 이름의 등번호·포지션은 남기지 않는다
  const player = (n: string) => out.members.includes(n) || out.regulars.includes(n);
  for (const n of Object.keys(out.numbers)) if (!player(n)) delete out.numbers[n];
  for (const n of Object.keys(out.roles)) if (!player(n)) delete out.roles[n];
  return out;
}

/** 줄바꿈(또는 쉼표)으로 구분해 붙여넣은 이름들을 정리한다. */
export function splitNames(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\r\n,]+/)) {
    const n = raw.trim();
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/**
 * 회원·용병을 붙여넣을 때: 스프레드시트에서 "이름, 등번호" 두 칸을 복사하면(탭으로 구분) 등번호도 함께 읽는다.
 * 탭이 없는 줄은 이름만 읽는다.
 */
export function splitPlayers(text: string): { name: string; no: string }[] {
  const out: { name: string; no: string }[] = [];
  const isNo = (c: string) => /^\d{1,3}$/.test(c);
  for (const line of text.split(/[\r\n]+/)) {
    if (line.includes('\t')) {
      const cells = line.split('\t').map((c) => c.trim()).filter(Boolean);
      const name = cells.find((c) => !isNo(c));
      const no = cells.find(isNo);
      if (name && !out.some((o) => o.name === name)) out.push({ name, no: no ? cleanNumber(no) : '' });
    } else {
      for (const n of splitNames(line)) if (!out.some((o) => o.name === n)) out.push({ name: n, no: '' });
    }
  }
  return out;
}
