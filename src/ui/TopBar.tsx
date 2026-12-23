// 맨 위 한 줄: 날짜, 시간, 경기장, 상대 팀, 경기 수, 합계 스코어, 되돌리기, 관리.
import { useState } from 'preact/hooks';
import { todayIso } from '../model/day';
import { totals } from '../model/names';
import { DEFAULT_TEAM_SIZE, type MatchDay } from '../model/types';
import { canUndo, mutate, undo, useStore } from '../store/store';
import { matchCountFlow, opponentFlow, timeFlow, venueFlow } from './actions';
import { openLayer, Overlay, toast } from './host';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n: number) => String(n).padStart(2, '0');

export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = DOW[new Date(y, m - 1, d).getDay()];
  return `${m}월 ${d}일 (${dow})`;
}

function Calendar({ value, close }: { value: string; close: (v?: string) => void }) {
  const [y0, m0] = value.split('-').map(Number);
  const [ym, setYm] = useState({ y: y0, m: m0 });
  const first = new Date(ym.y, ym.m - 1, 1).getDay();
  const days = new Date(ym.y, ym.m, 0).getDate();
  const today = todayIso();
  const shift = (k: number) => {
    const d = new Date(ym.y, ym.m - 1 + k, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() + 1 });
  };
  const cells: (number | null)[] = [...Array<null>(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  return (
    <Overlay onClose={() => close()}>
      <div class="dlg cal" role="dialog" aria-label="날짜">
        <div class="dlg-head">
          <button class="btn" onClick={() => shift(-1)} aria-label="이전 달">
            ‹
          </button>
          <div class="dlg-title cal-ym">
            {ym.y}년 {ym.m}월
          </div>
          <button class="btn" onClick={() => shift(1)} aria-label="다음 달">
            ›
          </button>
          <span class="sp" />
          <button class="btn soft" onClick={() => close(today)}>
            오늘
          </button>
          <button class="btn" onClick={() => close()}>
            닫기
          </button>
        </div>
        <div class="cal-grid">
          {DOW.map((d) => (
            <div key={d} class="cal-dow">
              {d}
            </div>
          ))}
          {cells.map((d, i) => {
            if (d === null) return <span key={`e${i}`} />;
            const iso = `${ym.y}-${pad(ym.m)}-${pad(d)}`;
            return (
              <button key={iso} class={`${iso === value ? 'on' : ''} ${iso === today ? 'today' : ''}`} onClick={() => close(iso)}>
                {d}
              </button>
            );
          })}
        </div>
      </div>
    </Overlay>
  );
}

async function dateFlow(d: MatchDay): Promise<void> {
  const v = await openLayer<string>((close) => <Calendar value={d.date} close={close} />);
  if (v && v !== d.date) mutate((x) => void (x.date = v));
}

function Field({ k, v, onClick, warn, role }: { k: string; v: string; onClick: () => void; warn?: boolean; role: string }) {
  return (
    <button class={`tb-field ${warn ? 'warn' : ''}`} onClick={onClick} data-role={role}>
      <span class="k">{k}</span>
      <span class="v">
        <span class="vt">{v}</span>
        <i class="caret" />
      </span>
    </button>
  );
}

export function TopBar({ day, onAdmin }: { day: MatchDay; onAdmin: () => void }) {
  const s = useStore();
  const t = totals(day);
  return (
    <header class="topbar">
      <div class="brand">GT FC</div>
      <Field k="날짜" v={fmtDate(day.date)} onClick={() => dateFlow(day)} role="date" />
      <Field k="시간" v={day.time} onClick={timeFlow} role="time" />
      <Field k="경기장" v={day.venue} onClick={venueFlow} role="venue" />
      <Field k="상대 팀" v={day.opponent || '선택'} onClick={opponentFlow} warn={!day.opponent} role="opponent" />
      <Field
        k={day.teamSize === DEFAULT_TEAM_SIZE ? '경기 수' : `${day.teamSize}대${day.teamSize}`}
        v={`${day.matchCount}경기`}
        onClick={matchCountFlow}
        warn={day.teamSize !== DEFAULT_TEAM_SIZE}
        role="count"
      />
      <div class="tb-score">
        <span class="team">GT FC</span>
        <span class="num" data-role="total">
          {t.gt}
          <i>:</i>
          {t.opp}
        </span>
        <span class="team">{day.opponent || '상대 팀'}</span>
      </div>
      {s.pwa.updateReady && (
        <button class="btn sm soft" onClick={onAdmin}>
          새 버전
        </button>
      )}
      <button
        class="btn sm"
        disabled={!canUndo()}
        onClick={() => {
          if (undo()) toast('직전 동작을 되돌렸습니다');
        }}
        data-role="undo"
      >
        되돌리기
      </button>
      <button class="btn sm" onClick={onAdmin} data-role="admin">
        관리
      </button>
    </header>
  );
}
