// 브라우저 기능: 저장소 영구 보관, 화면 꺼짐 방지, 파일 저장과 공유.
import { setPwa } from './store/store';

declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;
export const APP_VERSION: string = __APP_VERSION__;
export const BUILD_ID: string = __BUILD_ID__;

/** 브라우저가 데이터를 임의로 지우지 않도록 영구 보관을 요청한다. */
export async function requestPersist(): Promise<void> {
  try {
    if (!navigator.storage?.persist) return;
    const already = await navigator.storage.persisted();
    setPwa({ persisted: already || (await navigator.storage.persist()) });
  } catch {
    /* 미지원이면 무시 */
  }
}

// 화면 꺼짐 방지(Wake Lock). 미지원이면 조용히 넘어간다.
interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
}
let lock: WakeLockSentinelLike | null = null;

async function acquireWakeLock(): Promise<void> {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } }).wakeLock;
    if (!wl || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    lock = await wl.request('screen');
  } catch {
    /* 미지원이거나 거절되면 무시 */
  }
}

export function keepScreenOn(): void {
  void acquireWakeLock();
  document.addEventListener('visibilitychange', () => void acquireWakeLock());
  // 일부 브라우저는 사용자의 터치 뒤에만 허용한다
  window.addEventListener('pointerdown', () => void acquireWakeLock(), { passive: true });
}

function csvFile(name: string, text: string): File {
  return new File([text], name, { type: 'text/csv' });
}

/** 파일로 저장(다운로드). 인터넷 없이 동작한다. */
export function saveFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function canShareFiles(): boolean {
  try {
    return !!navigator.canShare && navigator.canShare({ files: [csvFile('a.csv', 'a')] });
  } catch {
    return false;
  }
}

/** 공유 창을 연다(카카오톡, 퀵쉐어 등). 사용자가 닫으면 false. */
export async function shareFile(name: string, text: string, title: string): Promise<boolean> {
  try {
    await navigator.share({ files: [csvFile(name, text)], title });
    return true;
  } catch {
    return false;
  }
}

export function readFile(file: File): Promise<ArrayBuffer> {
  if (file.arrayBuffer) return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(file);
  });
}

/** 파일 고르기 창을 연다. 카카오톡으로 받은 파일도 보이도록 종류를 제한하지 않는다. */
export function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.style.display = 'none';
    input.dataset.role = 'roster-file';
    let done = false;
    const finish = (file: File | null) => {
      if (done) return;
      done = true;
      resolve(file);
      input.remove();
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    // 일부 브라우저는 파일을 넘기기 직전에 '취소'를 먼저 알리므로 잠깐 기다렸다가 닫는다
    input.addEventListener('cancel', () => window.setTimeout(() => finish(input.files?.[0] ?? null), 600));
    document.body.appendChild(input);
    input.click();
  });
}
