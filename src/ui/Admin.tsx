// 관리 메뉴: 명단(회원·용병·상대 팀·경기장), 경기(새 경기·최근 경기), 앱 정보(버전·오프라인·새 버전).
import { useState } from 'preact/hooks';
import { cleanNumber, exported, nextRev, splitNames, splitPlayers } from '../model/csv';
import { isBlank } from '../model/day';
import { totals } from '../model/names';
import type { RosterList } from '../model/types';
import { APP_VERSION, BUILD_ID } from '../platform';
import { isIos, promptInstall } from '../pwa/install';
import { applyUpdate, checkForUpdate } from '../pwa/register';
import { deleteDay, getState, KEEP_DAYS, mutateBoth, mutateRoster, openDay, sortDays, useStore } from '../store/store';
import { exportRosterFlow, importRosterFlow, newDayFlow, testUploadFlow, uploadCodeFlow } from './actions';
import { confirmBox, Overlay, pick, promptText, toast } from './host';
import { fmtDate } from './TopBar';

type Tab = 'roster' | 'days' | 'app';
type ListKey = RosterList;

const LISTS: { key: ListKey; label: string; unit: string }[] = [
  { key: 'members', label: '회원', unit: '명' },
  { key: 'regulars', label: '자주 오는 용병', unit: '명' },
  { key: 'opponents', label: '상대 팀', unit: '곳' },
  { key: 'venues', label: '경기장', unit: '곳' },
];

const collator = new Intl.Collator('ko', { numeric: true });

function RosterTab() {
  const s = useStore();
  const [key, setKey] = useState<ListKey>('members');
  const [text, setText] = useState('');
  const list = [...s.roster[key]].sort(collator.compare);
  const meta = LISTS.find((l) => l.key === key)!;

  // 회원·자주 오는 용병만 등번호를 가진다
  const players = key === 'members' || key === 'regulars';

  const add = () => {
    const rows = players ? splitPlayers(text) : splitNames(text).map((name) => ({ name, no: '' }));
    if (rows.length === 0) return;
    const fresh = rows.filter((x) => !s.roster[key].includes(x.name));
    const numbered = rows.filter((x) => x.no).length;
    mutateRoster((r) => {
      r[key].push(...fresh.map((x) => x.name));
      // 이미 있는 이름이라도 등번호를 함께 붙여넣었으면 번호를 고친다
      for (const x of rows) if (x.no) r.numbers[x.name] = x.no;
    });
    setText('');
    const dup = rows.length - fresh.length;
    toast(`${fresh.length}${meta.unit} 추가${dup ? ` (이미 있는 이름 ${dup}개 제외)` : ''}${numbered ? ` · 등번호 ${numbered}명` : ''}`);
  };

  const edit = async (name: string) => {
    const act = await pick({
      title: name,
      cols: players ? 3 : 2,
      groups: [
        {
          options: [
            { value: 'edit', label: '이름 수정' },
            ...(players ? [{ value: 'no', label: s.roster.numbers[name] ? `등번호 ${s.roster.numbers[name]}` : '등번호 넣기' }] : []),
            { value: 'del', label: '삭제', tone: 'warn' as const },
          ],
        },
      ],
    });
    if (act === 'no') {
      const v = await promptText({ title: `${name} 등번호`, value: s.roster.numbers[name] ?? '', placeholder: '숫자', ok: '저장', numeric: true, hint: '비워 두고 저장하면 등번호를 지웁니다.' });
      if (v === undefined) return;
      const no = cleanNumber(v);
      mutateRoster((r) => {
        if (no) r.numbers[name] = no;
        else delete r.numbers[name];
      });
      return;
    }
    if (act === 'del') {
      const ok = await confirmBox({ title: `${name} 삭제`, body: `${meta.label} 목록에서 지웁니다. 이미 입력한 경기 기록은 바뀌지 않습니다.`, ok: '삭제', danger: true });
      if (ok === true)
        mutateRoster((r) => {
          r[key] = r[key].filter((n) => n !== name);
          if (players && !r.members.includes(name) && !r.regulars.includes(name)) delete r.numbers[name];
        });
    } else if (act === 'edit') {
      const v = await promptText({ title: `${meta.label} 이름 수정`, value: name, ok: '저장' });
      if (!v || v === name) return;
      if (getState().roster[key].includes(v)) return void toast('이미 있는 이름입니다', { tone: 'warn' });
      // 오늘 출석 명단에 있는 같은 이름도 함께 바꾼다
      mutateBoth((d, r) => {
        r[key] = r[key].map((n) => (n === name ? v : n));
        if (players && r.numbers[name]) {
          r.numbers[v] = r.numbers[name];
          delete r.numbers[name];
        }
        const kind = key === 'members' ? 'member' : key === 'regulars' ? 'regular' : null;
        if (kind) for (const a of d.attendees) if (a.kind === kind && a.name === name) a.name = v;
        if (key === 'opponents' && d.opponent === name) d.opponent = v;
        if (key === 'venues' && d.venue === name) d.venue = v;
      });
    }
  };

  const clearAll = async () => {
    if (list.length === 0) return;
    const ok = await confirmBox({ title: `${meta.label} 목록 비우기`, body: `${list.length}${meta.unit}을 모두 지웁니다. "되돌리기"로 복구할 수 있습니다.`, ok: '모두 삭제', danger: true });
    if (ok === true)
      mutateRoster((r) => {
        r[key] = [];
        // 남은 선수 목록에 없는 이름의 등번호도 함께 지운다
        for (const n of Object.keys(r.numbers)) if (!r.members.includes(n) && !r.regulars.includes(n)) delete r.numbers[n];
      });
  };

  return (
    <div class="ad-roster">
      <div class="ad-row">
        <div class="seg">
          {LISTS.map((l) => (
            <button key={l.key} class={key === l.key ? 'on' : ''} onClick={() => setKey(l.key)} data-list={l.key}>
              {l.label} <span>{s.roster[l.key].length}</span>
            </button>
          ))}
        </div>
        <span class="sp" />
        <button class="btn soft" onClick={importRosterFlow} data-role="import-roster">
          명단 불러오기
        </button>
        <button class="btn" onClick={exportRosterFlow} data-role="export-roster">
          명단 내보내기
        </button>
      </div>
      <div class="ad-cols">
        <div class="ad-list">
          {list.length === 0 ? (
            <div class="ad-empty">
              {meta.label} 목록이 비어 있습니다.
              <br />
              오른쪽에 이름을 붙여넣거나 "명단 불러오기"로 파일을 넣어 주세요.
            </div>
          ) : (
            <div class="ad-chips">
              {list.map((n) => (
                <button key={n} class="ad-chip" onClick={() => edit(n)} data-name={n}>
                  {players && s.roster.numbers[n] && <i>{s.roster.numbers[n]}</i>}
                  {n}
                </button>
              ))}
            </div>
          )}
        </div>
        <div class="ad-add">
          <div class="pm-k">{meta.label} 추가</div>
          <textarea
            class="input area"
            value={text}
            placeholder={
              players
                ? '이름을 한 줄에 하나씩 입력하거나\n여러 이름을 한 번에 붙여넣으세요\n\n시트에서 이름과 등번호 두 칸을 함께\n복사해 붙여넣으면 등번호도 들어갑니다'
                : '이름을 한 줄에 하나씩 입력하거나\n여러 이름을 한 번에 붙여넣으세요'
            }
            onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
            data-role="names-input"
          />
          <button class="btn primary" onClick={add} data-role="names-add">
            추가
          </button>
          <button class="btn" onClick={clearAll}>
            이 목록 비우기
          </button>
          <div class="ed-note">
            기본 명단은 앱에 들어 있어 설치하면 바로 보입니다. 여기서 고친 내용은 이 태블릿에만 저장됩니다. 이름을 누르면 수정하거나 삭제할 수 있습니다{players ? '(등번호도 여기서 넣습니다)' : ''}. 명단 파일은 "구분, 이름, 등번호" 세 열의 CSV입니다.
          </div>
        </div>
      </div>
    </div>
  );
}

function DaysTab({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const days = sortDays(s.days);
  const remove = async (id: string) => {
    const d = s.days.find((x) => x.id === id)!;
    const ok = await confirmBox({
      title: `${fmtDate(d.date)} 경기 삭제`,
      body: !exported(d) && !isBlank(d) ? '결과 파일을 저장하지 않은 경기입니다. 삭제하면 되돌릴 수 없습니다.' : '삭제하면 되돌릴 수 없습니다.',
      ok: '삭제',
      danger: true,
    });
    if (ok === true) deleteDay(id);
  };
  return (
    <div class="ad-days">
      <div class="ad-row">
        <button
          class="btn primary"
          onClick={async () => {
            if (await newDayFlow()) onClose();
          }}
          data-role="new-day"
        >
          새 경기 시작
        </button>
        <span class="ed-note">최근 {KEEP_DAYS}경기일만 보관하고 오래된 것부터 자동으로 지웁니다. 결과 파일을 저장하지 않은 경기는 지우지 않습니다.</span>
      </div>
      <div class="ad-daylist">
        {days.map((d) => {
          const t = totals(d);
          const cur = d.id === s.currentId;
          return (
            <div key={d.id} class={`ad-day ${cur ? 'cur' : ''}`} data-day={d.id}>
              <div class="ad-day-main">
                <b>{fmtDate(d.date)}</b>
                <span>
                  GT FC {t.gt} : {t.opp} {d.opponent || '상대 팀 미정'} · 출석 {d.attendees.length}명 · {d.matchCount}경기
                </span>
                <small>고유번호 {d.id}</small>
              </div>
              {cur && <span class="tag accent big">지금 열려 있음</span>}
              {d.sendWanted ? (
                <span class="tag warn big">업로드 대기</span>
              ) : d.sentRev > 0 ? (
                <span class={`tag big ${nextRev(d) === d.sentRev ? 'mute' : 'warn'}`}>{nextRev(d) === d.sentRev ? `업로드됨 · 수정 ${d.sentRev}차` : '업로드 뒤 바뀜'}</span>
              ) : d.savedRev > 0 ? (
                <span class="tag mute big">저장됨 · 수정 {d.savedRev}차</span>
              ) : (
                !isBlank(d) && <span class="tag warn big">결과 파일 미저장</span>
              )}
              <button
                class="btn"
                disabled={cur}
                onClick={() => {
                  openDay(d.id);
                  onClose();
                  toast(`${fmtDate(d.date)} 경기를 열었습니다`);
                }}
                data-role="open-day"
              >
                열기
              </button>
              <button class="btn danger-soft" disabled={cur} onClick={() => remove(d.id)}>
                삭제
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AppTab() {
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    const r = await checkForUpdate();
    setBusy(false);
    toast(r === 'update' ? '새 버전이 있습니다. "새 버전 적용"을 눌러 주세요' : r === 'latest' ? '최신 버전입니다' : '확인하지 못했습니다. 인터넷 연결을 확인해 주세요', {
      tone: r === 'offline' ? 'warn' : undefined,
    });
  };
  const p = s.pwa;
  const up = s.upload;
  const [testing, setTesting] = useState(false);
  const test = async () => {
    setTesting(true);
    await testUploadFlow();
    setTesting(false);
  };
  const waiting = s.days.filter((d) => d.sendWanted).length;
  const install = async () => {
    const r = await promptInstall();
    if (r === 'accepted') toast('설치했습니다 · 홈 화면의 GT FC 아이콘으로 열어 주세요', { ms: 5000 });
    else if (r === 'unavailable') toast('설치 창을 열지 못했습니다. 브라우저 메뉴의 "홈 화면에 추가"를 눌러 주세요', { tone: 'warn' });
  };
  // 홈 화면 설치 상태: 앱으로 열려 있음 / 방금 설치함 / 버튼으로 설치 가능 / 직접 추가해야 함
  const installState = p.standalone
    ? '홈 화면 앱으로 실행 중'
    : p.installed
      ? '설치됨 · 홈 화면 아이콘으로 열어 주세요'
      : p.installable
        ? '설치할 수 있습니다'
        : '브라우저로 여는 중';
  const installNote = isIos()
    ? '아이패드는 Safari의 공유 버튼(네모에서 화살표가 나가는 모양) → "홈 화면에 추가"를 눌러 주세요.'
    : '설치 버튼이 보이지 않으면 Chrome으로 열어 오른쪽 위 ⋮ → "홈 화면에 추가" → "설치"를 눌러 주세요. "바로가기 만들기"로 추가하면 주소창이 그대로 보입니다.';
  return (
    <div class="ad-app">
      <div class="ad-info">
        <div>
          <span>앱 버전</span>
          <b data-role="version">
            {APP_VERSION} <small>({BUILD_ID})</small>
          </b>
        </div>
        <div>
          <span>오프라인 사용</span>
          <b class={p.offlineReady ? 'ok' : 'warn'} data-role="offline-state">
            {!p.supported ? '이 브라우저는 지원하지 않습니다' : p.offlineReady ? '오프라인 사용 준비 완료' : '준비 중 · 인터넷에 연결한 채로 잠시 기다려 주세요'}
          </b>
        </div>
        <div>
          <span>데이터 영구 보관</span>
          <b>{p.persisted === null ? '확인할 수 없음' : p.persisted ? '허용됨' : '허용되지 않음 · 홈 화면에 설치하면 안전합니다'}</b>
        </div>
        <div>
          <span>새 버전</span>
          <b>{p.updateReady ? '새 버전이 준비됐습니다' : '적용할 새 버전 없음'}</b>
        </div>
        <div class="wide">
          <span>결과 업로드</span>
          <b class={up.url && up.code && !waiting ? 'ok' : up.url ? 'warn' : ''} data-role="upload-state">
            {!up.url
              ? '연결 전 · 결과 파일 저장만 됩니다'
              : !up.code
                ? '업로드 암호를 아직 넣지 않았습니다'
                : waiting
                  ? `업로드 대기 ${waiting}건 · 인터넷이 연결되면 자동으로 올립니다`
                  : '업로드할 수 있습니다 · 암호 입력됨 (인터넷 연결 필요)'}
          </b>
        </div>
        <div class="wide">
          <span>홈 화면 설치</span>
          <b class={p.standalone ? 'ok' : ''} data-role="install-state">
            {installState}
          </b>
        </div>
      </div>
      {up.url && (
        <div class="ad-row">
          <button class="btn" onClick={() => void uploadCodeFlow().then((ok) => ok && toast('업로드 암호를 넣었습니다'))} data-role="upload-code">
            {up.code ? '암호 바꾸기' : '업로드 암호 넣기'}
          </button>
          <button class="btn" onClick={test} disabled={testing} data-role="upload-test">
            {testing ? '확인 중' : '연결 확인 (인터넷 필요)'}
          </button>
          <span class="ed-note">경기 종료 창의 "결과 업로드"로 결과를 올립니다. 인터넷(와이파이·핫스팟)에 연결돼 있어야 합니다. 암호는 이 태블릿에만 저장됩니다.</span>
        </div>
      )}
      {!p.standalone && (
        <div class="ad-row">
          {p.installable && (
            <button class="btn primary" onClick={install} data-role="install">
              홈 화면에 설치
            </button>
          )}
          <span class="ed-note">
            {p.installable ? '홈 화면에 설치하면 주소창 없이 화면 전체로 열립니다.' : p.installed ? '이 브라우저 창은 닫고 홈 화면의 GT FC 아이콘으로 열어 주세요.' : installNote}
          </span>
        </div>
      )}
      <div class="ad-row">
        {p.updateReady ? (
          <button class="btn primary" onClick={applyUpdate} data-role="apply-update">
            새 버전 적용
          </button>
        ) : (
          <button class="btn" onClick={check} disabled={busy || !p.supported}>
            {busy ? '확인 중' : '새 버전 확인 (인터넷 필요)'}
          </button>
        )}
        <span class="ed-note">새 버전은 자동으로 바뀌지 않습니다. 경기 중에는 누르지 말고, 끝난 뒤에 적용해 주세요. 입력한 데이터는 그대로 남습니다.</span>
      </div>
    </div>
  );
}

export function Admin({ onClose, initial = 'roster' }: { onClose: () => void; initial?: Tab }) {
  const [tab, setTab] = useState<Tab>(initial);
  return (
    <Overlay>
      <div class="dlg ad" role="dialog" aria-label="관리">
        <div class="dlg-head">
          <div class="dlg-title">관리</div>
          <div class="seg">
            <button class={tab === 'roster' ? 'on' : ''} onClick={() => setTab('roster')} data-tab="roster">
              명단
            </button>
            <button class={tab === 'days' ? 'on' : ''} onClick={() => setTab('days')} data-tab="days">
              경기
            </button>
            <button class={tab === 'app' ? 'on' : ''} onClick={() => setTab('app')} data-tab="app">
              앱 정보
            </button>
          </div>
          <span class="sp" />
          <button class="btn" onClick={onClose}>
            닫기
          </button>
        </div>
        <div class="ad-body">
          {tab === 'roster' && <RosterTab />}
          {tab === 'days' && <DaysTab onClose={onClose} />}
          {tab === 'app' && <AppTab />}
        </div>
      </div>
    </Overlay>
  );
}
