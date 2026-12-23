// 홈 화면 설치: 브라우저가 "앱으로 설치할 수 있다"고 알려 주면(beforeinstallprompt) 그 신호를 잡아 두었다가,
// 관리 → 앱 정보의 "홈 화면에 설치" 버튼을 눌렀을 때 설치 창을 띄운다.
// Chrome·삼성 인터넷 등에서 된다. 아이패드(Safari)는 이 신호가 없어 공유 버튼으로 직접 추가해야 한다.
import { setPwa } from '../store/store';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;

/** 홈 화면 앱(주소창 없는 화면)으로 열려 있는지. */
export function isStandalone(): boolean {
  const mq = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;
  return mq('(display-mode: fullscreen)') || mq('(display-mode: standalone)') || (navigator as { standalone?: boolean }).standalone === true;
}

/** 아이패드·아이폰인지(설치 버튼을 쓸 수 없어 안내 문구가 다르다). */
export function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** 앱을 열 때 한 번 부른다. 설치 신호는 화면이 뜨자마자 올 수 있어 가장 먼저 듣기 시작한다. */
export function watchInstall(): void {
  setPwa({ standalone: isStandalone() });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // 브라우저가 알아서 띄우는 작은 안내 대신 우리 버튼으로 설치한다
    deferred = e as InstallPromptEvent;
    setPwa({ installable: true });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    setPwa({ installable: false, installed: true });
  });
}

/** 설치 창을 띄운다. 설치 신호는 한 번만 쓸 수 있어, 취소하면 브라우저가 다시 보내 줄 때까지 버튼이 사라진다. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const e = deferred;
  if (!e) return 'unavailable';
  deferred = null;
  setPwa({ installable: false });
  try {
    await e.prompt();
    const { outcome } = await e.userChoice;
    if (outcome === 'accepted') setPwa({ installed: true });
    return outcome;
  } catch {
    return 'unavailable';
  }
}
