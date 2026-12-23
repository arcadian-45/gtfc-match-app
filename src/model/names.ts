import { NONE, NO_ASSIST, OPP, OWN_GOAL, type Attendee, type MatchDay, type Roster } from './types';

/** 표와 목록에 쓰는 이름. 용병은 구분이 보이게 한다. */
export function label(a: Attendee): string {
  if (a.kind === 'regular') return `${a.name}(용병)`;
  if (a.kind === 'guest') return a.realName ? `${a.realName}(${a.name})` : a.name;
  return a.name;
}

/** 그라운드 말처럼 좁은 곳에 쓰는 짧은 이름. */
export function shortName(a: Attendee): string {
  if (a.kind === 'guest') return a.realName || a.name;
  return a.name;
}

/** 명단에 적어 둔 등번호. 새 용병이나 번호를 넣지 않은 선수는 빈 값. */
export function jerseyNo(roster: Roster, a: Attendee): string {
  return a.kind === 'guest' ? '' : (roster.numbers?.[a.name] ?? '');
}

export function findAttendee(day: MatchDay, id: string): Attendee | undefined {
  return day.attendees.find((a) => a.id === id);
}

export function nameOf(day: MatchDay, id: string, fallback = '미지정'): string {
  if (id === NONE) return fallback;
  if (id === OPP) return '상대 팀';
  if (id === OWN_GOAL) return '상대 자책골';
  if (id === NO_ASSIST) return '없음';
  const a = findAttendee(day, id);
  return a ? shortName(a) : fallback;
}

/** 그 선수의 득점 수(g)와 도움 수(a). mi를 주면 그 경기만, 없으면 경기일 전체(쓰는 경기 수까지). */
export function goalStats(day: MatchDay, id: string, mi?: number): { g: number; a: number } {
  let g = 0;
  let a = 0;
  const from = mi ?? 0;
  const to = mi === undefined ? day.matchCount : mi + 1;
  for (let i = from; i < to; i++) {
    for (const x of day.matches[i].goals) {
      if (x.scorer === id) g++;
      if (x.assist === id) a++;
    }
  }
  return { g, a };
}

export function totals(day: MatchDay): { gt: number; opp: number } {
  let gt = 0;
  let opp = 0;
  for (let i = 0; i < day.matchCount; i++) {
    gt += day.matches[i].gt;
    opp += day.matches[i].opp;
  }
  return { gt, opp };
}
