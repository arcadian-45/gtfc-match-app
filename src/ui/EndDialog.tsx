// 경기 종료: 빠진 항목을 알려주고 결과 파일 저장·공유·결과 화면으로 안내한다.
import { nextRev } from '../model/csv';
import { fieldSize } from '../model/lineup';
import { NONE, OWN_GOAL, type MatchDay } from '../model/types';
import { current, useStore } from '../store/store';
import { canShareFiles, saveResultFlow } from './actions';
import { Overlay } from './host';

export interface Missing {
  text: string;
  level: 'warn' | 'info';
}

/** 빠진 항목 점검. warn은 기록이 비는 것, info는 참고 사항. */
export function checkMissing(d: MatchDay): Missing[] {
  const out: Missing[] = [];
  if (d.attendees.length === 0) out.push({ text: '출석한 사람이 없습니다', level: 'warn' });
  if (!d.opponent) out.push({ text: '상대 팀을 고르지 않았습니다', level: 'warn' });
  const open: number[] = [];
  for (let i = 0; i < d.matchCount; i++) {
    const m = d.matches[i];
    const no = i + 1;
    if (!m.confirmed) open.push(no);
    const scorers = m.goals.filter((g) => g.scorer === NONE).length;
    const assists = m.goals.filter((g) => g.scorer !== NONE && g.scorer !== OWN_GOAL && g.assist === NONE).length;
    if (scorers) out.push({ text: `${no}경기: 득점자 미지정 ${scorers}골`, level: 'warn' });
    if (assists) out.push({ text: `${no}경기: 도움 미지정 ${assists}골`, level: 'warn' });
    if (d.attendees.length > 0 && m.field.length !== fieldSize(d)) out.push({ text: `${no}경기: 필드 ${m.field.length}명`, level: 'info' });
    if (d.attendees.length > 0 && !m.gk) out.push({ text: `${no}경기: GK 없음`, level: 'info' });
  }
  if (open.length) out.unshift({ text: `확정하지 않은 경기: ${open.map((n) => `${n}경기`).join(', ')}`, level: 'warn' });
  return out;
}

export function EndDialog({ onClose, onResult }: { onClose: () => void; onResult: () => void }) {
  useStore();
  const d = current();
  const missing = checkMissing(d);
  const rev = nextRev(d);
  const saved = d.savedRev > 0;
  const changed = saved && rev !== d.savedRev;
  const share = canShareFiles();
  return (
    <Overlay>
      <div class="dlg ed" role="dialog" aria-label="경기 종료">
        <div class="dlg-head">
          <div class="dlg-title">경기 종료</div>
          <span class="pm-meta">
            고유번호 <b>{d.id}</b> · 수정 {rev}차
          </span>
          <span class="sp" />
          <button class="btn" onClick={onClose}>
            닫기
          </button>
        </div>
        <div class="ed-body">
          <div class="ed-col">
            <div class="pm-k">빠진 항목 {missing.length > 0 && <b class="warn">{missing.length}</b>}</div>
            {missing.length === 0 ? (
              <div class="ed-ok">빠진 항목이 없습니다</div>
            ) : (
              <ul class="ed-list">
                {missing.map((x, i) => (
                  <li key={i} class={x.level}>
                    {x.text}
                  </li>
                ))}
              </ul>
            )}
            <div class="ed-note">빠진 항목이 있어도 저장할 수 있습니다. 고친 뒤 다시 저장하면 고유번호는 그대로이고 수정 차수만 올라갑니다.</div>
          </div>
          <div class="ed-col">
            <div class="pm-k">결과 전달</div>
            <div class={`ed-state ${saved && !changed ? 'ok' : 'warn'}`}>
              {!saved ? '결과 파일을 아직 저장하지 않았습니다' : changed ? `저장한 뒤 내용이 바뀌었습니다 (저장본: 수정 ${d.savedRev}차)` : `결과 파일 저장됨 (수정 ${d.savedRev}차)`}
            </div>
            <button class="btn primary xl" onClick={() => saveResultFlow('save')} data-role="save-result">
              결과 파일 저장
            </button>
            {share && (
              <button class="btn xl" onClick={() => saveResultFlow('share')} data-role="share-result">
                공유 (카카오톡 · 퀵쉐어)
              </button>
            )}
            <button class="btn xl" onClick={onResult} data-role="result-screen">
              결과 화면 (파일을 못 보낼 때 사진 찍기용)
            </button>
            <div class="ed-note">결과 파일은 인터넷 없이 태블릿에 저장됩니다(CSV 1개).{!share && ' 이 브라우저는 공유 기능을 지원하지 않아 저장만 할 수 있습니다.'}</div>
          </div>
        </div>
      </div>
    </Overlay>
  );
}
