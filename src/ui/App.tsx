import { useEffect, useRef, useState } from 'preact/hooks';
import { exported, rosterSize } from '../model/csv';
import { isBlank, todayIso } from '../model/day';
import { findAttendee, label } from '../model/names';
import type { Kind } from '../model/types';
import { BUILD_ID } from '../platform';
import { current, getState, mutate, setView, useStore } from '../store/store';
import { watchPending } from '../upload';
import { importRosterFlow, newDayFlow, registerFlow, renameTo } from './actions';
import { Admin } from './Admin';
import { EndDialog } from './EndDialog';
import { Ground } from './Ground';
import { clearToast, confirmBox, Host, toast } from './host';
import { LineupTable } from './LineupTable';
import { NamePicker } from './NamePicker';
import { PlayerMenu } from './PlayerMenu';
import { RefDialog } from './RefDialog';
import { ResultScreen } from './ResultScreen';
import { ScoreDialog } from './ScoreDialog';
import { ShowMode } from './ShowMode';
import { fmtDate, TopBar } from './TopBar';

type Dialog =
  | null
  | { type: 'pick' }
  | { type: 'rename'; id: string }
  | { type: 'score'; mi: number }
  | { type: 'refs'; mi: number }
  | { type: 'menu'; id: string }
  | { type: 'end' }
  | { type: 'admin'; tab?: 'roster' | 'days' | 'app' };

const q = new URLSearchParams(location.search);

function initialDialog(): Dialog {
  const v = q.get('open');
  if (v === 'picker') return { type: 'pick' };
  if (v === 'score') return { type: 'score', mi: 2 };
  if (v === 'refs') return { type: 'refs', mi: 2 };
  if (v === 'end') return { type: 'end' };
  if (v === 'admin') return { type: 'admin' };
  return null;
}

/** 앱을 열었을 때 한 번: 명단이 비었으면 불러오기 안내, 지난 경기가 열려 있으면 새 경기 안내. */
async function startupGuide(openAdmin: () => void): Promise<void> {
  const s = getState();
  if (s.demo) return;
  const d = current();
  const today = todayIso();
  if (isBlank(d) && d.date !== today) mutate((x) => void (x.date = today), { undoable: false });
  if (!isBlank(d) && d.date < today) {
    const ok = await confirmBox({
      title: `${fmtDate(d.date)} 경기가 열려 있습니다`,
      body: !exported(d) ? '지난 경기입니다. 결과 파일은 아직 저장하지 않았습니다. 새 경기를 시작해도 지워지지 않습니다.' : '지난 경기입니다. 오늘 경기를 하려면 새 경기를 시작해 주세요.',
      ok: '새 경기 시작',
      cancel: '이어서 보기',
    });
    if (ok === true) await newDayFlow();
  }
  if (rosterSize(s.roster) === 0 && isBlank(current())) {
    const r = await confirmBox({
      title: '명단이 비어 있습니다',
      body: '카카오톡으로 받은 명단 파일을 불러오면 이름을 눌러 출석할 수 있습니다. 명단 없이도 용병1~용병10으로 바로 쓸 수 있습니다.',
      ok: '명단 불러오기',
      cancel: '명단 없이 시작',
      alt: '직접 입력',
    });
    if (r === true) await importRosterFlow();
    else if (r === 'alt') openAdmin();
  }
}

export function App() {
  const s = useStore();
  const view = s.view;
  const [dlg, setDlg] = useState<Dialog>(initialDialog);
  const guided = useRef(false);
  const wasReady = useRef(s.pwa.offlineReady);

  useEffect(() => {
    if (!s.loaded || guided.current) return;
    guided.current = true;
    void startupGuide(() => setDlg({ type: 'admin', tab: 'roster' }));
  }, [s.loaded]);

  // 필요한 파일이 모두 저장되면 한 번 알려준다
  useEffect(() => {
    if (s.pwa.offlineReady && !wasReady.current) {
      const key = 'gtfc-offline-notified';
      if (localStorage.getItem(key) !== BUILD_ID) {
        localStorage.setItem(key, BUILD_ID);
        toast('오프라인 사용 준비 완료 · 이제 인터넷 없이 쓸 수 있습니다', { ms: 5000 });
      }
    }
    wasReady.current = s.pwa.offlineReady;
  }, [s.pwa.offlineReady]);

  // 업로드하지 못하고 남은 결과는 인터넷이 연결되면 자동으로 올린다
  useEffect(() => {
    if (!s.loaded || s.demo || !s.upload.url) return;
    return watchPending((ids) => {
      const d = getState().days.find((x) => x.id === ids[0]);
      toast(`결과를 업로드했습니다 · ${d ? fmtDate(d.date) : ''} 경기${ids.length > 1 ? ` 외 ${ids.length - 1}건` : ''}`, { ms: 5000 });
    });
  }, [s.loaded, s.demo, s.upload.url]);

  // 기기에 저장하지 못하면 바로 알린다(꺼지면 이 입력은 남지 않는다)
  useEffect(() => {
    if (s.saveFailed) toast('기기에 저장하지 못했습니다 · 방금 입력한 내용이 꺼지면 사라질 수 있습니다', { tone: 'warn', ms: 8000 });
  }, [s.saveFailed]);

  if (!s.loaded) return <div class="loading">불러오는 중</div>;
  const day = current();
  const sel = Math.min(s.sel, day.matchCount - 1);
  const close = () => setDlg(null);

  const choose = async (kind: Kind, name: string) => {
    if (dlg?.type === 'rename') {
      renameTo(dlg.id, kind, name);
      close();
      return;
    }
    if (await registerFlow(kind, name)) close();
  };

  const table = (mode: 'main' | 'big' | 'attend') => (
    <LineupTable
      day={day}
      sel={sel}
      mode={mode}
      onPick={() => {
        clearToast(); // 앞사람의 출석 알림(취소 버튼)이 이름 목록을 가리지 않게 닫는다
        setDlg({ type: 'pick' });
      }}
      onName={(id) => setDlg({ type: 'menu', id })}
      onScore={(mi) => setDlg({ type: 'score', mi })}
      onRefs={(mi) => setDlg({ type: 'refs', mi })}
      onAttend={() => setView('attend')}
      onBig={() => setView('big')}
      onEnd={() => setDlg({ type: 'end' })}
      onClose={() => setView('main')}
    />
  );

  const renaming = dlg?.type === 'rename' ? findAttendee(day, dlg.id) : undefined;

  return (
    <>
      <div class="app">
        <TopBar day={day} onAdmin={() => setDlg({ type: 'admin' })} />
        <main class="main">
          <Ground day={day} mi={sel} onShow={() => setView('show')} />
          {table('main')}
        </main>
      </div>
      {view === 'big' && <div class="full">{table('big')}</div>}
      {view === 'attend' && <div class="full">{table('attend')}</div>}
      {view === 'show' && <ShowMode day={day} mi={sel} onClose={() => setView('main')} />}
      {view === 'result' && <ResultScreen day={day} onClose={() => setView('main')} />}

      {dlg?.type === 'pick' && (
        <NamePicker
          day={day}
          roster={s.roster}
          title={`${day.attendees.length + 1}번 이름 선택`}
          onChoose={choose}
          onClose={close}
        />
      )}
      {dlg?.type === 'rename' && renaming && (
        <NamePicker day={day} roster={s.roster} title={`${label(renaming)} → 바꿀 이름`} onChoose={choose} onClose={close} />
      )}
      {dlg?.type === 'score' && <ScoreDialog mi={Math.min(dlg.mi, day.matchCount - 1)} onClose={close} />}
      {dlg?.type === 'refs' && <RefDialog mi={Math.min(dlg.mi, day.matchCount - 1)} onClose={close} />}
      {dlg?.type === 'menu' && <PlayerMenu id={dlg.id} onClose={close} onRename={(id) => setDlg({ type: 'rename', id })} />}
      {dlg?.type === 'end' && (
        <EndDialog
          onClose={close}
          onResult={() => {
            close();
            setView('result');
          }}
        />
      )}
      {dlg?.type === 'admin' && <Admin onClose={close} initial={dlg.tab} />}

      <Host />
      <div class="rotate">
        태블릿을 가로로 돌려 주세요
        <small>이 앱은 가로 화면 전용입니다</small>
      </div>
    </>
  );
}
