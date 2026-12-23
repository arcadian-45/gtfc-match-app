// 서비스 워커 등록. 새 버전은 자동으로 적용하지 않고, "새 버전 적용" 버튼을 눌렀을 때만 바꾼다.
import { setPwa } from '../store/store';

let registration: ServiceWorkerRegistration | null = null;
let applying = false;

function ask(sw: ServiceWorker, type: string): Promise<{ ready?: boolean; version?: string }> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const timer = setTimeout(() => resolve({}), 4000);
    ch.port1.onmessage = (e) => {
      clearTimeout(timer);
      resolve(e.data ?? {});
    };
    sw.postMessage({ type }, [ch.port2]);
  });
}

/** 필요한 파일이 모두 저장됐는지 서비스 워커에 물어본다. */
export async function checkOfflineReady(): Promise<boolean> {
  const sw = registration?.active;
  if (!sw) return false;
  const res = await ask(sw, 'STATUS');
  setPwa({ offlineReady: !!res.ready });
  return !!res.ready;
}

function watch(reg: ServiceWorkerRegistration): void {
  const refresh = () => {
    // 이미 앱을 제어하는 워커가 있는데 새 워커가 대기 중이면 새 버전이 있는 것이다
    setPwa({ updateReady: !!reg.waiting && !!navigator.serviceWorker.controller });
    void checkOfflineReady();
  };
  const track = (sw: ServiceWorker | null) => sw?.addEventListener('statechange', refresh);
  track(reg.installing);
  track(reg.waiting);
  reg.addEventListener('updatefound', () => {
    track(reg.installing);
    refresh();
  });
  refresh();
}

export async function registerServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  setPwa({ supported: true });
  try {
    registration = (await navigator.serviceWorker.register('./sw.js', { scope: './' })) ?? null;
    if (!registration) return;
    watch(registration);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (applying) location.reload();
      else void checkOfflineReady();
    });
    await navigator.serviceWorker.ready;
    await checkOfflineReady();
  } catch (e) {
    console.error('서비스 워커 등록 실패', e);
  }
}

/** 인터넷이 될 때 새 버전이 있는지 확인한다. */
export async function checkForUpdate(): Promise<'update' | 'latest' | 'offline'> {
  if (!registration) return 'offline';
  try {
    await registration.update();
  } catch {
    return 'offline';
  }
  // 새 워커가 설치를 마칠 때까지 잠깐 기다린다
  for (let i = 0; i < 40; i++) {
    if (registration.waiting) break;
    if (!registration.installing) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const has = !!registration.waiting;
  setPwa({ updateReady: has && !!navigator.serviceWorker.controller });
  return has ? 'update' : 'latest';
}

/** 대기 중인 새 버전을 적용하고 화면을 다시 연다. */
export function applyUpdate(): void {
  const waiting = registration?.waiting;
  if (!waiting) return;
  applying = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}
