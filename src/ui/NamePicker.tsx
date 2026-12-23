// 이름 선택 창. 30명을 6열 5행으로 스크롤 없이 보여주고, 용병은 위쪽 버튼으로 전환한다.
import { useState } from 'preact/hooks';
import { GUEST_NAMES, type Kind, type MatchDay, type Roster } from '../model/types';
import { Overlay } from './host';

interface Props {
  day: MatchDay;
  roster: Roster;
  title: string;
  onChoose: (kind: Kind, name: string) => void;
  onClose: () => void;
}

const collator = new Intl.Collator('ko', { numeric: true });

export function availableNames(day: MatchDay, roster: Roster): Record<Kind, string[]> {
  const used = (kind: Kind) => new Set(day.attendees.filter((a) => a.kind === kind).map((a) => a.name));
  return {
    member: roster.members.filter((x) => !used('member').has(x)).sort(collator.compare),
    regular: roster.regulars.filter((x) => !used('regular').has(x)).sort(collator.compare),
    guest: GUEST_NAMES.filter((x) => !used('guest').has(x)),
  };
}

export function NamePicker({ day, roster, title, onChoose, onClose }: Props) {
  const names = availableNames(day, roster);
  // 명단이 비어 있으면 바로 새 용병을 보여준다(명단 없이도 쓸 수 있게)
  const first: Kind = names.member.length ? 'member' : names.regular.length ? 'regular' : 'guest';
  const [tab, setTab] = useState<Kind>(first);
  const list = names[tab];
  const rows = Math.max(5, Math.ceil(list.length / 6));
  const empty: Record<Kind, string> = {
    member: roster.members.length ? '회원이 모두 출석했습니다' : '회원 명단이 비어 있습니다. 관리 → 명단 불러오기로 넣을 수 있습니다',
    regular: roster.regulars.length ? '자주 오는 용병이 모두 출석했습니다' : '자주 오는 용병 명단이 비어 있습니다',
    guest: '용병1~용병10을 모두 썼습니다',
  };
  const Tab = ({ k, label }: { k: Kind; label: string }) => (
    <button class={tab === k ? 'on' : ''} onClick={() => setTab(k)} data-tab={k}>
      {label} <span>{names[k].length}</span>
    </button>
  );
  return (
    <Overlay>
      <div class="dlg np" role="dialog" aria-label="이름 선택">
        <div class="dlg-head">
          <div class="dlg-title">{title}</div>
          <div class="seg">
            <Tab k="member" label="회원" />
            <Tab k="regular" label="자주 오는 용병" />
            <Tab k="guest" label="새 용병" />
          </div>
          <span class="sp" />
          <span class="np-hint">본인 이름을 눌러 주세요</span>
          <button class="btn" onClick={onClose}>
            닫기
          </button>
        </div>
        {list.length === 0 ? (
          <div class="np-empty">{empty[tab]}</div>
        ) : (
          <div class="np-grid" style={{ gridTemplateRows: `repeat(${rows}, minmax(48px, 1fr))` }}>
            {list.map((name) => (
              <button key={name} class={name.length > 5 ? 'long' : ''} onClick={() => onChoose(tab, name)} data-name={name}>
                {name}
                {tab === 'regular' && <small>(용병)</small>}
              </button>
            ))}
          </div>
        )}
      </div>
    </Overlay>
  );
}
