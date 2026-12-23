import { useState } from 'preact/hooks';
import { demoDay, DEMO_ROSTER } from '../model/demo';
import { Ground } from './Ground';
import { LineupTable } from './LineupTable';
import { NamePicker } from './NamePicker';
import { ScoreDialog } from './ScoreDialog';
import { ShowMode } from './ShowMode';
import { TopBar } from './TopBar';

type Modal = null | { type: 'picker'; confirm?: boolean } | { type: 'score'; mi: number } | { type: 'show' };

const q = new URLSearchParams(location.search);

function initialModal(): Modal {
  const open = q.get('open');
  if (open === 'picker') return { type: 'picker' };
  if (open === 'confirm') return { type: 'picker', confirm: true };
  if (open === 'score') return { type: 'score', mi: 2 };
  if (open === 'show') return { type: 'show' };
  return null;
}

export function App() {
  const [day] = useState(() => demoDay(Number(q.get('demo')) || 16));
  const [sel, setSel] = useState(2);
  const [modal, setModal] = useState<Modal>(initialModal);
  const close = () => setModal(null);

  return (
    <>
      <div class="app">
        <TopBar day={day} />
        <main class="main">
          <Ground day={day} mi={sel} onShow={() => setModal({ type: 'show' })} />
          <LineupTable
            day={day}
            sel={sel}
            onSelect={setSel}
            onPick={() => setModal({ type: 'picker' })}
            onScore={(mi) => setModal({ type: 'score', mi })}
          />
        </main>
      </div>
      {modal?.type === 'picker' && (
        <NamePicker
          day={day}
          roster={DEMO_ROSTER}
          confirming={modal.confirm ? { kind: 'member', name: '선수23' } : null}
          onClose={close}
        />
      )}
      {modal?.type === 'score' && <ScoreDialog day={day} mi={modal.mi} onClose={close} />}
      {modal?.type === 'show' && <ShowMode day={day} mi={sel} onClose={close} />}
      <div class="rotate">
        태블릿을 가로로 돌려 주세요
        <small>이 앱은 가로 화면 전용입니다</small>
      </div>
    </>
  );
}
