// 결과 화면: 파일을 못 보낼 때 폰으로 찍는 용도. 흰 바탕, 큰 글자, 스크롤 없는 한 화면.
import { nextRev } from '../model/csv';
import { cellState, fieldCount } from '../model/lineup';
import { nameOf, totals } from '../model/names';
import { NONE, NO_ASSIST, OWN_GOAL, type Attendee, type MatchDay } from '../model/types';
import { fmtDate } from './TopBar';

function goalsText(d: MatchDay, mi: number): string {
  const gs = d.matches[mi].goals;
  if (gs.length === 0) return '';
  return gs
    .map((g) => {
      if (g.scorer === NONE) return '미지정';
      if (g.scorer === OWN_GOAL) return '상대 자책골';
      const a = g.assist === NONE || g.assist === NO_ASSIST ? '' : `(${nameOf(d, g.assist)})`;
      return `${nameOf(d, g.scorer)}${a}`;
    })
    .join(', ');
}

function who(a: Attendee): string {
  if (a.kind === 'regular') return `${a.name}(용)`;
  if (a.kind === 'guest') return a.realName ? `${a.realName}(${a.name})` : a.name;
  return a.name;
}

function Block({ d, list, offset }: { d: MatchDay; list: Attendee[]; offset: number }) {
  const cols = Array.from({ length: d.matchCount }, (_, i) => i);
  return (
    <table class="rs-tbl">
      <thead>
        <tr>
          <th class="no">순번</th>
          <th class="nm">이름</th>
          {cols.map((i) => (
            <th key={i}>{i + 1}</th>
          ))}
          <th>출전</th>
        </tr>
      </thead>
      <tbody>
        {list.map((a, k) => (
          <tr key={a.id}>
            <td class="no">{offset + k + 1}</td>
            <td class="nm">{who(a)}</td>
            {cols.map((i) => {
              const st = cellState(a, d.matches[i], i + 1);
              return (
                <td key={i} class={st}>
                  {st === 'field' ? d.matches[i].field.indexOf(a.id) + 1 : st === 'gk' ? 'GK' : st === 'sub' ? '교체' : st === 'late' ? '늦' : st === 'early' ? '조' : ''}
                </td>
              );
            })}
            <td class="cnt">{fieldCount(d, a.id)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ResultScreen({ day: d, onClose }: { day: MatchDay; onClose: () => void }) {
  const t = totals(d);
  const n = d.attendees.length;
  const half = n > 15 ? Math.ceil(n / 2) : n;
  const rows = Math.max(half, 1);
  const cols = Array.from({ length: d.matchCount }, (_, i) => i);
  const rev = nextRev(d);
  // 인원이 많을수록 표 글자를 줄여 한 화면에 넣는다
  const style = { '--rs-rows': rows } as Record<string, number>;
  return (
    <div class="rs" style={style} role="dialog" aria-label="결과 화면">
      <div class="rs-head">
        <div class="rs-title">
          <b>GT FC {t.gt} : {t.opp} {d.opponent || '상대 팀'}</b>
          <span>
            {fmtDate(d.date)} · {d.time} · {d.venue}
          </span>
        </div>
        <div class="rs-id">
          <span>고유번호</span>
          <b>{d.id}</b>
          <span>수정</span>
          <b>{rev}차</b>
          <span>출석</span>
          <b>{n}명</b>
        </div>
        <button class="btn" onClick={onClose}>
          닫기
        </button>
      </div>
      <div class="rs-body">
        <div class="rs-matches">
          <table class="rs-mt">
            <thead>
              <tr>
                <th>경기</th>
                <th>스코어</th>
                <th class="l">득점(도움)</th>
                <th>GK</th>
                <th class="l">주심 / 부심</th>
              </tr>
            </thead>
            <tbody>
              {cols.map((i) => {
                const m = d.matches[i];
                const refs = [m.refs[0], m.refs[1], m.refs[2]].map((r) => (r === NONE ? '-' : nameOf(d, r)));
                return (
                  <tr key={i}>
                    <td class="mno">
                      {i + 1}
                      {!m.confirmed && <i>미확정</i>}
                    </td>
                    <td class="sc">
                      {m.gt} : {m.opp}
                    </td>
                    <td class="l g">{goalsText(d, i)}</td>
                    <td>{nameOf(d, m.gk, '-')}</td>
                    <td class="l r">
                      {refs[0]} / {refs[1]}, {refs[2]}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div class="rs-legend">표 안의 숫자는 그 경기에서 고른 순서 · GK 골키퍼 · 늦 늦참 · 조 조퇴 · (용) 용병</div>
        </div>
        <div class={`rs-lineup ${n > 15 ? 'two' : ''}`}>
          <Block d={d} list={d.attendees.slice(0, half)} offset={0} />
          {n > 15 && <Block d={d} list={d.attendees.slice(half)} offset={half} />}
        </div>
      </div>
    </div>
  );
}
