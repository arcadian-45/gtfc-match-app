import { render } from 'preact';
import './styles/app.css';
import { keepScreenOn, requestPersist } from './platform';
import { watchInstall } from './pwa/install';
import { registerServiceWorker } from './pwa/register';
import { init } from './store/store';
import { App } from './ui/App';

// 스크롤이 필요한 목록 밖에서는 화면이 밀리거나 튕기지 않게 한다.
// (당겨서 새로고침, 화면 전체가 출렁이는 현상, 튕긴 직후 첫 터치가 무시되는 현상 방지)
const SCROLLERS = '.lt-rows, .np-grid, .sd-right, .gs-body, .ed-list, .ad-list, .ad-daylist, textarea';
document.addEventListener(
  'touchmove',
  (e) => {
    const t = e.target as Element | null;
    if (t?.closest?.(SCROLLERS)) return;
    if (e.cancelable) e.preventDefault();
  },
  { passive: false },
);

watchInstall();
render(<App />, document.getElementById('app')!);

void init().then(() => {
  void requestPersist();
  keepScreenOn();
});
if (import.meta.env.PROD) void registerServiceWorker();
