// 공통 창: 겹쳐 뜨는 창 관리, 격자 드롭다운, 확인, 글자 입력, 알림, 길게 누르는 버튼.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

type Close<T> = (value?: T) => void;
interface Layer {
  key: number;
  render: (close: Close<unknown>) => ComponentChildren;
}
interface Toast {
  key: number;
  text: string;
  action?: string;
  onAction?: () => void;
  tone?: 'warn';
}

let layers: Layer[] = [];
let toastNow: Toast | null = null;
let toastTimer = 0;
let seq = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

/** 창을 띄우고, 닫힐 때의 값을 돌려준다. */
export function openLayer<T>(render: (close: Close<T>) => ComponentChildren): Promise<T | undefined> {
  return new Promise((resolve) => {
    const key = seq++;
    const close: Close<unknown> = (value) => {
      layers = layers.filter((l) => l.key !== key);
      emit();
      resolve(value as T | undefined);
    };
    layers = [...layers, { key, render: render as Layer['render'] }];
    // close를 render에 묶어 둔다
    layers[layers.length - 1].render = () => render(close as Close<T>);
    emit();
  });
}

export function hasLayer(): boolean {
  return layers.length > 0;
}

export function toast(text: string, opts: { action?: string; onAction?: () => void; ms?: number; tone?: 'warn' } = {}): void {
  clearTimeout(toastTimer);
  toastNow = { key: seq++, text, action: opts.action, onAction: opts.onAction, tone: opts.tone };
  toastTimer = window.setTimeout(() => {
    toastNow = null;
    emit();
  }, opts.ms ?? (opts.action ? 6000 : 2600));
  emit();
}

export function clearToast(): void {
  clearTimeout(toastTimer);
  toastNow = null;
  emit();
}

export function Host() {
  const [, force] = useState(0);
  useEffect(() => {
    const s = () => force((n) => n + 1);
    subs.add(s);
    s(); // 구독하기 전에 열린 창이나 알림이 있으면 놓치지 않도록 한 번 더 그린다
    return () => {
      subs.delete(s);
    };
  }, []);
  return (
    <>
      {layers.map((l) => (
        <div key={l.key}>{l.render(() => undefined)}</div>
      ))}
      {toastNow && (
        <div class={`toast ${toastNow.tone ?? ''}`} key={toastNow.key} role="status">
          <span>{toastNow.text}</span>
          {toastNow.action && (
            <button
              class="toast-btn"
              onClick={() => {
                const fn = toastNow?.onAction;
                clearToast();
                fn?.();
              }}
            >
              {toastNow.action}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** 바깥(어두운 부분)을 누르면 닫히는 창 틀. */
export function Overlay({ onClose, children, cls = '' }: { onClose?: () => void; children: ComponentChildren; cls?: string }) {
  return (
    <div
      class={`overlay ${cls}`}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      {children}
    </div>
  );
}

// ---------- 확인 ----------

export interface ConfirmOpts {
  title: string;
  body?: ComponentChildren;
  ok: string;
  cancel?: string;
  danger?: boolean;
  alt?: string; // 세 번째 선택지
}

/** true: 확인 / false: 취소 / 'alt': 세 번째 선택지 */
export function confirmBox(o: ConfirmOpts): Promise<boolean | 'alt'> {
  return openLayer<boolean | 'alt'>((close) => (
    <Overlay>
      <div class="dlg cf" role="dialog" aria-label={o.title}>
        <div class="cf-q">{o.title}</div>
        {o.body && <div class="cf-body">{o.body}</div>}
        <div class={`cf-btns ${o.alt ? 'three' : ''}`}>
          <button class="btn" onClick={() => close(false)}>
            {o.cancel ?? '취소'}
          </button>
          {o.alt && (
            <button class="btn" onClick={() => close('alt')}>
              {o.alt}
            </button>
          )}
          <button class={`btn ${o.danger ? 'danger' : 'primary'}`} onClick={() => close(true)}>
            {o.ok}
          </button>
        </div>
      </div>
    </Overlay>
  )).then((v) => v ?? false);
}

// ---------- 격자 드롭다운 ----------

export interface Option {
  value: string;
  label: string;
  sub?: string;
  tone?: 'mute' | 'warn' | 'accent';
  disabled?: boolean;
}
export interface OptionGroup {
  title?: string;
  options: Option[];
}
export interface PickOpts {
  title: string;
  groups: OptionGroup[];
  value?: string | string[]; // 지금 값(여러 묶음이면 묶음마다 하나씩)
  cols?: number;
}

/** 상태 표시줄·홈 막대를 뺀, 실제로 쓸 수 있는 화면 높이(app.css의 --vh와 같은 값). */
function usableHeight(): number {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:var(--sat);padding-bottom:var(--sab)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const inset = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  probe.remove();
  return window.innerHeight - inset;
}

/** 누르면 항목이 격자로 펼쳐지는 드롭다운. 한 칸 높이 48px 이상. */
export function pick(o: PickOpts): Promise<string | undefined> {
  const on = Array.isArray(o.value) ? o.value : [o.value];
  const total = o.groups.reduce((n, g) => n + g.options.length, 0);
  const cols = o.cols ?? (total <= 4 ? Math.max(2, total) : total <= 12 ? 4 : 6);
  // 항목이 많아도 한 화면에 들어오도록 칸 높이를 줄인다(최소 48px)
  const rows = o.groups.reduce((n, g) => n + Math.ceil(g.options.length / cols), 0);
  const titled = o.groups.filter((g) => g.title).length;
  const room = usableHeight() - 24 - 70 - 28 - titled * 30 - (rows - 1) * 6;
  const cellH = Math.max(48, Math.min(60, Math.floor(room / Math.max(1, rows))));
  return openLayer<string>((close) => (
    <Overlay onClose={() => close()}>
      <div class="dlg gs" style={{ width: `${Math.min(1180, 96 + cols * 184)}px` }} role="dialog" aria-label={o.title}>
        <div class="dlg-head">
          <div class="dlg-title">{o.title}</div>
          <span class="sp" />
          <button class="btn" onClick={() => close()}>
            닫기
          </button>
        </div>
        <div class="gs-body">
          {o.groups.map(
            (g, gi) =>
              g.options.length > 0 && (
                <div key={gi}>
                  {g.title && <div class="gs-group">{g.title}</div>}
                  <div class="gs-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: `${cellH}px` }}>
                    {g.options.map((op) => (
                      <button
                        key={op.value}
                        class={`gs-opt ${on.includes(op.value) ? 'on' : ''} ${op.tone ?? ''}`}
                        disabled={op.disabled}
                        onClick={() => close(op.value)}
                      >
                        <span>{op.label}</span>
                        {op.sub && <small>{op.sub}</small>}
                      </button>
                    ))}
                  </div>
                </div>
              ),
          )}
        </div>
      </div>
    </Overlay>
  ));
}

// ---------- 글자 입력(명단 관리, 새 상대 팀, 용병 실명에만 쓴다) ----------

export function promptText(o: { title: string; value?: string; placeholder?: string; ok?: string; hint?: string; numeric?: boolean }): Promise<string | undefined> {
  return openLayer<string>((close) => <TextPrompt {...o} close={close} />);
}

function TextPrompt(o: { title: string; value?: string; placeholder?: string; ok?: string; hint?: string; numeric?: boolean; close: Close<string> }) {
  const [v, setV] = useState(o.value ?? '');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const submit = () => o.close(v.trim());
  return (
    <Overlay>
      <div class="dlg cf tp" role="dialog" aria-label={o.title}>
        <div class="cf-q">{o.title}</div>
        <input
          ref={ref}
          class="input"
          value={v}
          placeholder={o.placeholder}
          maxLength={o.numeric ? 3 : 30}
          inputMode={o.numeric ? 'numeric' : undefined}
          onInput={(e) => {
            const raw = (e.target as HTMLInputElement).value;
            setV(o.numeric ? raw.replace(/\D/g, '') : raw);
          }}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        {o.hint && <div class="cf-body">{o.hint}</div>}
        <div class="cf-btns">
          <button class="btn" onClick={() => o.close()}>
            취소
          </button>
          <button class="btn primary" onClick={submit}>
            {o.ok ?? '확인'}
          </button>
        </div>
      </div>
    </Overlay>
  );
}

// ---------- 숫자 암호 입력(화면의 숫자판을 눌러 넣는다. 자판을 띄우지 않는다) ----------

export function askCode(o: { title: string; hint?: string; min?: number; max?: number }): Promise<string | undefined> {
  return openLayer<string>((close) => <CodePad {...o} close={close} />);
}

function CodePad(o: { title: string; hint?: string; min?: number; max?: number; close: Close<string> }) {
  const [v, setV] = useState('');
  const min = o.min ?? 4;
  const max = o.max ?? 8;
  const add = (n: string) => setV((x) => (x.length < max ? x + n : x));
  return (
    <Overlay>
      <div class="dlg cf kp" role="dialog" aria-label={o.title}>
        <div class="cf-q">{o.title}</div>
        <div class={`kp-out ${v ? '' : 'empty'}`} data-role="code-out">
          {v || '숫자를 눌러 주세요'}
        </div>
        <div class="kp-keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
            <button key={n} class="btn" onClick={() => add(n)} data-key={n}>
              {n}
            </button>
          ))}
          <button class="btn sub" onClick={() => setV('')} disabled={!v}>
            모두 지우기
          </button>
          <button class="btn" onClick={() => add('0')} data-key="0">
            0
          </button>
          <button class="btn sub" onClick={() => setV((x) => x.slice(0, -1))} disabled={!v}>
            지우기
          </button>
        </div>
        {o.hint && <div class="cf-body">{o.hint}</div>}
        <div class="cf-btns">
          <button class="btn" onClick={() => o.close()}>
            취소
          </button>
          <button class="btn primary" disabled={v.length < min} onClick={() => o.close(v)} data-role="code-ok">
            확인
          </button>
        </div>
      </div>
    </Overlay>
  );
}

// ---------- 길게 누르는 버튼(오터치 방지) ----------

export function HoldButton({ label, onDone, ms = 1000, cls = '' }: { label: string; onDone: () => void; ms?: number; cls?: string }) {
  const [state, setState] = useState<'idle' | 'holding' | 'ready'>('idle');
  const timer = useRef(0);
  const ready = useRef(false);
  const cancel = () => {
    clearTimeout(timer.current);
    ready.current = false;
    setState('idle');
  };
  // 다 채운 뒤 손을 뗄 때 끝낸다. 화면이 바뀌는 순간 아래에 있던 버튼이 눌리지 않도록 잠깐 터치를 막는다.
  const release = () => {
    if (!ready.current) return cancel();
    cancel();
    const swallow = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener('click', swallow, true);
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 400);
    window.setTimeout(onDone, 30);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      class={`btn hold ${state === 'idle' ? '' : 'holding'} ${state === 'ready' ? 'ready' : ''} ${cls}`}
      style={{ '--hold-ms': `${ms}ms` } as Record<string, string>}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        setState('holding');
        timer.current = window.setTimeout(() => {
          ready.current = true;
          setState('ready');
        }, ms);
      }}
      onPointerUp={release}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <i class="hold-bar" />
      <span>{state === 'ready' ? '손을 떼면 끝납니다' : label}</span>
    </button>
  );
}
