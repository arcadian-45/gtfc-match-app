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

/** 축구공 그림(득점 표시): 흰 공에 검은 오각형 무늬. 글자 크기에 맞춰 그린다. */
function Ball() {
  return (
    <svg class="ball" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.6" fill="#fff" />
      <path d="M12 7.7L16.1 10.7L14.5 15.5L9.5 15.5L7.9 10.7ZM12 4.9L8.2 2.1A10.6 10.6 0 0 1 15.8 2.1ZM18.8 9.8L20.2 5.3A10.6 10.6 0 0 1 22.6 12.6ZM16.2 17.7L20.9 17.7A10.6 10.6 0 0 1 14.7 22.2ZM7.8 17.7L9.3 22.2A10.6 10.6 0 0 1 3.1 17.7ZM5.2 9.8L1.4 12.6A10.6 10.6 0 0 1 3.8 5.3Z" fill="#15181d" />
      <path d="M12 7.7L12 4.9M16.1 10.7L18.8 9.8M14.5 15.5L16.2 17.7M9.5 15.5L7.8 17.7M7.9 10.7L5.2 9.8" stroke="#15181d" stroke-width="1.1" fill="none" />
      <circle cx="12" cy="12" r="10.6" fill="none" stroke="#15181d" stroke-width="1.5" />
    </svg>
  );
}

/** 축구화 그림(도움 표시): 옆에서 본 단순한 축구화. 스터드는 낮고 넓게 그린다(길면 작은 크기에서 벌레 다리처럼 보인다). */
function Boot() {
  return (
    <svg class="boot" viewBox="0.8 0.4 22.8 13.8" aria-hidden="true">
      <path
        d="M1.5 2.4C1.5 1.6 2.1 1 2.9 1h3.2c.7 0 1.3.3 1.7.9l1.4 2.2c.6.9 1.6 1.6 2.7 1.8l6.9 1.3c2.5.5 4.1 1.8 4.1 3.4 0 .8-.6 1.4-1.4 1.4H2.9c-.8 0-1.4-.6-1.4-1.4zM3.2 12h3.2v1.1c0 .3-.2.5-.5.5H3.7c-.3 0-.5-.2-.5-.5zM9 12h3.2v1.1c0 .3-.2.5-.5.5H9.5c-.3 0-.5-.2-.5-.5zM14.8 12H18v1.1c0 .3-.2.5-.5.5h-2.2c-.3 0-.5-.2-.5-.5zM19.4 12h2.6l-.3 1.2c-.1.2-.3.4-.5.4h-1.3c-.3 0-.5-.2-.5-.5z"
        fill="currentColor"
      />
      <path d="M9 4.6 7.4 5.9M10.8 6 9.4 7.5" stroke="#fff" stroke-width="1.1" stroke-linecap="round" fill="none" />
    </svg>
  );
}

/**
 * 득점(공 그림)과 도움(축구화 그림).
 * always(이름 옆): 1개여도 숫자를 옆에 쓴다. 아니면(경기 칸): 2개부터 그림 위 모서리에 작은 숫자를 얹는다.
 */
function GoalMark({ n, always }: { n: number; always?: boolean }) {
  if (n <= 0) return null;
  return (
    <span class={`ga g ${!always && n > 1 ? 'multi' : ''}`} data-g={n}>
      <Ball />
      {(always || n > 1) && <b>{n}</b>}
    </span>
  );
}
function AssistMark({ n, always }: { n: number; always?: boolean }) {
  if (n <= 0) return null;
  return (
    <span class={`ga a ${!always && n > 1 ? 'multi' : ''}`} data-a={n}>
      <Boot />
      {(always || n > 1) && <b>{n}</b>}
    </span>
  );
}

function NameCell({ a, g, as, onClick }: { a: Attendee; g: number; as: number; onClick?: () => void }) {
  const guestNamed = a.kind === 'guest' && a.realName;
  const marked = g > 0 || as > 0;
  return (
    <button class={`c-name ${g > 0 && as > 0 ? 'both' : ''}`} onClick={onClick} disabled={!onClick}>
      <span class="nm">{guestNamed ? a.realName : a.name}</span>
      {/* 득점·도움 표시가 붙으면 자리가 좁으므로 구분을 줄여 쓰고, 둘 다 붙으면 뺀다(이름이 잘리지 않게) */}
      {a.kind === 'regular' && !(g > 0 && as > 0) && <span class="kind">{marked ? '용' : '용병'}</span>}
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

  // 머리칸이 속한 경기 띠: 선택한 경기는 옅은 파랑, 확정한 경기는 옅은 회색(아래 줄의 칸과 한 띠로 이어진다)
  const lane = (mi: number) => (mi === sel ? 'sel' : day.matches[mi].confirmed ? 'lk' : '');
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
              <button key={mi} class={`hc mno ${lane(mi)}`} disabled={readonly} onClick={() => setSel(mi)} data-match={mi + 1}>
                {/* 이름표와 상태 표시를 한 묶음으로 둔다: 선택한 경기는 이 묶음이 파란 알약 모양이 된다 */}
                <span class="mpill">
                  <span class="mlab">{mi + 1}경기</span>
                  {m.confirmed ? (
                    <span class="tag ok">확정</span>
                  ) : w.any && (picked > 0 || m.gk) ? (
                    <span class="tag warn">{picked !== fieldSize(day) ? `${picked}명` : 'GK 없음'}</span>
                  ) : null}
                </span>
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
                class={`hc score ${lane(mi)} ${blank ? 'blank' : ''}`}
                disabled={readonly}
                onClick={() => props.onScore?.(mi)}
                data-score={mi + 1}
              >
                {/* 누르는 곳이라는 것이 보이게 칸 안에 단추 모양(.hchip)으로 그린다. 누르는 영역은 칸 전체다 */}
                <span class="hchip">{blank ? '- : -' : `${m.gt} : ${m.opp}`}</span>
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
                class={`hc refs ${lane(mi)} ${none ? 'none' : ''}`}
                disabled={readonly}
                onClick={() => props.onRefs?.(mi)}
                data-refs={mi + 1}
              >
                <span class="hchip">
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
                </span>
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
                  // 그 경기의 득점(오른쪽 공 그림)과 도움(왼쪽 축구화 그림)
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
