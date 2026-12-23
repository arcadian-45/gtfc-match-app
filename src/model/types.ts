// 데이터 모델. 경기일 1건(MatchDay)이 앱이 다루는 기본 단위다.

export type Kind = 'member' | 'regular' | 'guest'; // 회원 / 자주 오는 용병 / 새 용병(용병1~10)

export type Status =
  | { type: 'normal' }
  | { type: 'late'; from: number } // from 경기부터 참가
  | { type: 'early'; from: number }; // from 경기부터 빠짐

/** 선수의 주 포지션. 말을 처음 놓을 줄을 정하는 데만 쓴다. */
export type Role = 'FW' | 'MF' | 'DF' | 'GK';
export const ROLES: Role[] = ['FW', 'MF', 'DF', 'GK'];
export const ROLE_LABEL: Record<Role, string> = { FW: '공격', MF: '미드', DF: '수비', GK: 'GK' };

export interface Attendee {
  id: string; // 경기일 안에서 변하지 않는 식별자
  kind: Kind;
  role?: Role; // 명단에 적어 둔 포지션(스토어가 명단에서 옮겨 적는다)
  name: string; // 명단의 이름. 새 용병은 "용병3"
  realName?: string; // 새 용병의 실명(선택)
  status: Status;
}

export type FormationId = '4-4-2' | '4-3-3' | '4-2-3-1' | '3-5-2' | '3-4-3';
export type Formation = FormationId | ''; // ''은 예전 버전의 "미지정"(말을 가운데에 모아 둔다). 새 경기는 DEFAULT_FORMATION으로 시작한다
export const DEFAULT_FORMATION: FormationId = '4-3-3';

export interface Pos {
  x: number; // 0~100, 왼쪽→오른쪽
  y: number; // 0~100, 상대 골대(위)→우리 골대(아래)
}

// 특수값
export const NONE = ''; // 미지정 / 없음(심판)
export const OPP = '@opp'; // 심판: 상대 팀
export const OWN_GOAL = '@og'; // 득점자: 상대 자책골
export const NO_ASSIST = '@none'; // 도움: 없음

export interface Goal {
  scorer: string; // attendee id | OWN_GOAL | NONE(미지정)
  assist: string; // attendee id | NO_ASSIST | NONE(미지정)
}

/** 경기 중 교체 1건. 나간 선수도 그 경기에 뛴 것으로 센다. */
export interface Sub {
  out: string; // 나간 선수 attendee id
  in: string; // 들어온 선수 attendee id (그 선수를 지웠으면 '')
  gk: boolean; // GK 교체인지
}

export interface Match {
  field: string[]; // 필드 출전 attendee id. 배열 순서 = 선택(터치)한 순서 = 원 안의 번호
  gk: string; // attendee id | NONE
  gkManual: boolean; // 운영진이 직접 지정한 GK인지
  pins: Record<string, 'in' | 'out'>; // 직접 바꾼 칸(재분배 때 유지)
  refs: [string, string, string]; // 주심, 부심1, 부심2: attendee id | OPP | NONE
  gt: number;
  opp: number;
  goals: Goal[]; // 길이는 항상 gt와 같다
  confirmed: boolean;
  formation: Formation;
  pos: Record<string, Pos>; // 그라운드 위 말 위치
  subs: Sub[]; // 경기 중 교체 기록(순서대로)
}

export interface MatchDay {
  id: string; // 고유번호(경기일마다 자동 생성, 바뀌지 않음)
  rev: number; // 수정 차수. 저장한 뒤 내용을 고쳐 다시 저장하면 +1
  savedRev: number; // 마지막으로 저장한 차수. 0이면 결과 파일 미저장
  savedHash: string; // 마지막으로 저장한 내용의 지문(다시 저장할 때 내용이 바뀌었는지 판단)
  createdAt: number;
  date: string; // YYYY-MM-DD
  time: string; // "06:00~09:00"
  venue: string;
  opponent: string;
  matchCount: number; // 1~6
  teamSize: number; // 경기 인원(GK 포함). 기본 11, 상대 인원이 모자랄 때만 줄인다
  attendees: Attendee[]; // 순서가 곧 출석 순번
  matches: Match[]; // 항상 6개를 유지하고 matchCount까지만 사용
  stale: boolean; // 분배 뒤 출석/상태가 바뀌어 "다시 분배"가 필요한지
  distributed: boolean;
}

export const MAX_ATTENDEES = 30;
export const MAX_MATCHES = 6;
export const DEFAULT_TEAM_SIZE = 11;
export const DEFAULT_MATCH_COUNT = 6; // 새 경기일의 경기 수
export const TEAM_SIZES = [11, 10, 9, 8]; // 11대11 ~ 8대8

export interface Roster {
  members: string[]; // 회원
  regulars: string[]; // 자주 오는 용병
  opponents: string[]; // 상대 팀
  venues: string[]; // 경기장
  numbers: Record<string, string>; // 등번호: 이름 → 번호(회원·자주 오는 용병). 없는 선수는 말에 번호를 쓰지 않는다
  roles: Record<string, Role>; // 포지션: 이름 → 공격·미드·수비·GK(회원·자주 오는 용병). 없어도 된다
}

/** 명단 안의 이름 목록 네 가지 */
export type RosterList = 'members' | 'regulars' | 'opponents' | 'venues';

export const DEFAULT_VENUE = '수원월드컵보조 인조1';
export const DEFAULT_TIME = '06:00~09:00';
export const GUEST_NAMES = Array.from({ length: 10 }, (_, i) => `용병${i + 1}`);
