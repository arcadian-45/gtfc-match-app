import { nameOf } from '../model/names';
import { NONE, NO_ASSIST, OWN_GOAL, type MatchDay } from '../model/types';

interface Props {
  day: MatchDay;
  mi: number;
  onClose: () => void;
}

const NUMS = Array.from({ length: 11 }, (_, i) => i);

function Pad({ value }: { value: number }) {
  return (
    <div class="pad">
      {NUMS.map((n) => (
        <button key={n} class={n === value ? 'on' : ''}>
          {n}
        </button>
      ))}
    </div>
  );
}

export function ScoreDialog({ day, mi, onClose }: Props) {
  const m = day.matches[mi];
  return (
    <div class="overlay">
      <div class="dlg sd">
        <div class="dlg-head">
          <div class="dlg-title">
            <b>{mi + 1}경기</b> 스코어
          </div>
          <span class="sp" />
          <div class="sd-score">
            <small>GT FC</small>
            {m.gt} : {m.opp}
            <small>{day.opponent}</small>
          </div>
          <span class="sp" />
          <button class="btn" onClick={onClose}>
            닫기
          </button>
        </div>
        <div class="sd-body">
          <div class="sd-left">
            <div>
              <div class="sd-k">GT 득점</div>
              <Pad value={m.gt} />
            </div>
            <div>
              <div class="sd-k">상대 득점</div>
              <Pad value={m.opp} />
            </div>
          </div>
          <div class="sd-right">
            {m.goals.length === 0 ? (
              <div class="sd-empty">GT 득점을 고르면 그 수만큼 득점자 줄이 생깁니다</div>
            ) : (
              <>
                <div class="g-cols">
                  <span />
                  <span>득점자</span>
                  <span>도움</span>
                </div>
                {m.goals.map((g, i) => {
                  const og = g.scorer === OWN_GOAL;
                  return (
                    <div key={i} class="g-row">
                      <span class="gi">{i + 1}골</span>
                      <button class={`sel-btn ${g.scorer === NONE ? 'unset' : ''}`}>
                        {nameOf(day, g.scorer)}
                        <i class="caret" />
                      </button>
                      <button
                        class={`sel-btn ${!og && g.assist === NONE ? 'unset' : ''} ${g.assist === NO_ASSIST ? 'muted' : ''}`}
                        disabled={og}
                      >
                        {og ? '-' : nameOf(day, g.assist)}
                        <i class="caret" />
                      </button>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </div>
        <div class="dlg-foot">
          <span class="note">입력하는 즉시 저장됩니다. 확정하면 이 경기의 라인업과 기록이 잠기고, 다시 누르면 수정할 수 있습니다.</span>
          <button class="btn" onClick={onClose}>
            닫기
          </button>
          <button class="btn confirm">{m.confirmed ? '확정 풀기' : '확정'}</button>
        </div>
      </div>
    </div>
  );
}
