import { describe, expect, it } from 'vitest';
import {
  addAttendee,
  addToFieldAt,
  clearSub,
  moveAttendee,
  newDay,
  recordSub,
  removeAttendee,
  sendToBench,
  setConfirmed,
  setGk,
  setGoal,
  setMatchCount,
  setScore,
  substitute,
  swapOnPitch,
  toggleCell,
  wouldDropGoals,
} from '../../src/model/day';
import { DEMO_ROSTER } from '../../src/model/demo';
import { distribute, fieldCount, restingIds } from '../../src/model/lineup';
import { goalStats, totals } from '../../src/model/names';
import { GUEST_NAMES, MAX_ATTENDEES, NONE, NO_ASSIST, OWN_GOAL, type MatchDay } from '../../src/model/types';
import { mixedDay } from './helpers';

function fresh(): MatchDay {
  return newDay(DEMO_ROSTER, '2026-12-19');
}

/** 어떤 동작 뒤에도 지켜져야 하는 조건. */
function invariant(d: MatchDay): void {
  const ids = new Set(d.attendees.map((a) => a.id));
  for (const m of d.matches) {
    expect(m.goals.length).toBe(m.gt);
    expect(m.field.length).toBeLessThanOrEqual(10);
    for (const id of m.field) expect(ids.has(id)).toBe(true);
    if (m.gk) expect(ids.has(m.gk)).toBe(true);
    for (const r of m.refs) if (r && !r.startsWith('@')) expect(ids.has(r)).toBe(true);
    for (const g of m.goals) {
      if (g.scorer && !g.scorer.startsWith('@')) expect(ids.has(g.scorer)).toBe(true);
      if (g.assist && !g.assist.startsWith('@')) expect(ids.has(g.assist)).toBe(true);
      if (g.scorer) expect(g.assist).not.toBe(g.scorer);
    }
    expect(Object.keys(m.pos).sort()).toEqual([...m.field, m.gk].filter(Boolean).sort());
    for (const id of Object.keys(m.pins)) expect(ids.has(id)).toBe(true);
  }
}

describe('출석', () => {
  it('회원과 용병을 섞어 30명까지 등록되고, 같은 사람은 두 번 등록되지 않는다', () => {
    const d = fresh();
    for (let i = 0; i < 18; i++) expect(addAttendee(d, 'member', DEMO_ROSTER.members[i])).not.toBeNull();
    for (let i = 0; i < 4; i++) expect(addAttendee(d, 'regular', DEMO_ROSTER.regulars[i])).not.toBeNull();
    for (let i = 0; i < 8; i++) expect(addAttendee(d, 'guest', GUEST_NAMES[i])).not.toBeNull();
    expect(d.attendees.length).toBe(MAX_ATTENDEES);
    expect(addAttendee(d, 'member', DEMO_ROSTER.members[30])).toBeNull(); // 31번째는 받지 않는다
    expect(new Set(d.attendees.map((a) => a.id)).size).toBe(30);

    const e = fresh();
    expect(addAttendee(e, 'member', '선수1')).not.toBeNull();
    expect(addAttendee(e, 'member', '선수1')).toBeNull();
    expect(addAttendee(e, 'guest', '용병1')).not.toBeNull();
    expect(addAttendee(e, 'guest', '용병1')).toBeNull();
    expect(e.attendees.length).toBe(2);
  });

  it('확정된 경기가 있을 때 출석하면 다음 경기부터 늦참이 된다', () => {
    const d = fresh();
    addAttendee(d, 'member', '선수1');
    setConfirmed(d, 0, true);
    setConfirmed(d, 1, true);
    const a = addAttendee(d, 'member', '선수2')!;
    expect(a.status).toEqual({ type: 'late', from: 3 });
  });
});

describe('라인업 선택(터치 순서 번호)', () => {
  it('누른 순서대로 1씩 올라가고, 10명을 넘으면 더 고를 수 없고, 취소하면 뒤 번호가 당겨진다', () => {
    const d = mixedDay(16);
    for (const a of d.attendees) a.status = { type: 'normal' };
    const order = [5, 0, 9, 3, 12, 7, 1, 14, 2, 10].map((i) => d.attendees[i].id);
    order.forEach((id, k) => {
      expect(toggleCell(d, 0, id)).toBe('added');
      expect(d.matches[0].field.indexOf(id)).toBe(k);
    });
    expect(toggleCell(d, 0, d.attendees[15].id)).toBe('full');
    expect(d.matches[0].field.length).toBe(10);
    expect(toggleCell(d, 0, order[2])).toBe('removed');
    expect(d.matches[0].field).toEqual(order.filter((_, i) => i !== 2));
    expect(toggleCell(d, 0, d.attendees[15].id)).toBe('added');
    expect(d.matches[0].field[9]).toBe(d.attendees[15].id);
    invariant(d);
  });

  it('확정된 경기와 늦참·조퇴 칸, GK 칸은 바뀌지 않는다', () => {
    const d = distribute(mixedDay(16));
    const before = JSON.stringify(d.matches);
    d.matches[0].confirmed = true;
    expect(toggleCell(d, 0, d.attendees[0].id)).toBe('locked');
    expect(toggleCell(d, 0, d.attendees[15].id)).toBe('away'); // 늦참(2경기부터)
    expect(toggleCell(d, 1, d.matches[1].gk)).toBe('gk');
    d.matches[0].confirmed = false;
    expect(JSON.stringify(d.matches)).toBe(before);
  });
});

describe('득점·도움 수', () => {
  it('선수별로 경기일 전체와 경기별 득점·도움을 센다(자책골·미지정·없음은 세지 않는다)', () => {
    const d = distribute(mixedDay(16));
    const [p, q] = d.matches[0].field;
    setScore(d, 0, 'gt', 3);
    setGoal(d, 0, 0, { scorer: p, assist: q });
    setGoal(d, 0, 1, { scorer: p, assist: NO_ASSIST });
    setGoal(d, 0, 2, { scorer: OWN_GOAL });
    setScore(d, 2, 'gt', 2);
    setGoal(d, 2, 0, { scorer: q, assist: p });
    expect(goalStats(d, p)).toEqual({ g: 2, a: 1 });
    expect(goalStats(d, q)).toEqual({ g: 1, a: 1 });
    expect(goalStats(d, p, 0)).toEqual({ g: 2, a: 0 });
    expect(goalStats(d, p, 2)).toEqual({ g: 0, a: 1 });
    expect(goalStats(d, p, 1)).toEqual({ g: 0, a: 0 });
    expect(goalStats(d, d.matches[0].field[5])).toEqual({ g: 0, a: 0 });
    // 경기 수를 줄여 안 쓰는 경기의 기록은 세지 않는다
    setMatchCount(d, 2);
    expect(goalStats(d, q)).toEqual({ g: 0, a: 1 });
  });
});

describe('삭제·순번 이동', () => {
  it('출석자를 삭제해도 라인업과 기록이 어긋나지 않는다', () => {
    const d = distribute(mixedDay(16));
    const m = d.matches[0];
    const scorer = m.field[2];
    const assist = m.field[5];
    const keeper = m.gk;
    setScore(d, 0, 'gt', 2);
    setGoal(d, 0, 0, { scorer, assist });
    setGoal(d, 0, 1, { scorer: assist, assist: scorer });
    d.matches[0].refs = [d.attendees[14].id, NONE, NONE];
    const others = m.field.filter((id) => id !== scorer);

    removeAttendee(d, scorer);
    expect(d.attendees.length).toBe(15);
    expect(d.matches[0].field).toEqual(others); // 남은 사람의 순서는 그대로, 번호만 당겨짐
    expect(d.matches[0].goals[0]).toEqual({ scorer: NONE, assist });
    expect(d.matches[0].goals[1]).toEqual({ scorer: assist, assist: NONE });
    expect(d.matches[0].gt).toBe(2); // 득점 수는 그대로
    invariant(d);

    removeAttendee(d, keeper);
    expect(d.matches[0].gk).toBe('');
    removeAttendee(d, d.matches[0].refs[0]);
    expect(d.matches[0].refs[0]).toBe(NONE);
    invariant(d);
  });

  it('순번을 바꿔도 라인업과 기록은 같은 사람을 가리킨다', () => {
    const d = distribute(mixedDay(16));
    setScore(d, 1, 'gt', 1);
    setGoal(d, 1, 0, { scorer: d.matches[1].field[0], assist: NO_ASSIST });
    const before = JSON.stringify(d.matches);
    const moved = d.attendees[12].id;
    moveAttendee(d, moved, 0);
    expect(d.attendees[0].id).toBe(moved);
    expect(d.attendees.length).toBe(16);
    expect(JSON.stringify(d.matches)).toBe(before);
    invariant(d);
  });
});

describe('기록', () => {
  it('득점 수, 득점자 줄 수, 합계 스코어가 항상 일치한다', () => {
    const d = distribute(mixedDay(16, 6));
    const seq: [number, 'gt' | 'opp', number][] = [
      [0, 'gt', 3], [0, 'opp', 1], [1, 'gt', 8], [1, 'gt', 2], [2, 'opp', 10], [3, 'gt', 10], [3, 'gt', 0], [4, 'gt', 1], [5, 'gt', 4], [5, 'opp', 4], [0, 'gt', 5],
    ];
    for (const [mi, side, n] of seq) {
      setScore(d, mi, side, n);
      invariant(d);
      const t = totals(d);
      expect(t.gt).toBe(d.matches.slice(0, 6).reduce((s, m) => s + m.goals.length, 0));
      expect(t.opp).toBe(d.matches.slice(0, 6).reduce((s, m) => s + m.opp, 0));
    }
    expect(totals(d)).toEqual({ gt: 5 + 2 + 0 + 0 + 1 + 4, opp: 1 + 10 + 4 });
  });

  it('득점을 줄일 때 입력한 줄이 사라지는지 알 수 있고, 득점자 본인은 도움이 될 수 없다', () => {
    const d = distribute(mixedDay(16));
    const [a, b] = d.matches[0].field;
    setScore(d, 0, 'gt', 3);
    setGoal(d, 0, 2, { scorer: a });
    expect(wouldDropGoals(d.matches[0], 2)).toBe(true);
    expect(wouldDropGoals(d.matches[0], 3)).toBe(false);
    setGoal(d, 0, 0, { scorer: a, assist: a });
    expect(d.matches[0].goals[0].assist).toBe(NONE);
    setGoal(d, 0, 0, { assist: b });
    setGoal(d, 0, 0, { scorer: b }); // 득점자를 도움과 같은 사람으로 바꾸면 도움이 비워진다
    expect(d.matches[0].goals[0]).toEqual({ scorer: b, assist: NONE });
    setGoal(d, 0, 1, { scorer: a, assist: b });
    setGoal(d, 0, 1, { scorer: OWN_GOAL }); // 자책골이면 도움 없음
    expect(d.matches[0].goals[1]).toEqual({ scorer: OWN_GOAL, assist: NONE });
  });

  it('확정하면 라인업과 기록이 잠기고, 풀면 다시 고칠 수 있다', () => {
    const d = distribute(mixedDay(16));
    setScore(d, 0, 'gt', 1);
    setConfirmed(d, 0, true);
    const before = JSON.stringify(d.matches[0]);
    setScore(d, 0, 'gt', 4);
    setGoal(d, 0, 0, { scorer: d.matches[0].field[0] });
    setGk(d, 0, d.matches[0].field[0]);
    sendToBench(d, 0, d.matches[0].field[1]);
    expect(JSON.stringify(d.matches[0])).toBe(before);
    setConfirmed(d, 0, false);
    setScore(d, 0, 'gt', 4);
    expect(d.matches[0].goals.length).toBe(4);
  });
});

describe('그라운드', () => {
  it('말을 서로 바꾸거나 교체해도 인원과 번호가 유지된다', () => {
    const d = distribute(mixedDay(16));
    const m = d.matches[1];
    const [a, b] = m.field;
    const pa = { ...m.pos[a] };
    const pb = { ...m.pos[b] };
    swapOnPitch(d, 1, a, b);
    expect(d.matches[1].pos[a]).toEqual(pb);
    expect(d.matches[1].pos[b]).toEqual(pa);

    const bench = d.attendees.find((x) => !m.field.includes(x.id) && m.gk !== x.id && x.status.type === 'normal')!.id;
    const idx = d.matches[1].field.indexOf(a);
    substitute(d, 1, bench, a);
    expect(d.matches[1].field[idx]).toBe(bench); // 선택 번호를 물려받는다
    expect(d.matches[1].field.includes(a)).toBe(false);
    expect(d.matches[1].pos[bench]).toEqual(pb);
    expect(d.matches[1].field.length).toBe(10);
    expect(addToFieldAt(d, 1, a, { x: 50, y: 50 })).toBe('full');

    // GK와 필드 선수를 바꾸면 역할도 함께 바뀐다
    const gk = d.matches[1].gk;
    swapOnPitch(d, 1, b, gk);
    expect(d.matches[1].gk).toBe(b);
    expect(d.matches[1].field.includes(gk)).toBe(true);
    invariant(d);
  });

  it('교체 기록: 나중에 기록하거나 지울 수 있고, 확정하면 잠기며, 선수를 삭제해도 어긋나지 않는다', () => {
    const d = distribute(mixedDay(16));
    const m = d.matches[1];
    const out = m.field[2];
    const sub = restingIds(d, 1)[0];
    substitute(d, 1, sub, out); // 먼저 그냥 바꾸고
    expect(fieldCount(d, out, 1) - fieldCount(d, out, 0)).toBe(0);
    expect(recordSub(d, 1, out, sub)).toBe(true); // "경기 중 교체로 기록"
    expect(m.subs).toEqual([{ out, in: sub, gk: false }]);
    expect(fieldCount(d, out, 1) - fieldCount(d, out, 0)).toBe(1);
    expect(toggleCell(d, 1, out)).toBe('sub'); // 표에서 누르면 바로 바뀌지 않고 화면에서 묻는다
    expect(recordSub(d, 1, sub, out)).toBe(false); // 뛰고 있는 선수를 나간 선수로 적을 수 없다
    invariant(d);

    clearSub(d, 1, out);
    expect(m.subs).toEqual([]);
    expect(fieldCount(d, out, 1) - fieldCount(d, out, 0)).toBe(0);

    recordSub(d, 1, out, sub);
    setConfirmed(d, 1, true);
    clearSub(d, 1, out);
    expect(m.subs.length).toBe(1); // 확정된 경기는 그대로
    setConfirmed(d, 1, false);

    removeAttendee(d, sub); // 들어온 선수를 지워도 나간 선수의 출전은 남는다
    expect(m.subs).toEqual([{ out, in: NONE, gk: false }]);
    expect(fieldCount(d, out, 1) - fieldCount(d, out, 0)).toBe(1);
    removeAttendee(d, out);
    expect(m.subs).toEqual([]);
    invariant(d);
  });

  it('포메이션을 정하지 않은 경기에서 고른 선수의 말은 그라운드 맨 위에 붙어 겹치지 않게 모인다', () => {
    const d = fresh();
    expect(d.matches[0].formation).toBe('');
    for (let i = 1; i <= 11; i++) addAttendee(d, 'member', `선수${i}`);
    setGk(d, 0, d.attendees[10].id);
    for (const a of d.attendees.slice(0, 10)) toggleCell(d, 0, a.id);
    const m = d.matches[0];
    const pos = d.attendees.slice(0, 10).map((a) => m.pos[a.id]);
    // 처음 다섯은 맨 윗줄, 다음 다섯은 그 아랫줄(줄마다 가운데부터)
    expect(pos.map((p) => p.y)).toEqual([7, 7, 7, 7, 7, 26, 26, 26, 26, 26]);
    expect(pos.slice(0, 5).map((p) => p.x)).toEqual([50, 30, 70, 10, 90]);
    const all = [...pos, m.pos[m.gk]];
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) expect(Math.abs(all[i].x - all[j].x) >= 20 || Math.abs(all[i].y - all[j].y) >= 19).toBe(true);
    invariant(d);
  });

  it('경기 수를 줄이면 뒤 경기는 비워지고 합계에서 빠진다', () => {
    const d = distribute(mixedDay(16, 6));
    setScore(d, 5, 'gt', 3);
    setScore(d, 0, 'gt', 1);
    setMatchCount(d, 4);
    expect(totals(d)).toEqual({ gt: 1, opp: 0 });
    expect(d.matches[5].goals.length).toBe(0);
    invariant(d);
  });
});
