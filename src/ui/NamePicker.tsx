import { useState } from 'preact/hooks';
import type { Kind, MatchDay } from '../model/types';

export interface Roster {
  members: string[];
  regulars: string[];
}

interface Props {
  day: MatchDay;
  roster: Roster;
  initialTab?: Kind;
  confirming?: { kind: Kind; name: string } | null;
  onClose: () => void;
}

const collator = new Intl.Collator('ko', { numeric: true });

export function NamePicker({ day, roster, initialTab = 'member', confirming = null, onClose }: Props) {
  const [tab, setTab] = useState<Kind>(initialTab);
  const [ask, setAsk] = useState(confirming);
  const no = day.attendees.length + 1;
  const used = (kind: Kind) => new Set(day.attendees.filter((a) => a.kind === kind).map((a) => a.name));
  const members = roster.members.filter((x) => !used('member').has(x)).sort(collator.compare);
  const regulars = roster.regulars.filter((x) => !used('regular').has(x)).sort(collator.compare);
  const guests = Array.from({ length: 10 }, (_, i) => `용병${i + 1}`).filter((x) => !used('guest').has(x));
  const list = tab === 'member' ? members : tab === 'regular' ? regulars : guests;
  const rows = Math.max(5, Math.ceil(list.length / 6));

  return (
    <div class="overlay">
      <div class="dlg np">
        <div class="dlg-head">
          <div class="dlg-title">
            <b>{no}번</b> 이름 선택
          </div>
          <div class="seg">
            <button class={tab === 'member' ? 'on' : ''} onClick={() => setTab('member')}>
              회원 <span>{members.length}</span>
            </button>
            <button class={tab === 'regular' ? 'on' : ''} onClick={() => setTab('regular')}>
              자주 오는 용병 <span>{regulars.length}</span>
            </button>
            <button class={tab === 'guest' ? 'on' : ''} onClick={() => setTab('guest')}>
              새 용병 <span>{guests.length}</span>
            </button>
          </div>
          <span class="sp" />
          <span class="np-hint">본인 이름을 눌러 주세요</span>
          <button class="btn" onClick={onClose}>
            닫기
          </button>
        </div>
        <div class="np-grid" style={{ gridTemplateRows: `repeat(${rows}, minmax(48px, 1fr))` }}>
          {list.map((name) => (
            <button key={name} onClick={() => setAsk({ kind: tab, name })}>
              {name}
              {tab === 'regular' && <small>(용병)</small>}
            </button>
          ))}
        </div>
      </div>
      {ask && (
        <div class="overlay">
          <div class="dlg cf">
            <div class="cf-q">
              <b>
                {no}번 {ask.name}
                {ask.kind === 'regular' ? '(용병)' : ''}
              </b>
              ,<br />
              맞습니까?
            </div>
            <div class="cf-btns">
              <button class="btn" onClick={() => setAsk(null)}>
                아니오
              </button>
              <button class="btn primary" onClick={onClose}>
                맞습니다
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
