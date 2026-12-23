import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { cellState, fieldCount, matchWarning, orderedField } from '../model/lineup';
import { nameOf } from '../model/names';
import { NONE, NO_ASSIST, OWN_GOAL, type Attendee, type MatchDay } from '../model/types';

interface Props {
  day: MatchDay;
  sel: number;
  onSelect: (mi: number) => void;
  onPick: () => void;
  onScore: (mi: number) => void;
}

const FIT = 20; // 이 인원까지는 스크롤 없이 한 화면에 보이게 한다
const MIN_ROW = 22;
const MAX_ROW = 42;
const PICK_H = 48;

function NameCell({ a }: { a: Attendee }) {
  const guestNamed = a.kind === 'guest' && a.realName;
  return (
    <button class="c-name">
      <span class="nm">{guestNamed ? a.realName : a.name}</span>
      {a.kind === 'regular' && <span class="kind">용병</span>}
      {guestNamed && <span class="kind">{a.name}</span>}
    </button>
  );
}

export function LineupTable({ day, sel, onSelect, onPick, onScore }: Props) {
  const n = day.matchCount;
  const cols = Array.from({ length: n }, (_, i) => i);
  const midRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const [rh, setRh] = useState(MIN_ROW);
  const [maxH, setMaxH] = useState(0);
  const [above, setAbove] = useState(0);
  const [below, setBelow] = useState(0);
  const count = day.attendees.length;

  useLayoutEffect(() => {
    const mid = midRef.current!;
    const calc = () => {
      const avail = mid.clientHeight - PICK_H; // "이름 선택" 줄
      const h = Math.max(MIN_ROW, Math.min(MAX_ROW, Math.floor(avail / Math.max(1, Math.min(count, FIT)))));
      setRh(h);
      // 줄이 반쯤 잘려 보이지 않도록 보이는 영역을 줄 높이의 배수로 맞춘다
      setMaxH(Math.max(1, Math.floor(avail / h)) * h);
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(mid);
    return () => ro.disconnect();
  }, [count]);

  // 새로 출석한 사람이 "이름 선택" 줄 바로 위에 보이도록 맨 아래로 내려 둔다
  useLayoutEffect(() => {
    const el = rowsRef.current!;
    el.scrollTop = el.scrollHeight;
    measure();
  }, [count, rh, maxH]);

  const measure = () => {
    const el = rowsRef.current!;
    setAbove(Math.round(el.scrollTop / rh));
    setBelow(Math.round((el.scrollHeight - el.clientHeight - el.scrollTop) / rh));
  };

  const style = { '--n': n, '--rh': `${rh}px` } as Record<string, string | number>;
  const late = day.attendees.filter((a) => a.status.type === 'late').length;
  const early = day.attendees.filter((a) => a.status.type === 'early').length;

  const order = cols.map((mi) => {
    const m = new Map<string, number>();
    orderedField(day, mi).forEach((id, i) => m.set(id, i + 1));
    return m;
  });

  const sm = day.matches[sel];
  const goals = sm.goals.map((g) => {
    if (g.scorer === NONE) return { unset: true, text: '미지정', assist: '' };
    const assist = g.scorer === OWN_GOAL || g.assist === NO_ASSIST || g.assist === NONE ? '' : nameOf(day, g.assist);
    return { unset: false, text: nameOf(day, g.scorer), assist };
  });

  return (
    <section class="card lt" style={style}>
      <div class="lt-head">
        <div class="lt-grid">
          <div class="lab count">
            <b>출석 {count}명</b>
            <span>
              {late > 0 && `늦참 ${late}`}
              {late > 0 && early > 0 && ' · '}
              {early > 0 && `조퇴 ${early}`}
            </span>
          </div>
          {cols.map((mi) => {
            const w = matchWarning(day, mi);
            const m = day.matches[mi];
            return (
              <button key={mi} class={`hc mno ${mi === sel ? 'sel' : ''}`} onClick={() => onSelect(mi)}>
                {mi + 1}경기
                {m.confirmed ? (
                  <span class="tag ok">확정</span>
                ) : w.any ? (
                  <span class="tag warn">{w.field !== 10 ? `${w.field}명` : 'GK 없음'}</span>
                ) : null}
              </button>
            );
          })}
          <div class="hc last mno">출전</div>
        </div>
        <div class="lt-grid">
          <div class="lab">스코어</div>
          {cols.map((mi) => {
            const m = day.matches[mi];
            const blank = !m.confirmed && m.gt === 0 && m.opp === 0;
            return (
              <button key={mi} class={`hc score ${mi === sel ? 'sel' : ''} ${blank ? 'blank' : ''}`} onClick={() => onScore(mi)}>
                {blank ? '- : -' : `${m.gt} : ${m.opp}`}
              </button>
            );
          })}
          <div class="hc last score" />
        </div>
        <div class="lt-grid">
          <div class="lab">
            {above > 0 && <span class="hint">위로 {above}명 더</span>}
            심판 · GK
          </div>
          {cols.map((mi) => {
            const [r, a1, a2] = day.matches[mi].refs;
            const ars = [a1, a2].filter((x) => x !== NONE).map((x) => nameOf(day, x));
            const none = r === NONE && ars.length === 0;
            return (
              <button key={mi} class={`hc refs ${mi === sel ? 'sel' : ''} ${none ? 'none' : ''}`}>
                {none ? (
                  <span>심판 없음</span>
                ) : (
                  <>
                    <span>
                      <em>주</em>
                      {r === NONE ? '없음' : nameOf(day, r)}
                    </span>
                    {ars.length > 0 && (
                      <span>
                        <em>부</em>
                        {ars.join('·')}
                      </span>
                    )}
                  </>
                )}
              </button>
            );
          })}
          <div class="hc last refs" />
        </div>
      </div>

      <div class="lt-mid" ref={midRef}>
        {below > 0 && <div class="more down">아래로 {below}명 더</div>}
        <div class="lt-rows" ref={rowsRef} onScroll={measure} style={{ maxHeight: maxH ? `${maxH}px` : undefined }}>
          {day.attendees.map((a, i) => (
            <div key={a.id} class="lt-grid lt-row">
              <div class="c-no">{i + 1}</div>
              <NameCell a={a} />
              {cols.map((mi) => {
                const m = day.matches[mi];
                const st = cellState(a, m, mi + 1);
                const cls = `cell ${mi === sel ? 'sel' : ''} ${st === 'late' || st === 'early' ? 'away' : ''} ${m.confirmed ? 'locked' : ''}`;
                return (
                  <div key={mi} class={cls}>
                    {st === 'field' && <span class="cn">{order[mi].get(a.id)}</span>}
                    {st === 'gk' && <span class="gkc">GK</span>}
                    {st === 'late' && '늦참'}
                    {st === 'early' && '조퇴'}
                    {m.pins[a.id] && <span class="pin" />}
                  </div>
                );
              })}
              <div class="c-cnt">{fieldCount(day, a.id)}</div>
            </div>
          ))}
        </div>
        {count < 30 && (
          <div class="lt-pick">
            <div class="c-no">{count + 1}</div>
            <button class="pick-btn" onClick={onPick}>
              이름 선택
              <small>도착한 순서대로 본인 이름을 눌러 주세요</small>
            </button>
          </div>
        )}
      </div>

      <div class="lt-foot">
        <div class="lt-sum">
          <span class="mtag">{sel + 1}경기</span>
          <span class="sc">
            {sm.gt} : {sm.opp}
          </span>
          <span class="goals">
            {goals.length === 0 && <i>득점 기록 없음</i>}
            {goals.map((g, i) => (
              <>
                {i > 0 && <i> · </i>}
                <span class={g.unset ? 'unset' : ''}>{g.text}</span>
                {g.assist && <i>({g.assist})</i>}
              </>
            ))}
          </span>
        </div>
        {day.stale && <span class="stale">다시 분배 필요</span>}
        <button class="btn primary">자동 분배</button>
        <button class="btn">출석 받기</button>
        <button class="btn">크게 보기</button>
        <button class="btn">경기 종료</button>
      </div>
    </section>
  );
}
