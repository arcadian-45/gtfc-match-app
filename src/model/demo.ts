// 시안·테스트용 예시 데이터. 실명은 절대 넣지 않는다("선수1" 형식만 사용).
import { distribute, restingIds } from './lineup';
import { NO_ASSIST, NONE, type Attendee, type Match, type MatchDay } from './types';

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
    formation: '4-4-2',
    pos: {},
  };
}

export const DEMO_ROSTER = {
  members: Array.from({ length: 40 }, (_, i) => `선수${i + 1}`),
  regulars: Array.from({ length: 6 }, (_, i) => `지인${i + 1}`),
  opponents: ['상대팀A', '상대팀B', '상대팀C'],
  venues: ['수원월드컵 인조1', '수원월드컵 인조2'],
};

const MEMBER_ORDER = [7, 12, 3, 21, 15, 1, 9, 30, 18, 4, 26, 11, 2, 33, 8, 19, 5, 24, 14, 28, 36, 10, 22, 6, 17, 40, 13, 31, 25, 20];

export function demoDay(n: number): MatchDay {
  const attendees: Attendee[] = [];
  let mi = 0;
  let guest = 0;
  let regular = 0;
  for (let i = 1; i <= n; i++) {
    const id = `a${i}`;
    if (n > 11 && (i === 9 || i === 15 || i === 18 || i === 27)) {
      attendees.push({ id, kind: 'guest', name: `용병${++guest}`, status: { type: 'normal' } });
    } else if (n > 11 && (i === 5 || i === 13 || i === 21 || i === 24)) {
      attendees.push({ id, kind: 'regular', name: DEMO_ROSTER.regulars[regular++], status: { type: 'normal' } });
    } else {
      attendees.push({ id, kind: 'member', name: `선수${MEMBER_ORDER[mi++]}`, status: { type: 'normal' } });
    }
  }
  if (n >= 14) {
    attendees[n - 2].status = { type: 'late', from: 2 };
    attendees[3].status = { type: 'early', from: 5 };
  }
  let day: MatchDay = {
    id: 'GT-261219-A7K2',
    rev: 1,
    savedRev: 0,
    date: '2026-12-19',
    time: '06:00~09:00',
    venue: DEMO_ROSTER.venues[0],
    opponent: DEMO_ROSTER.opponents[0],
    matchCount: 5,
    attendees,
    matches: Array.from({ length: 6 }, emptyMatch),
    stale: false,
    distributed: false,
  };
  if (n >= 22) {
    // 용병 한 명이 전 경기 GK를 맡는 경우
    for (let i = 0; i < day.matchCount; i++) {
      day.matches[i].gk = 'a13';
      day.matches[i].gkManual = true;
    }
  }
  day.matches[1].formation = '4-3-3';
  day.matches[2].formation = '4-2-3-1';
  day = distribute(day);

  const pick = (i: number, k: number) => restingIds(day, i)[k] ?? NONE;
  const m = day.matches;
  m[0].refs = [pick(0, 0), NONE, NONE];
  m[1].refs = [pick(1, 0), pick(1, 1), NONE];
  m[2].refs = [pick(2, 0), pick(2, 1), pick(2, 2)];
  if (n <= 11) m[2].refs = ['@opp', NONE, NONE];

  m[0].gt = 1;
  m[0].goals = [{ scorer: m[0].field[4], assist: m[0].field[1] }];
  m[0].confirmed = true;
  m[1].opp = 1;
  m[1].confirmed = true;
  m[2].gt = 3;
  m[2].opp = 1;
  m[2].goals = [
    { scorer: m[2].field[7], assist: m[2].field[2] },
    { scorer: m[2].field[5], assist: NO_ASSIST },
    { scorer: NONE, assist: NONE },
  ];
  // 직접 바꾼 칸(고정) 표시 예시
  if (n >= 16) m[3].pins = { [m[3].field[1]]: 'in' };
  return day;
}
