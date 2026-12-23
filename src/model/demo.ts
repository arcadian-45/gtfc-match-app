// 시안·테스트용 예시 데이터. 실명은 절대 넣지 않는다("선수1" 형식만 사용).
import { emptyMatch, newDay, syncRoles } from './day';
import { layout } from './formations';
import { distribute, restingIds } from './lineup';
import { NO_ASSIST, NONE, type Attendee, type MatchDay, type Roster } from './types';

export { emptyMatch };

export const DEMO_ROSTER: Roster = {
  members: Array.from({ length: 40 }, (_, i) => `선수${i + 1}`),
  regulars: Array.from({ length: 6 }, (_, i) => `지인${i + 1}`),
  opponents: ['상대팀A', '상대팀B', '상대팀C'],
  venues: ['수원월드컵보조 인조1', '수원월드컵보조 인조2'],
  // 예시: 회원은 이름의 숫자를 등번호로 쓰고, 용병은 번호를 넣지 않았다
  numbers: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`선수${i + 1}`, String(i + 1)])),
  // 예시: 회원은 번호에 따라 수비·미드·공격을 돌아가며 맡고, 용병은 포지션을 넣지 않았다
  roles: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`선수${i + 1}`, (['DF', 'MF', 'FW'] as const)[i % 3]])),
};

const MEMBER_ORDER = [7, 12, 3, 21, 15, 1, 9, 30, 18, 4, 26, 11, 2, 33, 8, 19, 5, 24, 14, 28, 36, 10, 22, 6, 17, 40, 13, 31, 25, 20];

/** 회원과 용병을 섞은 출석자 n명. */
export function demoAttendees(n: number): Attendee[] {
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
  return attendees;
}

export function demoDay(n: number): MatchDay {
  const attendees = demoAttendees(n);
  if (n >= 14) {
    attendees[n - 2].status = { type: 'late', from: 2 };
    attendees[3].status = { type: 'early', from: 5 };
  }
  let day: MatchDay = { ...newDay(DEMO_ROSTER, '2026-12-19'), matchCount: 5, id: 'DEMO-0001', opponent: DEMO_ROSTER.opponents[0], attendees };
  if (n >= 22) {
    // 용병 한 명이 전 경기 GK를 맡는 경우
    for (let i = 0; i < day.matchCount; i++) {
      day.matches[i].gk = 'a13';
      day.matches[i].gkManual = true;
    }
  }
  syncRoles(day, DEMO_ROSTER);
  day = distribute(day);
  const m = day.matches;
  const formations = ['4-4-2', '4-3-3', '4-2-3-1', '4-3-3', '3-5-2'] as const;
  const roles = Object.fromEntries(day.attendees.map((a) => [a.id, a.role]));
  formations.forEach((f, i) => {
    m[i].formation = f;
    m[i].pos = layout(f, m[i].field, m[i].gk, roles);
  });

  const pick = (i: number, k: number) => restingIds(day, i)[k] ?? NONE;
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
  return day;
}
