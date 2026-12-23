// 선수 이름을 눌렀을 때: 상태(정상·늦참·조퇴), 순번 이동, 이름 변경, 삭제.
import { fieldCount, gkCount } from '../model/lineup';
import { findAttendee, label } from '../model/names';
import { current, useStore } from '../store/store';
import { deleteAttendeeFlow, moveAttendeeFlow, realNameFlow, statusFlow } from './actions';
import { Overlay } from './host';

export function PlayerMenu({ id, onClose, onRename }: { id: string; onClose: () => void; onRename: (id: string) => void }) {
  useStore();
  const day = current();
  const a = findAttendee(day, id);
  if (!a) return null;
  const no = day.attendees.indexOf(a) + 1;
  const st = a.status;
  const kind = a.kind === 'member' ? '회원' : a.kind === 'regular' ? '자주 오는 용병' : '새 용병';
  return (
    <Overlay onClose={onClose}>
      <div class="dlg pm" role="dialog" aria-label="선수 메뉴">
        <div class="dlg-head">
          <div class="dlg-title">
            <b>{no}번</b> {label(a)}
          </div>
          <span class="pm-meta">
            {kind} · 필드 {fieldCount(day, id)}경기{gkCount(day, id) > 0 ? ` · GK ${gkCount(day, id)}경기` : ''}
          </span>
          <span class="sp" />
          <button class="btn" onClick={onClose}>
            닫기
          </button>
        </div>
        <div class="pm-body">
          <div class="pm-k">상태</div>
          <div class="pm-status">
            <button class={`btn ${st.type === 'normal' ? 'on' : ''}`} onClick={() => statusFlow(id, 'normal')} data-status="normal">
              정상
            </button>
            <button class={`btn ${st.type === 'late' ? 'on warn' : ''}`} onClick={() => statusFlow(id, 'late')} data-status="late">
              늦참{st.type === 'late' ? ` · ${st.from}경기부터` : ''}
            </button>
            <button class={`btn ${st.type === 'early' ? 'on warn' : ''}`} onClick={() => statusFlow(id, 'early')} data-status="early">
              조퇴{st.type === 'early' ? ` · ${st.from}경기부터` : ''}
            </button>
          </div>
          <div class="pm-k">운영진 메뉴</div>
          <div class="pm-actions">
            <button class="btn" onClick={() => moveAttendeeFlow(id)} data-role="move">
              순번 이동
            </button>
            <button class="btn" onClick={() => onRename(id)} data-role="rename">
              이름 변경
            </button>
            {a.kind === 'guest' && (
              <button class="btn" onClick={() => realNameFlow(id)} data-role="realname">
                실명 입력
              </button>
            )}
            <button
              class="btn danger-soft"
              onClick={async () => {
                if (await deleteAttendeeFlow(id)) onClose();
              }}
              data-role="delete"
            >
              삭제
            </button>
          </div>
        </div>
      </div>
    </Overlay>
  );
}
