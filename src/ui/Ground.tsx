import { findAttendee, nameOf, shortName } from '../model/names';
import { restingIds } from '../model/lineup';
import { NONE, type MatchDay } from '../model/types';
import { Pitch } from './Pitch';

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

export function Ground({ day, mi, onShow }: Props) {
  const match = day.matches[mi];
  const rest = restingIds(day, mi);
  const refs = refSummary(day, mi);
  return (
    <section class="card ground">
      <div class="g-head">
        <div class="g-title">{mi + 1}경기</div>
        <button class="btn sm">
          {match.formation}
          <i class="caret" />
        </button>
        <button class="btn sm" disabled={mi === 0}>
          이전 경기 배치
        </button>
        <span class="sp" />
        <button class="btn sm outline" onClick={onShow}>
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
      </div>
      <Pitch day={day} mi={mi} />
      <div class="bench">
        <div class="bench-k">
          대기
          <b>{rest.length}명</b>
        </div>
        <div class="bench-list">
          {rest.length === 0 && <span class="bench-empty">대기 선수 없음</span>}
          {rest.map((id) => {
            const a = findAttendee(day, id)!;
            return (
              <div key={id} class="chip">
                {shortName(a)}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
