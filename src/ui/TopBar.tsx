import { totals } from '../model/names';
import type { MatchDay } from '../model/types';

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dow = DOW[new Date(y, m - 1, d).getDay()];
  return `${m}월 ${d}일 (${dow})`;
}

function Field({ k, v }: { k: string; v: string }) {
  return (
    <button class="tb-field">
      <span class="k">{k}</span>
      <span class="v">
        {v}
        <i class="caret" />
      </span>
    </button>
  );
}

export function TopBar({ day }: { day: MatchDay }) {
  const t = totals(day);
  return (
    <header class="topbar">
      <div class="brand">GT FC</div>
      <Field k="날짜" v={fmtDate(day.date)} />
      <Field k="시간" v={day.time} />
      <Field k="경기장" v={day.venue} />
      <Field k="상대 팀" v={day.opponent || '선택'} />
      <Field k="경기 수" v={`${day.matchCount}경기`} />
      <div class="tb-score">
        <span class="team">GT FC</span>
        <span class="num">
          {t.gt}
          <i>:</i>
          {t.opp}
        </span>
        <span class="team">{day.opponent || '상대 팀'}</span>
      </div>
      <button class="btn sm">되돌리기</button>
      <button class="btn sm">관리</button>
    </header>
  );
}
