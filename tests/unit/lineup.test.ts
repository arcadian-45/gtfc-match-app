import { describe, expect, it } from 'vitest';
import { setGkAll, setStatus, setTeamSize, substitute, toggleCell } from '../../src/model/day';
import { cellState, distribute, fieldCount, fixedKeepers, gkCount, isAvailable, matchWarning, restingIds } from '../../src/model/lineup';
import type { MatchDay } from '../../src/model/types';
import { availCount, fullTimerConsecutiveRests, fullTimers, mixedDay, spread } from './helpers';

function checkBasics(d: MatchDay): void {
  for (let i = 0; i < d.matchCount; i++) {
    const m = d.matches[i];
    const avail = availCount(d, i);
    // 규칙 1: 인원이 되면 필드 10 + GK 1, 모자라면 GK 1명을 먼저 세우고 나머지가 필드
    expect(m.field.length).toBe(Math.min(10, Math.max(0, avail - 1)));
    expect(!!m.gk).toBe(avail >= 1);
    expect(new Set(m.field).size).toBe(m.field.length);
    expect(m.field.includes(m.gk)).toBe(false);
    // 규칙 2: 늦참·조퇴 구간 제외
    for (const id of [...m.field, m.gk].filter(Boolean)) {
      expect(isAvailable(d.attendees.find((a) => a.id === id)!, i + 1)).toBe(true);
    }
    // 말 위치는 출전 선수와 정확히 일치
    expect(Object.keys(m.pos).sort()).toEqual([...m.field, m.gk].filter(Boolean).sort());
  }
}

const report: string[] = [];

describe('자동 분배', () => {
  for (const n of [11, 14, 16, 22, 30]) {
    for (const mc of [5, 6]) {
      it(`출석 ${n}명 · ${mc}경기 · 늦참 1 + 조퇴 3`, () => {
        const d = distribute(mixedDay(n, mc));
        checkBasics(d);
        const ids = fullTimers(d);
        const s = spread(d, ids);
        // 규칙 3: 끝까지 뛰는 선수끼리 필드 출전 수 차이 1 이내
        expect(s.max - s.min).toBeLessThanOrEqual(1);
        const cons = fullTimerConsecutiveRests(d, ids);
        // 규칙 4: 쉬는 사람이 뛰는 사람보다 적으면 연속 대기는 생기지 않아야 한다
        if (n <= 16) expect(cons).toBe(0);
        const fields = Array.from({ length: mc }, (_, i) => d.matches[i].field.length).join('/');
        report.push(`${n}명 ${mc}경기 | 필드 ${fields} | 출전수 ${s.min}~${s.max} | 연속대기 ${cons}`);
      });
    }
  }

  it('규칙 5: 조건이 같으면 출석 순번이 빠른 사람이 먼저 뛴다', () => {
    const d = mixedDay(16);
    for (const a of d.attendees) a.status = { type: 'normal' };
    const r = distribute(d);
    expect(r.matches[0].field).toEqual(d.attendees.slice(0, 10).map((a) => a.id));
    // 원 안의 번호(선택 순서)는 자동 분배에서는 출석 순번순
    expect(r.matches[0].gk).toBe(d.attendees[10].id);
  });

  it('규칙 6·8: 한 명이 전 경기 GK면 필드 분배에서 빠지고, GK 출전은 필드 수에 넣지 않는다', () => {
    const d = mixedDay(22);
    const keeper = d.attendees[12].id;
    setGkAll(d, keeper);
    const r = distribute(d);
    expect(fixedKeepers(r).has(keeper)).toBe(true);
    for (let i = 0; i < r.matchCount; i++) {
      expect(r.matches[i].gk).toBe(keeper);
      expect(r.matches[i].field.includes(keeper)).toBe(false);
    }
    const s = spread(r, fullTimers(r, [keeper]));
    expect(s.max - s.min).toBeLessThanOrEqual(1);
  });

  it('규칙 7: GK를 정하지 않은 경기는 쉬는 선수 중 GK 횟수가 적은 사람을 제안한다', () => {
    const r = distribute(mixedDay(16));
    const times = new Map<string, number>();
    for (let i = 0; i < r.matchCount; i++) times.set(r.matches[i].gk, (times.get(r.matches[i].gk) ?? 0) + 1);
    // 쉬는 사람이 여럿이므로 같은 사람이 GK를 두 번 맡지 않는다
    expect(Math.max(...times.values())).toBe(1);
  });

  it('직접 고른 칸은 재분배해도 유지되고, 확정된 경기는 바뀌지 않는다', () => {
    let d = distribute(mixedDay(16));
    const before0 = JSON.stringify(d.matches[0]);
    d.matches[0].confirmed = true;
    // 2경기에서 쉬는 사람을 직접 넣고, 뛰는 사람 하나를 직접 뺀다
    const m1 = d.matches[1];
    const out = m1.field[0];
    const inn = d.attendees.find((a) => isAvailable(a, 2) && !m1.field.includes(a.id) && m1.gk !== a.id)!.id;
    expect(toggleCell(d, 1, out)).toBe('removed');
    expect(toggleCell(d, 1, inn)).toBe('added');
    d = distribute(d);
    expect(d.matches[1].field.includes(inn)).toBe(true);
    expect(d.matches[1].field.includes(out)).toBe(false);
    expect(d.matches[1].field[0]).toBe(inn); // 직접 고른 사람이 앞 번호
    expect(JSON.stringify({ ...d.matches[0], confirmed: false })).toBe(before0);
  });

  it('출석·상태가 바뀌면 자동으로 다시 나누지 않고 "다시 분배" 표시만 한다', () => {
    const d = distribute(mixedDay(16));
    const snapshot = JSON.stringify(d.matches.map((m) => m.field));
    const id = d.attendees[9].id;
    const playedIn3 = d.matches[2].field.includes(id) || d.matches[2].gk === id;
    setStatus(d, id, { type: 'early', from: 3 });
    expect(d.stale).toBe(true);
    // 나올 수 없게 된 경기에서만 빠지고 나머지 칸은 그대로
    for (let i = 2; i < d.matchCount; i++) expect(d.matches[i].field.includes(id)).toBe(false);
    const after = d.matches.map((m) => m.field);
    expect(after[0]).toEqual(JSON.parse(snapshot)[0]);
    expect(after[1]).toEqual(JSON.parse(snapshot)[1]);
    if (playedIn3) expect(d.matches[2].field.length + (d.matches[2].gk ? 1 : 0)).toBe(10);
  });

  it('인원 부족: 9명이면 GK 1 + 필드 8로 채우고 경고 대상이 된다', () => {
    const d = mixedDay(11);
    d.attendees = d.attendees.slice(0, 9);
    for (const a of d.attendees) a.status = { type: 'normal' };
    const r = distribute(d);
    for (let i = 0; i < r.matchCount; i++) {
      expect(r.matches[i].field.length).toBe(8);
      expect(r.matches[i].gk).not.toBe('');
    }
    // GK는 돌아가며 맡는다
    expect(new Set(r.matches.slice(0, r.matchCount).map((m) => m.gk)).size).toBe(r.matchCount);
  });

  it('경기 인원을 줄이면(10대10, 8대8) 그 인원으로 나누고 출전 수 차이는 1 이내다', () => {
    for (const size of [10, 9, 8]) {
      const d = mixedDay(16);
      for (const a of d.attendees) a.status = { type: 'normal' };
      setTeamSize(d, size);
      const r = distribute(d);
      for (let i = 0; i < r.matchCount; i++) {
        expect(r.matches[i].field.length).toBe(size - 1);
        expect(r.matches[i].gk).not.toBe('');
        expect(matchWarning(r, i).any).toBe(false);
      }
      const s = spread(r, fullTimers(r));
      expect(s.max - s.min).toBeLessThanOrEqual(1);
      // 그 인원을 넘겨서는 고를 수 없다
      expect(toggleCell(r, 0, restingIds(r, 0)[0])).toBe('full');
    }
  });

  it('경기 인원은 기본 11명이고, 바꾸면 짜 둔 라인업은 그대로 두고 "다시 분배"만 표시한다', () => {
    const d = distribute(mixedDay(16));
    expect(d.teamSize).toBe(11);
    const before = JSON.stringify(d.matches);
    setTeamSize(d, 10);
    expect(d.stale).toBe(true);
    expect(JSON.stringify(d.matches)).toBe(before);
    expect(matchWarning(d, 0).any).toBe(true); // 10명이 들어가 있어 9명 기준에 맞지 않는다
    setTeamSize(d, 7); // 목록에 없는 인원은 받지 않는다
    expect(d.teamSize).toBe(10);
  });

  it('경기 중 교체: 나간 선수와 들어온 선수 모두 그 경기에 뛴 것으로 센다', () => {
    const d = distribute(mixedDay(16));
    const m = d.matches[0];
    const out = m.field[3];
    const sub = restingIds(d, 0)[0];
    const total = (id: string) => fieldCount(d, id);
    const outBefore = total(out);
    const subBefore = total(sub);
    substitute(d, 0, sub, out, true);
    expect(m.field.length).toBe(10);
    expect(m.field[3]).toBe(sub); // 자리와 고른 순서를 물려받는다
    expect(total(out)).toBe(outBefore);
    expect(total(sub)).toBe(subBefore + 1);
    expect(cellState(d.attendees.find((a) => a.id === out)!, m, 1)).toBe('sub');
    expect(restingIds(d, 0)).toContain(out); // 대기 줄에 있어 다시 들어갈 수 있다

    // 기록 없이 바꾸면(경기 전 라인업 변경) 나간 선수는 뛰지 않은 것이 된다
    const out2 = m.field[5];
    const sub2 = restingIds(d, 0).find((id) => id !== out)!;
    const out2Before = total(out2);
    substitute(d, 0, sub2, out2);
    expect(total(out2)).toBe(out2Before - 1);

    // GK 교체도 둘 다 GK 출전으로 센다
    const gk = m.gk;
    const sub3 = restingIds(d, 0).find((id) => id !== out && id !== out2)!;
    const gkBefore = gkCount(d, gk);
    substitute(d, 0, sub3, gk, true);
    expect(m.gk).toBe(sub3);
    expect(gkCount(d, gk)).toBe(gkBefore);
    expect(gkCount(d, sub3)).toBeGreaterThanOrEqual(1);

    // 다시 분배해도 교체한 경기의 두 선수는 그대로다
    const again = distribute(d);
    expect(again.matches[0].field).toContain(sub);
    expect(again.matches[0].field).not.toContain(out);
    expect(fieldCount(again, out, 0)).toBe(1);
    // 나간 선수가 다시 들어오면 한 경기로만 센다
    const back = again.matches[0];
    substitute(again, 0, out, back.field[0], true);
    expect(fieldCount(again, out, 0)).toBe(1);
    expect(back.field.filter((id) => id === out).length).toBe(1);
  });

  it('보고용 요약', () => {
    console.log('\n[자동 분배 결과]\n' + report.join('\n'));
    expect(report.length).toBe(10);
  });
});
