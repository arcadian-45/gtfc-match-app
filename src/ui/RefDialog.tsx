// 심판·GK 창: 주심, 부심1, 부심2, GK를 한 곳에서 지정한다.
import { setGk, setGkAll, setRef } from '../model/day';
import { isAvailable } from '../model/lineup';
import { findAttendee, nameOf, shortName } from '../model/names';
import { NONE, OPP } from '../model/types';
import { current, mutate, useStore } from '../store/store';
import { peopleGroups } from './actions';
import { Overlay, pick, toast, type OptionGroup } from './host';

const REF_LABELS = ['주심', '부심1', '부심2'] as const;
const AUTO = '@auto';

export function RefDialog({ mi, onClose }: { mi: number; onClose: () => void }) {
  useStore();
  const day = current();
  const m = day.matches[mi];
  const locked = m.confirmed;

  const pickRef = async (slot: 0 | 1 | 2) => {
    const groups: OptionGroup[] = [
      { options: [{ value: NONE, label: '없음' }, { value: OPP, label: '상대 팀' }] },
      ...peopleGroups(day, mi, true).slice(0, 2),
    ];
    const v = await pick({ title: `${mi + 1}경기 ${REF_LABELS[slot]}`, value: m.refs[slot], groups, cols: 6 });
    if (v === undefined) return;
    mutate((x) => setRef(x, mi, slot, v));
  };

  const pickGk = async () => {
    const groups: OptionGroup[] = [{ options: [{ value: AUTO, label: '지정 안 함', sub: '자동 분배가 제안' }] }, ...peopleGroups(day, mi, true).slice(0, 2)];
    const v = await pick({ title: `${mi + 1}경기 GK`, value: m.gkManual ? m.gk : AUTO, groups, cols: 6 });
    if (v === undefined) return;
    mutate((x) => setGk(x, mi, v === AUTO ? '' : v));
  };

  const gkAll = () => {
    const a = findAttendee(day, m.gk);
    if (!a) return;
    mutate((x) => setGkAll(x, m.gk));
    const skipped = Array.from({ length: day.matchCount }, (_, i) => i).filter((i) => day.matches[i].confirmed || !isAvailable(a, i + 1)).length;
    toast(`${shortName(a)}: 전 경기 GK${skipped ? ` (확정·불참 ${skipped}경기 제외)` : ''} · 필드 분배에서 빠집니다`);
  };

  return (
    <Overlay onClose={onClose}>
      <div class="dlg rd" role="dialog" aria-label="심판·GK">
        <div class="dlg-head">
          <div class="dlg-title">
            <b>{mi + 1}경기</b> 심판 · GK
            {locked && <span class="tag ok big">확정</span>}
          </div>
          <span class="sp" />
          <button class="btn" onClick={onClose}>
            닫기
          </button>
        </div>
        <div class="rd-body">
          {REF_LABELS.map((lab, i) => (
            <div class="rd-row" key={lab}>
              <span class="rd-k">{lab}</span>
              <button class={`sel-btn ${m.refs[i] === NONE ? 'muted' : ''}`} disabled={locked} onClick={() => pickRef(i as 0 | 1 | 2)} data-ref={i}>
                {nameOf(day, m.refs[i], '없음')}
                <i class="caret" />
              </button>
            </div>
          ))}
          <div class="rd-row gk">
            <span class="rd-k">GK</span>
            <button class={`sel-btn ${m.gk ? '' : 'unset'}`} disabled={locked} onClick={pickGk} data-role="gk">
              {m.gk ? nameOf(day, m.gk) : '없음'}
              {m.gk && !m.gkManual && <small>자동 제안</small>}
              <i class="caret" />
            </button>
            <button class="btn" disabled={locked || !m.gk} onClick={gkAll} data-role="gk-all">
              전 경기 GK로
            </button>
          </div>
          <div class="rd-note">
            {locked
              ? '확정된 경기입니다. 스코어 칸에서 확정을 풀면 고칠 수 있습니다.'
              : '목록에는 이 경기에 쉬는 선수가 먼저 나옵니다. 한 명이 전 경기 GK를 맡으면 필드 분배에서 빠집니다.'}
          </div>
        </div>
      </div>
    </Overlay>
  );
}
