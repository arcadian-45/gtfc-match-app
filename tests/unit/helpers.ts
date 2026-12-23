import { newDay } from '../../src/model/day';
import { demoAttendees, DEMO_ROSTER } from '../../src/model/demo';
import { fieldCount, isAvailable } from '../../src/model/lineup';
import type { MatchDay } from '../../src/model/types';

/** 출석 n명(회원·용병 혼합)에 늦참 1명, 조퇴 3명을 섞은 경기일. */
export function mixedDay(n: number, matchCount = 5): MatchDay {
  const d = newDay(DEMO_ROSTER, '2026-12-19');
  d.matchCount = matchCount;
  d.attendees = demoAttendees(n);
  d.attendees[n - 1].status = { type: 'late', from: 2 };
  d.attendees[1].status = { type: 'early', from: 3 };
  d.attendees[4].status = { type: 'early', from: 4 };
  d.attendees[7].status = { type: 'early', from: matchCount };
  return d;
}

export function fullTimers(d: MatchDay, exclude: string[] = []): string[] {
  return d.attendees.filter((a) => a.status.type === 'normal' && !exclude.includes(a.id)).map((a) => a.id);
}

export function spread(d: MatchDay, ids: string[]): { min: number; max: number } {
  const c = ids.map((id) => fieldCount(d, id));
  return { min: Math.min(...c), max: Math.max(...c) };
}

export function availCount(d: MatchDay, mi: number): number {
  return d.attendees.filter((a) => isAvailable(a, mi + 1)).length;
}

/** 끝까지 뛰는 선수의 2경기 연속 대기 횟수. */
export function fullTimerConsecutiveRests(d: MatchDay, ids: string[]): number {
  let n = 0;
  for (const id of ids) {
    let prev = false;
    for (let i = 0; i < d.matchCount; i++) {
      const m = d.matches[i];
      const rest = m.gk !== id && !m.field.includes(id);
      if (rest && prev) n++;
      prev = rest;
    }
  }
  return n;
}
