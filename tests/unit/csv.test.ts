import { describe, expect, it } from 'vitest';
import { bodyHash, decodeBytes, mergeRoster, nextRev, parseCsv, parseRoster, resultCsv, resultFileName, rosterCsv, splitNames } from '../../src/model/csv';
import { isBlank, newDay, setGoal, setScore } from '../../src/model/day';
import { DEMO_ROSTER } from '../../src/model/demo';
import { distribute } from '../../src/model/lineup';
import { NO_ASSIST, OWN_GOAL, type MatchDay } from '../../src/model/types';
import { KEEP_DAYS, pruneDays } from '../../src/store/store';
import { mixedDay } from './helpers';

function played(date: string, saved: boolean, createdAt: number): MatchDay {
  const d = distribute(mixedDay(14));
  d.id = `ID-${date}`;
  d.date = date;
  d.createdAt = createdAt;
  d.savedRev = saved ? 1 : 0;
  return d;
}

describe('결과 파일', () => {
  it('한 줄에 한 항목, 첫 열이 구분값이고 엑셀용 BOM이 붙는다', () => {
    const d = distribute(mixedDay(16));
    d.opponent = '상대팀A';
    setScore(d, 0, 'gt', 2);
    setScore(d, 0, 'opp', 1);
    setGoal(d, 0, 0, { scorer: d.matches[0].field[0], assist: NO_ASSIST });
    setGoal(d, 0, 1, { scorer: OWN_GOAL });
    d.attendees[8].realName = '홍, "길동"'; // 쉼표·따옴표가 들어가도 깨지지 않아야 한다
    const text = resultCsv(d, 1, '1.0.0', new Date(2026, 11, 19, 9, 5));
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.includes('\r\n')).toBe(true);
    const rows = parseCsv(text);
    const kinds = new Set(rows.map((r) => r[0]));
    expect([...kinds].sort()).toEqual(['경기', '득점', '라인업', '심판', '정보', '출석', '합계', '형식'].sort());
    const info = Object.fromEntries(rows.filter((r) => r[0] === '정보').map((r) => [r[1], r[2]]));
    expect(info['고유번호']).toBe(d.id);
    expect(info['수정차수']).toBe('1');
    expect(info['날짜']).toBe('2026-12-19');
    expect(info['상대팀']).toBe('상대팀A');
    expect(rows.find((r) => r[0] === '합계')).toEqual(['합계', '2', '1']);
    expect(rows.filter((r) => r[0] === '경기').length).toBe(5);
    expect(rows.filter((r) => r[0] === '득점').length).toBe(2);
    expect(rows.filter((r) => r[0] === '득점')[1][4]).toBe('상대 자책골');
    expect(rows.filter((r) => r[0] === '출석').length).toBe(16);
    expect(rows.find((r) => r[0] === '출석' && r[1] === '9')![4]).toBe('홍, "길동"');
    expect(rows.filter((r) => r[0] === '출석' && r[5] === '조퇴').length).toBe(3);
    expect(rows.filter((r) => r[0] === '출석' && r[5] === '늦참').length).toBe(1);
    expect(rows.filter((r) => r[0] === '라인업' && r[1] === '1' && r[5] === '필드').length).toBe(10);
    expect(rows.filter((r) => r[0] === '라인업' && r[5] === 'GK').length).toBe(5);
    expect(rows.filter((r) => r[0] === '심판').length).toBe(5);
    expect(resultFileName(d)).toBe('GTFC_261219_상대팀A.csv');
  });

  it('내용을 고쳐 다시 저장하면 고유번호는 그대로이고 수정 차수만 오른다', () => {
    const d = distribute(mixedDay(16));
    expect(nextRev(d)).toBe(1);
    d.savedRev = 1;
    d.savedHash = bodyHash(d);
    expect(nextRev(d)).toBe(1); // 내용이 그대로면 차수 유지
    setScore(d, 0, 'gt', 1);
    expect(nextRev(d)).toBe(2);
    d.rev = d.savedRev = 2;
    d.savedHash = bodyHash(d);
    expect(nextRev(d)).toBe(2);
  });
});

describe('명단 파일', () => {
  it('내보낸 파일을 다시 불러오면 네 목록이 그대로 돌아온다', () => {
    const { roster, skipped } = parseRoster(rosterCsv(DEMO_ROSTER));
    expect(roster).toEqual(DEMO_ROSTER);
    expect(skipped).toBe(0);
  });

  it('머리글이 없거나 구분 이름이 조금 달라도 읽고, 모르는 줄은 건너뛴다', () => {
    const { roster, skipped } = parseRoster('회원,선수1\r\n회원, 선수2 \n용병,지인1\n상대 팀,상대팀A\n운동장,구장1\n메모,무시\n회원,선수1\n');
    expect(roster.members).toEqual(['선수1', '선수2']);
    expect(roster.regulars).toEqual(['지인1']);
    expect(roster.opponents).toEqual(['상대팀A']);
    expect(roster.venues).toEqual(['구장1']);
    expect(skipped).toBe(1);
  });

  it('엑셀에서 저장한 완성형(EUC-KR) 파일도 읽는다', () => {
    // "회원,선수1" 을 EUC-KR로 저장한 바이트
    const bytes = new Uint8Array([0xc8, 0xb8, 0xbf, 0xf8, 0x2c, 0xbc, 0xb1, 0xbc, 0xf6, 0x31]);
    expect(parseRoster(decodeBytes(bytes.buffer)).roster.members).toEqual(['선수1']);
  });

  it('기존 명단을 바꾸거나, 없는 이름만 추가할 수 있다', () => {
    const base = { members: ['선수1', '선수2'], regulars: [], opponents: ['상대팀A'], venues: [] };
    const inc = { members: ['선수2', '선수3'], regulars: ['지인1'], opponents: [], venues: ['구장1'] };
    expect(mergeRoster(base, inc, 'replace')).toEqual(inc);
    expect(mergeRoster(base, inc, 'merge')).toEqual({ members: ['선수1', '선수2', '선수3'], regulars: ['지인1'], opponents: ['상대팀A'], venues: ['구장1'] });
  });

  it('여러 이름을 줄바꿈으로 붙여넣을 수 있다', () => {
    expect(splitNames('선수1\n선수2\r\n\n 선수3 \n선수1')).toEqual(['선수1', '선수2', '선수3']);
  });
});

describe('보관', () => {
  it('최근 4경기일만 남기고 오래된 것부터 지우되, 결과 파일을 저장하지 않은 경기는 지우지 않는다', () => {
    const days = [
      played('2026-11-07', true, 1),
      played('2026-11-14', false, 2), // 미저장 → 남는다
      played('2026-11-21', true, 3),
      played('2026-11-28', true, 4),
      played('2026-12-05', true, 5),
      played('2026-12-12', true, 6),
    ];
    const cur = newDay(DEMO_ROSTER, '2026-12-19');
    const { keep, drop } = pruneDays([...days, cur], cur.id);
    expect(KEEP_DAYS).toBe(4);
    expect(drop.map((d) => d.date).sort()).toEqual(['2026-11-07', '2026-11-21']);
    expect(keep.map((d) => d.date).sort()).toEqual(['2026-11-14', '2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19']);
    expect(keep.find((d) => d.date === '2026-11-14')!.savedRev).toBe(0);
  });

  it('아무것도 입력하지 않은 빈 경기일은 정리한다', () => {
    const blank = newDay(DEMO_ROSTER, '2026-12-12');
    expect(isBlank(blank)).toBe(true);
    const cur = newDay(DEMO_ROSTER, '2026-12-19');
    const { keep } = pruneDays([blank, cur], cur.id);
    expect(keep.map((d) => d.id)).toEqual([cur.id]);
  });
});
