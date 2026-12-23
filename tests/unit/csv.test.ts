import { describe, expect, it } from 'vitest';
import { bodyHash, decodeBytes, mergeRoster, nextRev, parseCsv, parseRoster, resultCsv, resultFileName, rosterCsv, splitNames, splitPlayers, syncRoster } from '../../src/model/csv';
import { isBlank, newDay, setGoal, setScore, setTeamSize, substitute } from '../../src/model/day';
import { DEMO_ROSTER } from '../../src/model/demo';
import { distribute, fieldCount, restingIds } from '../../src/model/lineup';
import { NO_ASSIST, OWN_GOAL, type MatchDay, type Roster } from '../../src/model/types';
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
    expect(rows[0]).toEqual(['형식', 'GTFC-RESULT', '2']);
    expect(info['경기인원']).toBe('11');
    expect(rows.filter((r) => r[0] === '라인업' && r[1] === '1' && r[5] === '필드').length).toBe(10);
    expect(rows.filter((r) => r[0] === '라인업' && r[6] !== '').length).toBe(0);
    expect(rows.filter((r) => r[0] === '라인업' && r[5] === 'GK').length).toBe(5);
    expect(rows.filter((r) => r[0] === '심판').length).toBe(5);
    expect(resultFileName(d)).toBe('GTFC_261219_상대팀A.csv');
  });

  it('경기 인원과 경기 중 교체가 결과 파일에 남는다', () => {
    const d = mixedDay(16);
    setTeamSize(d, 10);
    Object.assign(d, distribute(d));
    const m = d.matches[0];
    const out = m.field[1];
    const sub = restingIds(d, 0)[0];
    const gk = m.gk;
    const sub2 = restingIds(d, 0)[1];
    substitute(d, 0, sub, out, true);
    substitute(d, 0, sub2, gk, true);
    const name = (id: string) => d.attendees.find((a) => a.id === id)!.name;
    const rows = parseCsv(resultCsv(d, 1, '1.1.0', new Date(2026, 11, 19, 9, 5)));
    expect(rows.find((r) => r[0] === '정보' && r[1] === '경기인원')![2]).toBe('10');
    const l1 = rows.filter((r) => r[0] === '라인업' && r[1] === '1');
    expect(l1.filter((r) => r[5] === '필드' && r[6] !== '나감').length).toBe(9);
    expect(l1.find((r) => r[4] === name(sub))).toEqual(['라인업', '1', '2', String(d.attendees.findIndex((a) => a.id === sub) + 1), name(sub), '필드', '들어옴']);
    expect(l1.find((r) => r[4] === name(out))!.slice(2)).toEqual(['', String(d.attendees.findIndex((a) => a.id === out) + 1), name(out), '필드', '나감']);
    expect(l1.find((r) => r[4] === name(sub2))!.slice(5)).toEqual(['GK', '들어옴']);
    expect(l1.find((r) => r[4] === name(gk))!.slice(5)).toEqual(['GK', '나감']);
    // 출석 줄의 출전 수에도 나간 선수의 그 경기가 들어 있다
    const att = (id: string) => rows.find((r) => r[0] === '출석' && r[2] === name(id))!;
    expect(Number(att(out)[7])).toBe(fieldCount(d, out));
    expect(fieldCount(d, out, 0)).toBe(1);
    expect(Number(att(gk)[8])).toBeGreaterThanOrEqual(1);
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
    const base: Roster = { members: ['선수1', '선수2'], regulars: [], opponents: ['상대팀A'], venues: [], numbers: { 선수1: '7' }, roles: { 선수1: 'DF' } };
    const inc: Roster = { members: ['선수2', '선수3'], regulars: ['지인1'], opponents: [], venues: ['구장1'], numbers: { 선수1: '99', 선수2: '10', 지인1: '5' }, roles: { 선수1: 'FW', 선수3: 'MF' } };
    expect(mergeRoster(base, inc, 'replace')).toEqual(inc);
    // 추가할 때 등번호는 비어 있는 선수만 채운다(이미 넣은 번호는 그대로)
    expect(mergeRoster(base, inc, 'merge')).toEqual({
      members: ['선수1', '선수2', '선수3'],
      regulars: ['지인1'],
      opponents: ['상대팀A'],
      venues: ['구장1'],
      numbers: { 선수1: '7', 선수2: '10', 지인1: '5' },
      roles: { 선수1: 'DF', 선수3: 'MF' }, // 포지션도 비어 있는 선수만 채운다
    });
  });

  it('셋째 열의 등번호를 읽고, 없는 파일(두 열)도 그대로 읽는다', () => {
    const { roster } = parseRoster('구분,이름,등번호\n회원,선수1,7\n회원,선수2,\n회원,선수3,07번\n용병,지인1,10\n상대팀,상대팀A,3\n');
    expect(roster.members).toEqual(['선수1', '선수2', '선수3']);
    expect(roster.numbers).toEqual({ 선수1: '7', 선수3: '7', 지인1: '10' });
    expect(parseRoster('회원,선수1\n용병,지인1\n').roster.numbers).toEqual({});
    // 내보낸 파일에는 등번호 열이 있다
    expect(rosterCsv(roster).split('\r\n').slice(0, 2)).toEqual(['\uFEFF구분,이름,등번호,포지션', '회원,선수1,7,']);
  });

  it('넷째 열의 포지션을 읽고(한글·영문), 내보낸 파일을 다시 읽으면 그대로다', () => {
    const { roster } = parseRoster('구분,이름,등번호,포지션\n회원,선수1,7,공격\n회원,선수2,,MF\n회원,선수3,3, 수비 \n회원,선수4,1,골키퍼\n회원,선수5,5,모름\n용병,지인1,,fw\n상대팀,상대팀A,,수비\n');
    expect(roster.roles).toEqual({ 선수1: 'FW', 선수2: 'MF', 선수3: 'DF', 선수4: 'GK', 지인1: 'FW' });
    expect(parseRoster(rosterCsv(roster)).roster).toEqual(roster);
    expect(rosterCsv(roster).split('\r\n')[1]).toBe('회원,선수1,7,공격');
    expect(parseRoster('회원,선수1,7\n').roster.roles).toEqual({}); // 포지션 열이 없는 파일도 읽는다
  });

  it('기본 명단의 포지션이 바뀌면 그 차이만 반영하고, 태블릿에서 넣은 포지션은 그대로 둔다', () => {
    const base: Roster = { members: ['선수1', '선수2', '선수3'], regulars: [], opponents: [], venues: [], numbers: {}, roles: { 선수1: 'FW', 선수2: 'MF' } };
    const next: Roster = { ...base, members: ['선수1', '선수2'], roles: { 선수1: 'DF', 선수2: 'MF' } };
    const local: Roster = { ...base, roles: { 선수1: 'FW', 선수2: 'GK', 선수3: 'DF' } }; // 선수2는 태블릿에서 GK로 고쳤다
    expect(syncRoster(local, base, next).roles).toEqual({ 선수1: 'DF', 선수2: 'GK' }); // 빠진 선수3의 포지션은 지운다
  });

  it('시트에서 이름과 등번호 두 칸을 복사해 붙여넣으면 등번호도 읽는다', () => {
    expect(splitPlayers('선수1\t7\n10\t선수2\n선수3\n선수4, 선수5\n선수1\t9')).toEqual([
      { name: '선수1', no: '7' },
      { name: '선수2', no: '10' },
      { name: '선수3', no: '' },
      { name: '선수4', no: '' },
      { name: '선수5', no: '' },
    ]);
  });

  describe('앱에 들어 있는 기본 명단 반영', () => {
    const empty = { members: [], regulars: [], opponents: [], venues: [], numbers: {}, roles: {} };
    const v1 = { members: ['선수1', '선수2', '선수3'], regulars: ['지인1'], opponents: ['상대팀A'], venues: ['구장1'], numbers: { 선수1: '7', 선수2: '10' }, roles: {} };

    it('처음 설치하면 기본 명단이 그대로 들어온다', () => {
      expect(syncRoster(empty, empty, v1)).toEqual(v1);
    });

    it('이미 명단이 있던 태블릿에는 없는 이름만 더하고, 기본 명단의 등번호를 따른다', () => {
      const local = { ...empty, members: ['선수9', '선수1'], opponents: ['상대팀Z'], numbers: { 선수1: '99', 선수9: '9' }, roles: {} };
      const out = syncRoster(local, empty, v1);
      expect(out.members).toEqual(['선수9', '선수1', '선수2', '선수3']);
      expect(out.opponents).toEqual(['상대팀Z', '상대팀A']);
      expect(out.numbers).toEqual({ 선수1: '7', 선수9: '9', 선수2: '10' });
    });

    it('기본 명단에서 회원을 추가·삭제하고 등번호를 바꾸면 그 차이만 반영한다', () => {
      // 태블릿에서: 선수8을 직접 추가, 선수3을 직접 삭제, 선수2 등번호를 직접 11로 고침, 상대 팀 추가
      const local = { members: ['선수1', '선수2', '선수8'], regulars: ['지인1'], opponents: ['상대팀A', '상대팀Z'], venues: ['구장1'], numbers: { 선수1: '7', 선수2: '11', 선수8: '8' }, roles: {} };
      // 새 기본 명단: 선수1 삭제, 선수4 추가(등번호 4), 선수3은 그대로 있음, 지인1 등번호 추가
      const v2 = { members: ['선수2', '선수3', '선수4'], regulars: ['지인1'], opponents: ['상대팀A'], venues: ['구장1', '구장2'], numbers: { 선수2: '10', 선수4: '4', 지인1: '5' }, roles: {} };
      const out = syncRoster(local, v1, v2);
      expect(out.members).toEqual(['선수2', '선수8', '선수4']); // 선수1 빠짐, 선수4 들어옴, 직접 지운 선수3은 되살리지 않음
      expect(out.opponents).toEqual(['상대팀A', '상대팀Z']); // 직접 추가한 상대 팀 유지
      expect(out.venues).toEqual(['구장1', '구장2']);
      expect(out.numbers).toEqual({ 선수2: '11', 선수8: '8', 선수4: '4', 지인1: '5' }); // 직접 고친 11 유지, 빠진 선수1의 번호는 지움
    });

    it('기본 명단이 그대로면 태블릿 명단도 그대로다', () => {
      const local = { ...v1, members: ['선수2'], numbers: { 선수2: '3' }, roles: {} };
      expect(syncRoster(local, v1, v1)).toEqual(local);
    });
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
