// 구글 시트로 결과 보내기.
// 받는 쪽은 사용자의 구글 계정에 있는 Apps Script 웹 앱(tools/sheet-receiver.gs)이고, 앱은 결과 파일과 같은 내용을 그 주소로 보낸다.
// 경기 운영은 계속 오프라인으로 되고, 보내기만 인터넷이 필요하다. 못 보낸 것은 표시해 두었다가 인터넷이 되면 다시 보낸다.
import { bodyHash, nextRev, resultCsv } from './model/csv';
import type { MatchDay } from './model/types';
import { APP_VERSION } from './platform';
import { getState, updateDay } from './store/store';

/**
 * sent: 보냄 / offline: 연결이 안 됨(나중에 다시 보낸다) / code: 암호가 틀림 / setup: 받는 쪽 설정이 덜 됨 /
 * rejected: 받는 쪽이 거절함 / unset: 받는 주소가 없음
 */
export type SendResult = 'sent' | 'offline' | 'code' | 'setup' | 'rejected' | 'unset';

const TIMEOUT_MS = 25000;

interface Reply {
  ok?: boolean;
  error?: string;
}

/** 받는 주소로 한 번 보낸다. 본문은 글자(text/plain)로 보내야 브라우저가 사전 확인 요청 없이 바로 보낸다. */
async function post(body: Record<string, unknown>): Promise<SendResult> {
  const { url, code } = getState().upload;
  if (!url) return 'unset';
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ v: 1, code, app: APP_VERSION, ...body }),
      signal: stop.signal,
    });
    if (!res.ok) return 'offline';
    const reply = (await res.json()) as Reply;
    if (reply.ok === true) return 'sent';
    return reply.error === 'code' ? 'code' : reply.error === 'setup' ? 'setup' : 'rejected';
  } catch {
    return 'offline'; // 연결 끊김, 시간 초과, 받는 쪽 오류 화면 등
  } finally {
    clearTimeout(timer);
  }
}

/** 주소와 암호가 맞는지만 확인한다(결과는 보내지 않는다). */
export function testConnection(): Promise<SendResult> {
  return post({ ping: true });
}

const sending = new Set<string>();

/**
 * 경기일 하나를 보낸다. 성공하면 보낸 차수를 적어 두고, 연결이 안 되면 "보내기 대기"로 남긴다.
 * 같은 고유번호·차수를 다시 보내도 받는 쪽에서 덮어쓰므로 여러 번 보내도 안전하다.
 */
export async function sendDay(id: string): Promise<SendResult> {
  const find = (): MatchDay | undefined => getState().days.find((d) => d.id === id);
  const d = find();
  if (!d || sending.has(id)) return 'offline';
  if (getState().demo) return 'unset';
  sending.add(id);
  try {
    const rev = nextRev(d);
    const hash = bodyHash(d);
    const result = await post({ id: d.id, rev, csv: resultCsv(d, rev, APP_VERSION) });
    updateDay(id, (x) => {
      if (result === 'sent') {
        x.rev = Math.max(x.rev, rev);
        x.sentRev = rev;
        x.sentHash = hash;
        x.sendWanted = false;
      } else if (result === 'offline') {
        x.sendWanted = true;
      } else {
        x.sendWanted = false; // 암호·설정 문제는 사람이 고쳐야 하므로 자동으로 다시 보내지 않는다
      }
    });
    return result;
  } finally {
    sending.delete(id);
  }
}

/** 못 보내고 남은 경기일을 모두 다시 보낸다. 보낸 경기일의 고유번호를 돌려준다. */
export async function sendPending(): Promise<string[]> {
  const s = getState();
  if (!s.loaded || s.demo || !s.upload.url || !s.upload.code) return [];
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return [];
  const done: string[] = [];
  for (const d of s.days.filter((x) => x.sendWanted)) {
    const r = await sendDay(d.id);
    if (r === 'sent') done.push(d.id);
    else if (r === 'offline') break; // 아직 연결이 안 된다. 다음 기회에 다시 한다
  }
  return done;
}

export function hasPending(): boolean {
  return getState().days.some((d) => d.sendWanted);
}

/**
 * 인터넷이 다시 연결되거나, 앱으로 돌아오거나, 1분이 지날 때마다 못 보낸 결과를 다시 보낸다.
 * 앱이 꺼져 있는 동안에는 보내지 못한다(다음에 앱을 열 때 보낸다).
 */
export function watchPending(onSent: (ids: string[]) => void): () => void {
  let busy = false;
  const run = async () => {
    if (busy || !hasPending()) return;
    busy = true;
    try {
      const ids = await sendPending();
      if (ids.length) onSent(ids);
    } finally {
      busy = false;
    }
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') void run();
  };
  window.addEventListener('online', run);
  document.addEventListener('visibilitychange', onVisible);
  const timer = window.setInterval(run, 60000);
  void run();
  return () => {
    window.removeEventListener('online', run);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(timer);
  };
}
