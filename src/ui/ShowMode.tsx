// 보여주기: 편집을 잠그고 그라운드를 가로로 눕혀 전체 화면에 크게 보여준다.
import { restingIds } from '../model/lineup';
import { findAttendee, nameOf, shortName } from '../model/names';
import type { MatchDay } from '../model/types';
import { refSummary } from './Ground';
import { Pitch } from './Pitch';

export function ShowMode({ day, mi, onClose }: { day: MatchDay; mi: number; onClose: () => void }) {
  const m = day.matches[mi];
  const rest = restingIds(day, mi);
  const refs = refSummary(day, mi);
  return (
    <div class="show" role="dialog" aria-label="보여주기">
      <div class="show-top">
        <span class="m">{mi + 1}경기</span>
        <span class="i">
          <em>GK</em>
          {nameOf(day, m.gk, '없음')}
        </span>
        <span class="i">
          <em>주심</em>
          {refs.main}
        </span>
        <span class="i">
          <em>부심</em>
          {refs.ars}
        </span>
        <span class="sp" />
        <button class="btn" onClick={onClose}>
          닫기
        </button>
      </div>
      <Pitch day={day} mi={mi} landscape />
      <div class={`show-side ${rest.length > 12 ? 'dense' : ''} ${rest.length > 16 ? 'two' : ''}`}>
        <h3>대기 {rest.length}명</h3>
        <div class="names">
          {rest.map((id) => (
            <div key={id}>{shortName(findAttendee(day, id)!)}</div>
          ))}
        </div>
      </div>
    </div>
  );
}
