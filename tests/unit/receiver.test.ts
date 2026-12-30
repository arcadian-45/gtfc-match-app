// 구글 시트 쪽 받는 스크립트(tools/sheet-receiver.gs)를 가짜 구글 시트에서 돌려 본다.
// 실제 앱이 만드는 결과 파일을 그대로 넣어, 앱과 받는 쪽의 형식이 어긋나지 않는지 확인한다.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { resultCsv } from '../../src/model/csv';
import { demoDay } from '../../src/model/demo';
import type { MatchDay } from '../../src/model/types';

const SOURCE = readFileSync(new URL('../../tools/sheet-receiver.gs', import.meta.url), 'utf8');

/** 구글 시트 한 탭 흉내. 범위를 벗어나거나 고정하지 않은 줄을 모두 지우면 실제처럼 오류를 낸다. */
class FakeSheet {
  cells: (string | number | Date)[][] = [];
  formats: string[][] = [];
  maxRows = 5; // 일부러 작게 잡아 줄 늘리기를 검증한다
  maxCols = 3;
  frozen = 0;
  getLastRow() {
    for (let r = this.cells.length; r > 0; r--) if (this.cells[r - 1]?.some((v) => v !== '' && v !== undefined)) return r;
    return 0;
  }
  getMaxRows() {
    return this.maxRows;
  }
  getMaxColumns() {
    return this.maxCols;
  }
  insertRowsAfter(_at: number, n: number) {
    this.maxRows += n;
  }
  insertColumnsAfter(_at: number, n: number) {
    this.maxCols += n;
  }
  setFrozenRows(n: number) {
    this.frozen = n;
  }
  insertRowsBefore(row: number, n: number) {
    if (row < 1 || row > this.maxRows) throw new Error('범위를 벗어난 줄 넣기');
    this.cells.splice(row - 1, 0, ...Array.from({ length: n }, () => []));
    this.formats.splice(row - 1, 0, ...Array.from({ length: n }, () => []));
    this.maxRows += n;
  }
  /** 사람이 미리 적어 둔 내용을 넣는다(검증 준비용) */
  seed(rows: (string | number | Date)[][]) {
    this.cells = rows.map((r) => [...r]);
    this.maxRows = Math.max(this.maxRows, rows.length);
    this.maxCols = Math.max(this.maxCols, ...rows.map((r) => r.length));
    this.frozen = 1;
    return this;
  }
  deleteRows(start: number, n: number) {
    if (start < 1 || start + n - 1 > this.maxRows) throw new Error('범위를 벗어난 줄 삭제');
    if (this.maxRows - n <= this.frozen) throw new Error('고정하지 않은 줄을 모두 지울 수 없습니다');
    this.cells.splice(start - 1, n);
    this.formats.splice(start - 1, n);
    this.maxRows -= n;
  }
  getRange(row: number, col: number, nr: number, nc: number) {
    if (row < 1 || col < 1 || row + nr - 1 > this.maxRows || col + nc - 1 > this.maxCols) throw new Error(`범위를 벗어남: ${row},${col} ${nr}x${nc} (시트 ${this.maxRows}x${this.maxCols})`);
    const range = {
      getValues: () => Array.from({ length: nr }, (_, r) => Array.from({ length: nc }, (_, c) => this.cells[row - 1 + r]?.[col - 1 + c] ?? '')),
      setValues: (vals: (string | number)[][]) => {
        if (vals.length !== nr || vals.some((v) => v.length !== nc)) throw new Error('값의 크기가 범위와 다름');
        vals.forEach((v, r) => {
          const line = (this.cells[row - 1 + r] ??= []);
          v.forEach((x, c) => {
            if (typeof x !== 'string' && typeof x !== 'number') throw new Error('글자나 숫자가 아닌 값');
            line[col - 1 + c] = x;
          });
        });
        return range;
      },
      setNumberFormat: (f: string) => {
        for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) (this.formats[row - 1 + r] ??= [])[col - 1 + c] = f;
        return range;
      },
    };
    return range;
  }
  /** 값이 있는 줄만(머리글 제외) */
  body(): string[][] {
    return this.cells.slice(1, this.getLastRow()).map((r) => Array.from(r, (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? ''))));
  }
}

class FakeBook {
  tabs = new Map<string, FakeSheet>();
  getSheetByName(n: string) {
    return this.tabs.get(n) ?? null;
  }
  insertSheet(n: string) {
    const s = new FakeSheet();
    this.tabs.set(n, s);
    return s;
  }
  getId() {
    return 'book-1';
  }
  getSpreadsheetTimeZone() {
    return 'Asia/Seoul';
  }
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cur += '"'), i++;
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') (row.push(cur), (cur = ''));
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += ch;
  }
  if (cur !== '' || row.length) (row.push(cur), rows.push(row));
  return rows;
}

interface Env {
  book: FakeBook;
  created: number;
  post: (body: unknown) => Record<string, unknown>;
  get: () => Record<string, unknown>;
}

function load(code: string, sheetUrl = 'https://docs.example/sheet'): Env {
  const book = new FakeBook();
  const env = { book, created: 0 } as Env;
  const props = new Map<string, string>();
  const src = SOURCE.replace("const CODE = '';", `const CODE = '${code}';`).replace("const SHEET_URL = '';", `const SHEET_URL = '${sheetUrl}';`);
  const api = new Function(
    'SpreadsheetApp',
    'LockService',
    'ContentService',
    'Utilities',
    'PropertiesService',
    `${src}\nreturn { doPost, doGet };`,
  )(
    {
      openByUrl: () => book,
      openById: () => book,
      create: () => {
        env.created++;
        return book;
      },
    },
    { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
    { MimeType: { JSON: 'json' }, createTextOutput: (t: string) => ({ text: t, setMimeType() { return this; } }) },
    { parseCsv, formatDate: (d: Date, _zone: string, f: string) => (f === 'yyyy-MM-dd' ? d.toISOString().slice(0, 10) : '2026-12-29 09:00') },
    { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => void props.set(k, v) }) },
  ) as { doPost: (e: unknown) => { text: string }; doGet: () => { text: string } };
  env.post = (body) => JSON.parse(api.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text);
  env.get = () => JSON.parse(api.doGet().text);
  return env;
}

const day = (id: string, n = 20): MatchDay => ({ ...demoDay(n), id });
const msg = (d: MatchDay, rev: number, code = '2468') => ({ v: 1, code, id: d.id, rev, csv: resultCsv(d, rev, '9.9.9'), app: '9.9.9' });

describe('구글 시트 받는 스크립트', () => {
  let env: Env;
  beforeEach(() => {
    env = load('2468');
  });
  const list = () => env.book.tabs.get('앱_받은결과')!;
  const rows = () => env.book.tabs.get('앱_원본')!;

  it('암호가 틀리면 받지 않고 아무것도 만들지 않는다', () => {
    expect(env.post(msg(day('AAAA-2222'), 1, '0000'))).toEqual({ ok: false, error: 'code' });
    expect(env.book.tabs.size).toBe(0);
  });

  it('암호를 정하지 않은 스크립트는 "설정 전"이라고 답한다', () => {
    const blank = load('');
    expect(blank.post(msg(day('AAAA-2222'), 1, ''))).toEqual({ ok: false, error: 'setup' });
    expect(blank.get().ready).toBe(false);
    expect(env.get()).toMatchObject({ ok: true, ready: true });
  });

  it('연결 확인은 암호만 보고 시트를 건드리지 않는다', () => {
    expect(env.post({ v: 1, code: '2468', ping: true })).toEqual({ ok: true, ping: true });
    expect(env.book.tabs.size).toBe(0);
  });

  it('처음 받으면 두 탭을 만들고, 결과 파일의 모든 줄을 글자 그대로 적는다', () => {
    const d = day('AAAA-2222');
    const csv = resultCsv(d, 1, '9.9.9');
    const lines = parseCsv(csv.replace(/^\uFEFF/, ''));
    const r = env.post(msg(d, 1));
    expect(r).toMatchObject({ ok: true, id: 'AAAA-2222', rev: 1, lines: lines.length, applied: 'no-tab' });
    expect(list().cells[0]).toContain('고유번호');
    expect(list().frozen).toBe(1);
    const row = list().body()[0];
    expect(row.slice(0, 4)).toEqual(['2026-12-29 09:00', 'AAAA-2222', '1', d.date]);
    expect(row[6]).toBe(d.opponent);
    expect(rows().body()).toHaveLength(lines.length);
    expect(rows().body().every((x) => x[0] === 'AAAA-2222' && x[1] === '1')).toBe(true);
    // 원본 줄이 순서와 값 그대로 들어간다
    rows().body().forEach((x, i) => expect(x.slice(2, 2 + lines[i].length)).toEqual(lines[i]));
    // 모두 "일반 텍스트" 서식
    expect(rows().formats.slice(1, 4).every((f) => f.every((v) => v === '@'))).toBe(true);
  });

  it('같은 경기일을 다시 보내면 예전 줄을 지우고 바꾼다(다른 경기일은 그대로)', () => {
    const a = day('AAAA-2222');
    const b = day('BBBB-3333', 14);
    const c = day('CCCC-4444', 16);
    env.post(msg(a, 1));
    env.post(msg(b, 1));
    env.post(msg(c, 1));
    const bRows = rows().body().filter((x) => x[0] === 'BBBB-3333').map((x) => x.join('|'));
    const a2 = { ...a, opponent: '상대팀B', matches: a.matches.map((m, i) => (i === 0 ? { ...m, opp: m.opp + 1 } : m)) };
    expect(env.post(msg(a2, 2))).toMatchObject({ ok: true, rev: 2 });
    expect(list().body().map((x) => x[1])).toEqual(['AAAA-2222', 'BBBB-3333', 'CCCC-4444']);
    expect(list().body()[0][2]).toBe('2');
    expect(list().body()[0][6]).toBe('상대팀B');
    const aRows = rows().body().filter((x) => x[0] === 'AAAA-2222');
    expect(aRows.every((x) => x[1] === '2')).toBe(true);
    expect(aRows).toHaveLength(parseCsv(resultCsv(a2, 2, '9.9.9').replace(/^\uFEFF/, '')).length);
    expect(rows().body().filter((x) => x[0] === 'BBBB-3333').map((x) => x.join('|'))).toEqual(bRows);
    // 같은 것을 한 번 더 보내도(응답을 못 받아 다시 보낸 경우) 늘어나지 않는다
    const before = rows().body().length;
    env.post(msg(a2, 2));
    expect(rows().body()).toHaveLength(before);
    expect(list().body()).toHaveLength(3);
  });

  it('더 예전 차수가 뒤늦게 오면 덮어쓰지 않는다', () => {
    const a = day('AAAA-2222');
    env.post(msg({ ...a, opponent: '상대팀B' }, 3));
    expect(env.post(msg(a, 2))).toMatchObject({ ok: true, stale: true });
    expect(list().body()[0][2]).toBe('3');
    expect(list().body()[0][6]).toBe('상대팀B');
  });

  it('형식이 다르거나 고유번호가 맞지 않으면 받지 않는다', () => {
    const d = day('AAAA-2222');
    expect(env.post('글자')).toEqual({ ok: false, error: 'format' });
    expect(env.post({ v: 1, code: '2468', id: d.id, rev: 1, csv: '이름,값\r\n가,나\r\n다,라\r\n' })).toEqual({ ok: false, error: 'format' });
    expect(env.post({ ...msg(d, 1), id: 'ZZZZ-9999' })).toEqual({ ok: false, error: 'format' });
    expect(env.post({ ...msg(d, 1), csv: 'x'.repeat(400001) })).toEqual({ ok: false, error: 'format' });
    expect(env.book.tabs.size).toBe(0);
  });

  it('수식처럼 생긴 값은 실행되지 않게 글자로 적는다', () => {
    const d = day('AAAA-2222');
    d.opponent = '=IMPORTXML("http://x","//a")';
    d.attendees[0].realName = '+가나';
    env.post(msg(d, 1));
    expect(list().body()[0][6]).toBe(`'=IMPORTXML("http://x","//a")`);
    const cells = rows().body().flat();
    expect(cells.some((v) => /^[=+@]/.test(v))).toBe(false);
    expect(cells).toContain("'+가나");
  });

  it('시트 주소를 넣지 않으면 새 시트를 한 번만 만든다', () => {
    const auto = load('2468', '');
    auto.post(msg(day('AAAA-2222'), 1));
    auto.post(msg(day('BBBB-3333'), 1));
    expect(auto.created).toBe(1);
    expect(auto.book.tabs.get('앱_받은결과')!.body()).toHaveLength(2);
  });

  describe("'경기'·'기록' 탭 반영", () => {
    const d = day('AAAA-2222');
    const DATE = d.date;
    const before = '2000-01-01';
    const after = '2999-01-01';
    const MATCH_HEAD = ['날짜', '시간', '장소', '상대', '득점', '실점', '세부스코어', '비고'];
    const STATS_HEAD = ['날짜', '이름', '출석', '골', '어시', '비고'];
    const seed = (match: (string | number | Date)[][], stats: (string | number | Date)[][]) => {
      env.book.insertSheet('경기').seed([MATCH_HEAD, ...match]);
      env.book.insertSheet('기록').seed([STATS_HEAD, ...stats]);
    };
    const matchTab = () => env.book.tabs.get('경기')!.body();
    const statsTab = () => env.book.tabs.get('기록')!.body();
    const text = (v: string) => v.replace(/^'/, ''); // 시트는 맨 앞 작은따옴표를 글자 표시로만 쓴다
    const gt = d.matches.slice(0, d.matchCount).reduce((n, m) => n + m.gt, 0);
    const opp = d.matches.slice(0, d.matchCount).reduce((n, m) => n + m.opp, 0);

    it('미리 적어 둔 일정 줄에 득점·실점·세부스코어를 채우고, 그 날짜의 기록을 출석자로 바꾼다', () => {
      seed(
        [
          [before, '06:00~08:00', '구장A', '상대팀C', 3, 5, '0:2, 3:3', '지난 경기'],
          [DATE, '06:00~09:00', '미리 적은 구장', '미리 적은 상대', '', '', '', '메모'],
          [after, '06:00~09:00', '구장A', '상대팀B', '', '', '', ''],
        ],
        [
          [before, '선수1', 1, 2, 0, ''],
          [before, '선수2', 1, 0, 1, ''],
          [DATE, '지울사람1', 1, 9, 9, '테스트'],
          [DATE, '지울사람2', 1, 9, 9, '테스트'],
          [after, '선수3', 1, 0, 0, ''],
        ],
      );
      expect(env.post(msg(d, 1))).toMatchObject({ ok: true, applied: 'ok' });

      const m = matchTab();
      expect(m.map((r) => r[0])).toEqual([before, DATE, after]);
      expect(m[0]).toEqual([before, '06:00~08:00', '구장A', '상대팀C', '3', '5', '0:2, 3:3', '지난 경기']);
      expect(m[2].slice(0, 4)).toEqual([after, '06:00~09:00', '구장A', '상대팀B']);
      // 일정으로 적어 둔 시간·장소·상대·비고는 그대로, 스코어만 채운다
      expect(m[1].slice(0, 4)).toEqual([DATE, '06:00~09:00', '미리 적은 구장', '미리 적은 상대']);
      expect([m[1][4], m[1][5], m[1][7]]).toEqual([String(gt), String(opp), '메모']);
      // 확정하지 않았고 스코어도 없는 경기는 세부스코어에서 빠진다
      const played = d.matches.slice(0, d.matchCount).filter((x) => x.confirmed || x.gt + x.opp > 0);
      expect(played.length).toBeLessThan(d.matchCount);
      expect(text(m[1][6])).toBe(played.map((x) => `${x.gt}:${x.opp}`).join(', '));

      const s = statsTab();
      expect(s.filter((r) => r[0] === before)).toHaveLength(2);
      expect(s[s.length - 1]).toEqual([after, '선수3', '1', '0', '0', '']);
      const mine = s.filter((r) => r[0] === DATE);
      expect(mine).toHaveLength(d.attendees.length);
      expect(mine.some((r) => r[1].startsWith('지울사람'))).toBe(false);
      expect(mine.every((r) => r[2] === '1' && r[5] === '')).toBe(true);
      expect(mine.map((r) => r[1])).toEqual([...mine.map((r) => r[1])].sort());
      // 날짜 순서가 유지된다
      expect(s.map((r) => r[0])).toEqual([...s.map((r) => r[0])].sort());
      // 골·어시 합계가 득점 기록과 맞는다(자책골·미지정은 사람에게 붙지 않는다)
      const ids = new Set(d.attendees.map((a) => a.id));
      const goals = d.matches.flatMap((x) => x.goals);
      expect(mine.reduce((n, r) => n + Number(r[3]), 0)).toBe(goals.filter((g) => ids.has(g.scorer)).length);
      expect(mine.reduce((n, r) => n + Number(r[4]), 0)).toBe(goals.filter((g) => ids.has(g.assist)).length);
      expect(mine.reduce((n, r) => n + Number(r[3]), 0)).toBeGreaterThan(0);
    });

    it('새 용병은 "실명(용병1)", 자주 오는 용병과 회원은 이름 그대로 적는다', () => {
      seed([], []);
      const x = structuredClone(d);
      const guest = x.attendees.find((a) => a.kind === 'guest')!;
      guest.realName = '실명가';
      env.post(msg(x, 1));
      const names = statsTab().map((r) => r[1]);
      expect(names).toContain(`실명가(${guest.name})`);
      for (const a of x.attendees.filter((v) => v.kind !== 'guest')) expect(names).toContain(a.name);
      const other = x.attendees.find((a) => a.kind === 'guest' && a.id !== guest.id);
      if (other) expect(names).toContain(other.name);
    });

    it('그 날짜 줄이 없으면 날짜 순서에 맞춰 새로 넣고, 시트의 날짜가 날짜 값이어도 찾는다', () => {
      seed([[new Date(`${before}T00:00:00Z`), '', '구장A', '상대팀C', 1, 0, '1:0', ''], [after, '', '', '상대팀B', '', '', '', '']], [[new Date(`${before}T00:00:00Z`), '선수1', 1, 0, 0, '']]);
      env.post(msg(d, 1));
      expect(matchTab().map((r) => r[0])).toEqual([before, DATE, after]);
      expect(matchTab()[1].slice(1, 6)).toEqual([d.time, d.venue, d.opponent, String(gt), String(opp)]);
      // 지난 날짜에 같은 내용을 다시 받으면 날짜 값으로 적힌 줄을 찾아 고친다(줄이 늘지 않는다)
      const old = { ...structuredClone(d), id: 'BBBB-3333', date: before };
      env.post(msg(old, 1));
      expect(matchTab().map((r) => r[0])).toEqual([before, DATE, after]);
      expect(matchTab()[0].slice(2, 6)).toEqual(['구장A', '상대팀C', String(gt), String(opp)]);
      expect(statsTab().filter((r) => r[0] === before)).toHaveLength(d.attendees.length);
      expect(statsTab().some((r) => r[0] === before && r[1] === '선수1' && r[3] === '0' && d.attendees.every((a) => a.name !== '선수1'))).toBe(false);
    });

    it('다시 보내면 그 날짜 내용만 새로 바뀌고 줄이 늘지 않는다', () => {
      seed([], []);
      env.post(msg(d, 1));
      const n = statsTab().length;
      const d2 = structuredClone(d);
      d2.attendees.pop();
      const gone = d.attendees[d.attendees.length - 1].name;
      expect(env.post(msg(d2, 2))).toMatchObject({ ok: true, applied: 'ok' });
      expect(matchTab()).toHaveLength(1);
      expect(statsTab()).toHaveLength(n - 1);
      expect(statsTab().some((r) => r[1] === gone)).toBe(false);
    });

    it('머리글이 다르면 그 탭들은 건드리지 않고 받기만 한다', () => {
      env.book.insertSheet('경기').seed([['일자', '상대'], ['x', 'y']]);
      env.book.insertSheet('기록').seed([STATS_HEAD]);
      expect(env.post(msg(d, 1))).toMatchObject({ ok: true, applied: 'no-column' });
      expect(env.book.tabs.get('경기')!.body()).toEqual([['x', 'y']]);
      expect(statsTab()).toHaveLength(0);
      expect(rows().body().length).toBeGreaterThan(10);
    });
  });
});
