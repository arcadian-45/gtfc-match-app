// 오른쪽: 출석·라인업 표. 같은 표를 메인 화면, "크게 보기", "출석 받기"에서 함께 쓴다.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { cellState, fieldCount, fieldSize, matchWarning } from '../model/lineup';
import { goalStats, nameOf } from '../model/names';
import { MAX_ATTENDEES, NONE, NO_ASSIST, OWN_GOAL, type Attendee, type MatchDay } from '../model/types';
import { setSel } from '../store/store';
import { autoDistributeFlow, tapCell } from './actions';
import { HoldButton } from './host';

export type TableMode = 'main' | 'big' | 'attend';

interface Props {
  day: MatchDay;
  sel: number;
  mode: TableMode;
  onPick: () => void;
  onName?: (id: string) => void;
  onScore?: (mi: number) => void;
  onRefs?: (mi: number) => void;
  onAttend?: () => void;
  onBig?: () => void;
  onEnd?: () => void;
  onClose?: () => void;
}

const MAX_ROW = 42;
const MIN_ROW = 22;

/** 축구공 그림(득점 표시). 글자 크기에 맞춰 그린다. */
function Ball() {
  return (
    <svg class="ball" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#fff" stroke="currentColor" stroke-width="2.2" />
      <path d="M12 7.2 16.6 10.5 14.8 15.9H9.2L7.4 10.5Z" fill="currentColor" />
      <path d="M12 7.2V2M16.6 10.5 21.6 8.9M14.8 15.9 17.9 20.2M9.2 15.9 6.1 20.2M7.4 10.5 2.4 8.9" stroke="currentColor" stroke-width="1.8" fill="none" />
    </svg>
  );
}

/** 득점(공 그림)과 도움(A). always면 1개여도 숫자를 쓰고, 아니면 2개부터 쓴다. */
function GoalMark({ n, always }: { n: number; always?: boolean }) {
  if (n <= 0) return null;
  return (
    <span class="ga g" data-g={n}>
      <Ball />
      {(always || n > 1) && n}
    </span>
  );
}
function AssistMark({ n, always }: { n: number; always?: boolean }) {
  if (n <= 0) return null;
  return (
    <span class="ga a" data-a={n}>
      <i>A</i>
      {(always || n > 1) && n}
    </span>
  );
}

function NameCell({ a, g, as, onClick }: { a: Attendee; g: number; as: number; onClick?: () => void }) {
  const guestNamed = a.kind === 'guest' && a.realName;
  const marked = g > 0 || as > 0;
  return (
    <button class="c-name" onClick={onClick} disabled={!onClick}>
      <span class="nm">{guestNamed ? a.realName : a.name}</span>
      {/* 득점·도움 표시가 붙으면 자리가 좁으므로 구분을 줄여 쓴다(이름이 잘리지 않게) */}
      {a.kind === 'regular' && <span class="kind">{marked ? '용' : '용병'}</span>}
      {guestNamed && <span class="kind gn">{a.name}</span>}
      {marked && (
        <span class="ga-tot">
          <GoalMark n={g} always />
          <AssistMark n={as} always />
        </span>
      )}
    </button>
  );
}

export function LineupTable(props: Props) {
  const { day, sel, mode } = props;
  const readonly = mode === 'attend';
  const n = day.matchCount;
  const cols = Array.from({ length: n }, (_, i) => i);
  const midRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const [rh, setRh] = useState(30);
  const [maxH, setMaxH] = useState(0);
  const [above, setAbove] = useState(0);
  const [below, setBelow] = useState(0);
  const count = day.attendees.length;
  const canPick = mode !== 'big' && count < MAX_ATTENDEES;
  const pickH = mode === 'attend' ? 68 : 48;
  // 이 인원까지는 스크롤 없이 한 화면에 보이게 줄 높이를 맞춘다
  const fit = mode === 'big' ? 22 : 20;

  useLayoutEffect(() => {
    const mid = midRef.current!;
    const calc = () => {
      const avail = mid.clientHeight - (canPick ? pickH : 0);
      const h = Math.max(MIN_ROW, Math.min(MAX_ROW, Math.floor(avail / Math.max(1, Math.min(count, fit)))));
      setRh(h);
      // 줄이 반쯤 잘려 보이지 않도록 보이는 영역을 줄 높이의 배수로 맞춘다
      setMaxH(Math.max(1, Math.floor(avail / h)) * h);
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(mid);
    return () => ro.disconnect();
  }, [count, canPick, pickH, fit]);

  const measure = () => {
    const el = rowsRef.current;
    if (!el) return;
    setAbove(Math.round(el.scrollTop / rh));
    setBelow(Math.round((el.scrollHeight - el.clientHeight - el.scrollTop) / rh));
  };

  // 새로 출석한 사람이 "이름 선택" 줄 바로 위에 보이도록 맨 아래로 내려 둔다
  useLayoutEffect(() => {
    const el = rowsRef.current!;
    if (mode !== 'big') el.scrollTop = el.scrollHeight;
    measure();
  }, [count, rh, maxH]);

  const style = { '--n': n, '--rh': `${rh}px` } as Record<string, string | number>;
  const late = day.attendees.filter((a) => a.status.type === 'late').length;
  const early = day.attendees.filter((a) => a.status.type === 'early').length;

  const sm = day.matches[sel];
  const goals = sm.goals.map((g) => {
    if (g.scorer === NONE) return { unset: true, text: '미지정', assist: '' };
    const assist = g.scorer === OWN_GOAL || g.assist === NO_ASSIST || g.assist === NONE ? '' : nameOf(day, g.assist);
    return { unset: false, text: nameOf(day, g.scorer), assist };
  });

  return (
    <section class={`card lt mode-${mode}`} style={style}>
      {mode !== 'main' && (
        <div class="lt-bar">
          <b>{mode === 'big' ? '출석 · 라인업' : '출석 받기'}</b>
          <span>
            {mode === 'big'
              ? '칸을 누르면 출전과 대기가 바뀝니다'
              : '도착한 순서대로 본인 이름을 눌러 주세요. 다른 내용은 바뀌지 않습니다'}
          </span>
          <span class="sp" />
          {mode === 'big' && (
            <button class="btn sm" onClick={props.onClose}>
              닫기
            </button>
          )}
          {mode === 'attend' && <HoldButton label="길게 눌러 출석 끝내기" onDone={() => props.onClose?.()} cls="sm" />}
        </div>
      )}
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
            const picked = m.field.length;
            return (
              <button key={mi} class={`hc mno ${mi === sel ? 'sel' : ''}`} disabled={readonly} onClick={() => setSel(mi)} data-match={mi + 1}>
                {mi + 1}경기
                {m.confirmed ? (
                  <span class="tag ok">확정</span>
                ) : w.any && (picked > 0 || m.gk) ? (
                  <span class="tag warn">{picked !== fieldSize(day) ? `${picked}명` : 'GK 없음'}</span>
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
              <button
                key={mi}
                class={`hc score ${mi === sel ? 'sel' : ''} ${blank ? 'blank' : ''}`}
                disabled={readonly}
                onClick={() => props.onScore?.(mi)}
                data-score={mi + 1}
              >
                {blank ? '- : -' : `${m.gt} : ${m.opp}`}
              </button>
            );
          })}
          <div class="hc last score sub">{sel + 1}경기까지</div>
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
              <button
                key={mi}
                class={`hc refs ${mi === sel ? 'sel' : ''} ${none ? 'none' : ''}`}
                disabled={readonly}
                onClick={() => props.onRefs?.(mi)}
                data-refs={mi + 1}
              >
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
          <div class="hc last refs sub">/ 전체</div>
        </div>
      </div>

      <div class="lt-mid" ref={midRef}>
        {below > 0 && <div class="more down">아래로 {below}명 더</div>}
        <div class="lt-rows" ref={rowsRef} onScroll={measure} style={{ maxHeight: maxH ? `${maxH}px` : undefined }}>
          {day.attendees.map((a, i) => {
            const upto = fieldCount(day, a.id, sel);
            const total = fieldCount(day, a.id);
            const ga = goalStats(day, a.id);
            return (
              <div key={a.id} class="lt-grid lt-row" data-row={i + 1}>
                <div class="c-no">{i + 1}</div>
                <NameCell a={a} g={ga.g} as={ga.a} onClick={readonly ? undefined : () => props.onName?.(a.id)} />
                {cols.map((mi) => {
                  const m = day.matches[mi];
                  const st = cellState(a, m, mi + 1);
                  const away = st === 'late' || st === 'early';
                  const cls = `cell ${mi === sel ? 'sel' : ''} ${away ? 'away' : ''} ${m.confirmed ? 'locked' : ''}`;
                  // 그 경기의 득점(오른쪽 공 그림)과 도움(왼쪽 A)
                  const mg = ga.g || ga.a ? goalStats(day, a.id, mi) : ga;
                  return (
                    <button key={mi} class={cls} disabled={readonly} onClick={() => tapCell(mi, a.id)} data-cell={`${i + 1}-${mi + 1}`}>
                      {st === 'field' && <span class={`cn ${m.pins[a.id] === 'in' ? 'picked' : ''}`}>{m.field.indexOf(a.id) + 1}</span>}
                      {st === 'gk' && <span class="gkc">GK</span>}
                      {st === 'sub' && <span class="subc">교체</span>}
                      {st === 'late' && '늦참'}
                      {st === 'early' && '조퇴'}
                      {st === 'rest' && m.pins[a.id] === 'out' && <span class="pin" />}
                      <AssistMark n={mg.a} />
                      <GoalMark n={mg.g} />
                    </button>
                  );
                })}
                <div class="c-cnt">
                  <b>{upto}</b>
                  <i>/{total}</i>
                </div>
              </div>
            );
          })}
        </div>
        {canPick && (
          <div class="lt-pick" style={{ height: `${pickH}px` }}>
            <div class="c-no">{count + 1}</div>
            <button class="pick-btn" onClick={props.onPick} data-role="pick">
              이름 선택
              <small>도착한 순서대로 본인 이름을 눌러 주세요</small>
            </button>
          </div>
        )}
      </div>

      {mode === 'main' && (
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
          <button class={`btn ${day.stale ? 'warn' : 'soft'}`} onClick={autoDistributeFlow} data-role="auto">
            {day.stale ? '다시 분배' : '자동 분배'}
          </button>
          <button class="btn" onClick={props.onAttend} data-role="attend">
            출석 받기
          </button>
          <button class="btn" onClick={props.onBig} data-role="big">
            크게 보기
          </button>
          <button class="btn" onClick={props.onEnd} data-role="end">
            경기 종료
          </button>
        </div>
      )}
    </section>
  );
}
