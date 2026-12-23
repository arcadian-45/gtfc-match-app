// 왼쪽: 선택한 경기의 그라운드. 출전 선수의 말은 그라운드 안에, 안 뛰는 선수의 말은 그라운드 밖(아래)에 둔다.
import { useRef, useState } from 'preact/hooks';
import { addToFieldAt, movePos, recordSub, sendToBench, substitute, swapOnPitch } from '../model/day';
import { fieldCount, fieldSize, restingIds, subOut } from '../model/lineup';
import { findAttendee, jerseyNo, nameOf, shortName } from '../model/names';
import { NONE, type MatchDay } from '../model/types';
import { mutate, useStore } from '../store/store';
import { copyPrevFlow, formationFlow, subFlow } from './actions';
import { toast } from './host';
import { Pitch, Token } from './Pitch';

interface Props {
  day: MatchDay;
  mi: number;
  onShow: () => void;
}

export function refSummary(day: MatchDay, mi: number): { main: string; ars: string } {
  const [r, a1, a2] = day.matches[mi].refs;
  const ars = [a1, a2].filter((x) => x !== NONE).map((x) => nameOf(day, x));
  return { main: r === NONE ? '없음' : nameOf(day, r), ars: ars.length ? ars.join(', ') : '없음' };
}

interface Drag {
  id: string;
  from: 'pitch' | 'bench';
  x: number;
  y: number;
  moved: boolean;
  target: string;
  over: 'pitch' | 'bench' | 'none';
}

const HIT = 40; // 다른 말 위에 놓았다고 보는 거리(px)

export function Ground({ day, mi, onShow }: Props) {
  const { roster } = useStore();
  const match = day.matches[mi];
  const size = fieldSize(day);
  const rest = restingIds(day, mi);
  const refs = refSummary(day, mi);
  const pitchRef = useRef<HTMLDivElement>(null);
  const benchRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const start = useRef({ x: 0, y: 0 });

  const locate = (x: number, y: number, self: string): Pick<Drag, 'target' | 'over'> => {
    const pr = pitchRef.current!.getBoundingClientRect();
    const br = benchRef.current!.getBoundingClientRect();
    const inPitch = x >= pr.left - 8 && x <= pr.right + 8 && y >= pr.top - 8 && y <= pr.bottom + 8;
    if (!inPitch) return { target: '', over: y >= br.top - 12 && y <= br.bottom + 12 ? 'bench' : 'none' };
    let target = '';
    let best = HIT;
    for (const [id, p] of Object.entries(match.pos)) {
      if (id === self) continue;
      const dist = Math.hypot(pr.left + (p.x / 100) * pr.width - x, pr.top + (p.y / 100) * pr.height - y);
      if (dist < best) {
        best = dist;
        target = id;
      }
    }
    return { target, over: 'pitch' };
  };

  const begin = (id: string, from: Drag['from'], e: PointerEvent) => {
    if (e.button > 0) return;
    if (match.confirmed) {
      toast('확정된 경기입니다. 스코어 칸에서 확정을 풀면 고칠 수 있습니다', { tone: 'warn' });
      return;
    }
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY };
    const d: Drag = { id, from, x: e.clientX, y: e.clientY, moved: false, target: '', over: from };
    dragRef.current = d;
    setDrag(d);

    // 끄는 동안에는 브라우저의 스크롤·튕김 제스처를 막는다(막지 않으면 손을 뗀 직후의 첫 터치가 무시될 수 있다)
    const block = (ev: TouchEvent) => ev.preventDefault();
    document.addEventListener('touchmove', block, { passive: false });
    const release = () => {
      document.removeEventListener('touchmove', block);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', cancel);
    };
    const move = (ev: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur || ev.pointerId !== e.pointerId) return;
      const moved = cur.moved || Math.hypot(ev.clientX - start.current.x, ev.clientY - start.current.y) > 6;
      const next = { ...cur, x: ev.clientX, y: ev.clientY, moved, ...locate(ev.clientX, ev.clientY, cur.id) };
      dragRef.current = next;
      setDrag(next);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      release();
      const cur = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (cur?.moved) drop(cur);
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      release();
      dragRef.current = null;
      setDrag(null);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', cancel);
  };

  const drop = (d: Drag) => {
    const pr = pitchRef.current!.getBoundingClientRect();
    const p = { x: ((d.x - pr.left) / pr.width) * 100, y: ((d.y - pr.top) / pr.height) * 100 };
    if (d.from === 'pitch') {
      if (d.over === 'pitch' && d.target) mutate((x) => swapOnPitch(x, mi, d.id, d.target));
      else if (d.over === 'pitch') {
        if (match.gk === d.id) return; // GK는 골문 앞에 둔다(다른 말과 바꾸는 것만 가능)
        mutate((x) => movePos(x, mi, d.id, p));
      } else if (d.over === 'bench') mutate((x) => sendToBench(x, mi, d.id));
      return;
    }
    if (d.over !== 'pitch') return;
    if (d.target) {
      const outName = shortName(findAttendee(day, d.target)!);
      const inName = shortName(findAttendee(day, d.id)!);
      mutate((x) => substitute(x, mi, d.id, d.target));
      // 경기 전 라인업 변경이 기본이고, 경기 중에 바꾼 것이면 한 번 눌러 교체로 남긴다
      toast(`${outName} 자리에 ${inName}`, {
        action: '경기 중 교체로 기록',
        onAction: () => {
          mutate((x) => void recordSub(x, mi, d.target, d.id));
          toast(`교체: ${outName} → ${inName} · 둘 다 출전으로 기록`);
        },
      });
      return;
    }
    if (match.field.length >= size) {
      toast(`필드 ${size}명이 모두 찼습니다. 바꿀 선수 위에 놓으면 바뀝니다`, { tone: 'warn' });
      return;
    }
    mutate((x) => void addToFieldAt(x, mi, d.id, p));
  };

  const dragged = drag?.moved ? findAttendee(day, drag.id) : undefined;

  return (
    <section class="card ground">
      <div class="g-head">
        <div class="g-title">{mi + 1}경기</div>
        <button class="btn sm" onClick={() => formationFlow(mi)}>
          {match.formation || '포메이션'}
          <i class="caret" />
        </button>
        <button class="btn sm" disabled={mi === 0} onClick={() => copyPrevFlow(mi)}>
          이전 경기 배치
        </button>
        <button class="btn sm" onClick={() => subFlow(mi)} data-role="sub">
          교체
        </button>
        <span class="sp" />
        <button class="btn sm soft" onClick={onShow}>
          보여주기
        </button>
      </div>
      <div class="g-refs">
        <span>
          주심 <b>{refs.main}</b>
        </span>
        <span>
          부심 <b>{refs.ars}</b>
        </span>
        <span class="sp" />
        <span>
          필드 <b class={match.field.length === size ? '' : 'warn'}>{match.field.length}/{size}</b>
        </span>
        {match.confirmed && <span class="tag ok">확정</span>}
      </div>
      <Pitch
        day={day}
        mi={mi}
        innerRef={pitchRef}
        dragging={drag?.moved ? drag.id : undefined}
        target={drag?.moved ? drag.target : undefined}
        onTokenDown={(id, e) => begin(id, 'pitch', e)}
      >
        {match.field.length === 0 && !match.gk && (
          <div class="pitch-empty">
            표에서 {mi + 1}경기 칸을 눌러 뛸 선수를 고르거나
            <br />
            아래 대기 선수를 이곳으로 끌어 오세요
          </div>
        )}
      </Pitch>
      <div class={`bench ${drag?.moved && drag.from === 'pitch' && drag.over === 'bench' ? 'over' : ''}`} ref={benchRef}>
        <div class="bench-k">
          대기
          <b>{rest.length}명</b>
        </div>
        <div class="bench-list">
          {rest.length === 0 && <span class="bench-empty">대기 선수 없음</span>}
          {rest.map((id) => {
            const a = findAttendee(day, id)!;
            return (
              <div
                key={id}
                class={`chip ${drag?.moved && drag.id === id ? 'dragging' : ''} ${subOut(match, id) ? 'off' : ''}`}
                data-id={id}
                onPointerDown={(e) => begin(id, 'bench', e)}
              >
                {shortName(a)}
                <i>{fieldCount(day, id, mi)}</i>
              </div>
            );
          })}
        </div>
      </div>
      {dragged && drag && (
        <div class="tok ghost" style={{ left: `${drag.x}px`, top: `${drag.y}px` }}>
          <Token
            name={shortName(dragged)}
            no={jerseyNo(roster, dragged)}
            gk={match.gk === drag.id}
            cls={drag.from === 'bench' ? 'bench' : ''}
          />
        </div>
      )}
    </section>
  );
}
