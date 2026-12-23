// 스코어 입력 창. 득점 수만큼 득점자·도움 줄이 생기고, 확정하면 그 경기가 잠긴다.
import { nameOf } from '../model/names';
import { NONE, NO_ASSIST, OWN_GOAL } from '../model/types';
import { useStore, current } from '../store/store';
import { assistFlow, confirmMatch, scoreFlow, scorerFlow } from './actions';
import { Overlay } from './host';

const NUMS = Array.from({ length: 11 }, (_, i) => i);

function Pad({ value, side, mi, locked }: { value: number; side: 'gt' | 'opp'; mi: number; locked: boolean }) {
  return (
    <div class="pad">
      {NUMS.map((n) => (
        <button key={n} class={n === value ? 'on' : ''} disabled={locked && n !== value} onClick={() => scoreFlow(mi, side, n)} data-pad={`${side}-${n}`}>
          {n}
        </button>
      ))}
    </div>
  );
}

export function ScoreDialog({ mi, onClose }: { mi: number; onClose: () => void }) {
  useStore();
  const day = current();
  const m = day.matches[mi];
  const locked = m.confirmed;
  return (
    <Overlay>
      <div class={`dlg sd ${m.goals.length > 8 ? 'dense' : ''}`} role="dialog" aria-label="스코어 입력">
        <div class="dlg-head">
          <div class="dlg-title">
            <b>{mi + 1}경기</b> 스코어
            {locked && <span class="tag ok big">확정</span>}
          </div>
          <span class="sp" />
          <div class="sd-score">
            <small>GT FC</small>
            {m.gt} : {m.opp}
            <small>{day.opponent || '상대 팀'}</small>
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
              <Pad value={m.gt} side="gt" mi={mi} locked={locked} />
            </div>
            <div>
              <div class="sd-k">상대 득점</div>
              <Pad value={m.opp} side="opp" mi={mi} locked={locked} />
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
                      <button class={`sel-btn ${g.scorer === NONE ? 'unset' : ''}`} disabled={locked} onClick={() => scorerFlow(mi, i)} data-scorer={i + 1}>
                        {nameOf(day, g.scorer)}
                        <i class="caret" />
                      </button>
                      <button
                        class={`sel-btn ${!og && g.assist === NONE ? 'unset' : ''} ${g.assist === NO_ASSIST ? 'muted' : ''}`}
                        disabled={og || locked}
                        onClick={() => assistFlow(mi, i)}
                        data-assist={i + 1}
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
          <span class="note">
            {locked
              ? '확정된 경기입니다. 고치려면 "확정 풀기"를 눌러 주세요.'
              : '입력하는 즉시 저장됩니다. 확정하면 이 경기의 라인업과 기록이 잠기고, 다시 누르면 수정할 수 있습니다.'}
          </span>
          <button class="btn" onClick={onClose}>
            닫기
          </button>
          <button class={`btn ${locked ? '' : 'confirm'}`} onClick={() => confirmMatch(mi, !locked)} data-role="confirm-match">
            {locked ? '확정 풀기' : '확정'}
          </button>
        </div>
      </div>
    </Overlay>
  );
}
