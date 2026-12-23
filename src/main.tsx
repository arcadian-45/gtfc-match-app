import { render } from 'preact';
import './styles/app.css';
import { keepScreenOn, requestPersist } from './platform';
import { registerServiceWorker } from './pwa/register';
import { init } from './store/store';
import { App } from './ui/App';

render(<App />, document.getElementById('app')!);

void init().then(() => {
  void requestPersist();
  keepScreenOn();
});
if (import.meta.env.PROD) void registerServiceWorker();
