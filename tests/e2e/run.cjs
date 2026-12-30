// 실제 화면을 터치로 조작하는 검증. 먼저 빌드(dist)가 있어야 한다.
// 사용: node tests/e2e/run.cjs   (결과 화면 캡처는 E2E_OUT 폴더, 기본은 임시 폴더)
// 이름은 모두 "선수1" 같은 예시만 쓴다. 실제 명단을 넣지 말 것.
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BUILT = path.join(__dirname, '../../dist');
// 새 버전 배포를 흉내 내기 위해 빌드 결과를 복사해서 서비스한다
const DIST = fs.mkdtempSync(path.join(os.tmpdir(), 'gtfc-site-'));
const OUT = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'gtfc-e2e-'));
const BASE = '/gtfc-match-app/'; // GitHub Pages처럼 하위 경로에서 열리는지 함께 확인
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

const results = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
}
async function check(name, fn) {
  try {
    const detail = await fn();
    record(name, true, detail || '');
  } catch (e) {
    record(name, false, String(e && e.message ? e.message : e).split('\n').slice(0, 2).join(' '));
    if (page) await page.screenshot({ path: path.join(OUT, `FAIL-${results.length}.png`) }).catch(() => {});
  }
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}

function serve() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (!p.startsWith(BASE)) return void res.writeHead(404).end();
    p = p.slice(BASE.length) || 'index.html';
    const file = path.join(DIST, p);
    if (!file.startsWith(DIST) || !fs.existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---------- 화면 조작 도우미 ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
const tap = (sel) => page.locator(sel).first().tap();
const shot = (name) => page.screenshot({ path: path.join(OUT, name + '.png') });
const okBtn = '.cf .cf-btns .btn:last-child';
const altBtn = '.cf.dlg .cf-btns.three .btn:nth-child(2)';
const option = (text) => page.locator('.gs .gs-opt', { hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first();

async function readDb() {
  await sleep(120); // 자동 저장이 끝나기를 잠깐 기다린다
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('gtfc-match-app', 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const out = {};
          const t = db.transaction('kv', 'readonly');
          const c = t.objectStore('kv').openCursor();
          c.onsuccess = () => {
            if (c.result) {
              out[String(c.result.key)] = c.result.value;
              c.result.continue();
            }
          };
          t.oncomplete = () => {
            db.close();
            resolve(out);
          };
        };
      }),
  );
}
async function day() {
  const all = await readDb();
  return all['day:' + all.meta.currentId];
}
const typingFields = () => page.evaluate(() => document.querySelectorAll('input:not([type=file]), textarea').length);
let typingSeen = 0;
async function noTyping() {
  typingSeen += await typingFields();
}

async function touch(type, pts) {
  const c = page._cdp || (page._cdp = await page.context().newCDPSession(page));
  await c.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
}
async function center(sel) {
  const b = await page.locator(sel).first().boundingBox();
  if (!b) throw new Error('화면에서 찾지 못함: ' + sel);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
/** 손가락으로 끌기. midShot을 주면 손을 떼기 전 화면을 저장한다. */
async function drag(from, to, midShot) {
  await touch('touchStart', [from]);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 }]);
    await sleep(12);
  }
  if (midShot) await shot(midShot);
  await touch('touchEnd', []);
  await sleep(80);
}

async function register(kind, name) {
  await tap('[data-role="pick"]');
  await noTyping();
  if (kind !== 'member') await tap(`.np [data-tab="${kind}"]`);
  await tap(`.np [data-name="${name}"]`);
  await tap(okBtn);
  await page.locator('.np').waitFor({ state: 'detached' });
  // 출석 직후 알림이 떠 있어도 다음 사람이 누를 버튼을 가리지 않아야 한다
  const hit = await page.evaluate(() => {
    const b = document.querySelector('.app [data-role="pick"]');
    const t = document.querySelector('.toast');
    if (!b || !t) return false;
    const r = b.getBoundingClientRect(), q = t.getBoundingClientRect();
    return !(q.right < r.left || q.left > r.right || q.bottom < r.top || q.top > r.bottom);
  });
  if (hit) toastOverlap++;
}
let toastOverlap = 0;
async function setStatus(row, type, from) {
  await tap(`.app [data-row="${row}"] .c-name`);
  await tap(`.pm [data-status="${type}"]`);
  await option(`${from}경기부터`).tap();
  await page.locator('.pm .dlg-head .btn').tap();
}
async function distribute() {
  await tap('[data-role="auto"]');
  await sleep(60);
  if (await page.locator('.cf').count()) {
    // 직접 고른 칸이 있으면 "전부 새로 분배"를 고른다
    if (await page.locator(altBtn).count()) await tap(altBtn);
    else await tap(okBtn);
  }
  await sleep(60);
}

// ---------- 규칙 점검 ----------
const available = (a, no) => (a.status.type === 'late' ? no >= a.status.from : a.status.type === 'early' ? no < a.status.from : true);
function lineupReport(d) {
  const fields = [];
  for (let i = 0; i < d.matchCount; i++) {
    const m = d.matches[i];
    const avail = d.attendees.filter((a) => available(a, i + 1)).length;
    expect(m.field.length === Math.min(10, Math.max(0, avail - 1)), `${i + 1}경기 필드 ${m.field.length}명 (가능 ${avail}명)`);
    expect(!!m.gk === avail >= 1, `${i + 1}경기 GK 없음`);
    expect(new Set([...m.field, m.gk]).size === m.field.length + 1, `${i + 1}경기 중복 배정`);
    for (const id of [...m.field, m.gk]) expect(available(d.attendees.find((a) => a.id === id), i + 1), `${i + 1}경기에 늦참·조퇴 선수가 들어감`);
    fields.push(`${m.field.length}+GK`);
  }
  const full = d.attendees.filter((a) => a.status.type === 'normal');
  const counts = full.map((a) => d.matches.slice(0, d.matchCount).filter((m) => m.field.includes(a.id)).length);
  const min = Math.min(...counts);
  const max = Math.max(...counts);
  expect(max - min <= 1, `출전 수 차이 ${max - min}`);
  let cons = 0;
  for (const a of full) {
    let prev = false;
    for (let i = 0; i < d.matchCount; i++) {
      const rest = d.matches[i].gk !== a.id && !d.matches[i].field.includes(a.id);
      if (rest && prev) cons++;
      prev = rest;
    }
  }
  return `필드 ${fields.join(' / ')} · 끝까지 뛰는 선수 출전 ${min}~${max}경기 · 연속 대기 ${cons}회`;
}
function consistent(d) {
  const ids = new Set(d.attendees.map((a) => a.id));
  expect(ids.size === d.attendees.length, '출석 중복');
  let gt = 0;
  for (const m of d.matches.slice(0, d.matchCount)) {
    expect(m.goals.length === m.gt, `득점 ${m.gt} ≠ 득점자 줄 ${m.goals.length}`);
    gt += m.gt;
    for (const id of [...m.field, ...(m.gk ? [m.gk] : [])]) expect(ids.has(id), '라인업에 없는 사람');
    for (const r of m.refs) expect(!r || r.startsWith('@') || ids.has(r), '심판에 없는 사람');
    for (const g of m.goals) for (const v of [g.scorer, g.assist]) expect(!v || v.startsWith('@') || ids.has(v), '기록에 없는 사람');
    expect(Object.keys(m.pos).sort().join() === [...m.field, ...(m.gk ? [m.gk] : [])].sort().join(), '말 위치와 출전 선수가 다름');
  }
  return gt;
}

const ROSTER_ROWS = [
  ['구분', '이름', '등번호'],
  ...Array.from({ length: 40 }, (_, i) => ['회원', `선수${i + 1}`, String(i + 1)]),
  ...Array.from({ length: 6 }, (_, i) => ['용병', `지인${i + 1}`]),
  ['상대팀', '상대팀A'], ['상대팀', '상대팀B'], ['상대팀', '상대팀C'],
  ['경기장', '수원월드컵보조 인조1'], ['경기장', '수원월드컵보조 인조2'],
];
// 출석 순서: 회원·자주 오는 용병·새 용병을 섞는다 (회원 18, 용병 4, 새 용병 8 = 30명)
const ORDER = [];
{
  let m = 0, r = 0, g = 0;
  for (let i = 0; i < 30; i++) {
    if (i % 7 === 4 && r < 4) ORDER.push(['regular', `지인${++r}`]);
    else if (i % 4 === 2 && g < 8) ORDER.push(['guest', `용병${++g}`]);
    else if (m < 18) ORDER.push(['member', `선수${(m++ * 7) % 40 + 1}`]);
    else ORDER.push(['guest', `용병${++g}`]);
  }
}

(async () => {
  if (!fs.existsSync(path.join(BUILT, 'sw.js'))) throw new Error('dist가 없습니다. 먼저 빌드하세요.');
  fs.cpSync(BUILT, DIST, { recursive: true });
  // 앱에 들어 있는 기본 명단은 검증용으로 비워 두고 시작한다(실제 명단에 기대지 않는다). 아래에서 새 버전과 함께 바꿔 본다.
  fs.writeFileSync(path.join(DIST, 'roster.csv'), '구분,이름,등번호\r\n');
  // 받는 주소도 비운다: 검증이 실제 받는 주소로 요청을 보내면 안 된다(업로드 검증은 가짜 주소를 따로 넣는다)
  fs.writeFileSync(path.join(DIST, 'upload.json'), JSON.stringify({ url: '' }));
  const server = await serve();
  const url = `http://127.0.0.1:${server.address().port}${BASE}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gtfc-profile-'));
  const rosterCsv = Buffer.from('\ufeff' + ROSTER_ROWS.map((r) => r.join(',')).join('\r\n'), 'utf8');
  const launch = () => chromium.launchPersistentContext(profile, {
      viewport: { width: 1280, height: 800 },
      hasTouch: true,
      acceptDownloads: true,
      deviceScaleFactor: 1,
      // 한글 파일 이름이 깨지지 않도록 태블릿과 같은 UTF-8 환경으로 연다
      env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
    });
  let ctx = await launch();
  page = ctx.pages()[0] || (await ctx.newPage());
  const errors = [];
  const watch = (p) => {
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  };
  watch(page);
  ctx.setDefaultTimeout(8000);

  // ===== 1. 새 태블릿: 명단 없이 열기 → 명단 불러오기 =====
  await page.goto(url);
  await check('새 태블릿: 명단이 없으면 첫 화면에서 불러오기를 안내', async () => {
    await page.locator('.cf', { hasText: '명단이 비어 있습니다' }).waitFor();
    await shot('01-first-run');
  });
  await check('명단 없이 시작해도 용병1~용병10으로 출석 가능', async () => {
    await tap('.cf .cf-btns .btn:first-child'); // 명단 없이 시작
    await tap('[data-role="pick"]');
    expect((await page.locator('.np [data-name]').count()) === 10, '새 용병 10명이 보이지 않음');
    await tap('.np [data-name="용병1"]');
    await tap(okBtn);
    expect((await day()).attendees.length === 1, '출석이 저장되지 않음');
    await tap('.toast-btn'); // 방금 한 출석을 취소
    expect((await day()).attendees.length === 0, '출석 취소가 되지 않음');
  });
  await check('명단 파일 불러오기 (회원 40, 용병 6, 상대 팀 3, 경기장 2)', async () => {
    await tap('[data-role="admin"]');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tap('[data-role="import-roster"]')]);
    // 카카오톡으로 받은 파일을 고르는 상황: 파일 내용을 그대로 넘긴다
    await chooser.setFiles({ name: '명단.csv', mimeType: 'text/csv', buffer: rosterCsv });
    await page.locator('.toast', { hasText: '명단을 불러왔습니다' }).waitFor();
    const r = (await readDb()).roster;
    expect(r.members.length === 40 && r.regulars.length === 6 && r.opponents.length === 3 && r.venues.length === 2, JSON.stringify([r.members.length, r.regulars.length, r.opponents.length, r.venues.length]));
    expect(Object.keys(r.numbers).length === 40 && r.numbers['선수7'] === '7', `등번호 ${Object.keys(r.numbers).length}명`);
    await shot('02-roster-imported');
    await tap('.ad .dlg-head > .btn');
  });
  await check('관리 → 명단에서 등번호 넣기·지우기', async () => {
    await tap('[data-role="admin"]');
    await tap('[data-list="regulars"]');
    await tap('.ad-chip[data-name="지인1"]');
    await option('등번호 넣기').tap();
    await page.locator('.tp .input').fill('10번');
    expect((await page.locator('.tp .input').inputValue()) === '10', '숫자가 아닌 글자가 들어감');
    await tap('.tp .btn.primary');
    await page.locator('.ad-chip[data-name="지인1"] i', { hasText: '10' }).waitFor();
    expect((await readDb()).roster.numbers['지인1'] === '10', '등번호가 저장되지 않음');
    await tap('.ad-chip[data-name="지인2"]');
    await option('등번호 넣기').tap();
    await page.locator('.tp .input').fill('5');
    await tap('.tp .btn.primary');
    await page.locator('.ad-chip[data-name="지인2"] i').waitFor();
    await tap('.ad-chip[data-name="지인2"]');
    await option('등번호 5').tap();
    await page.locator('.tp .input').fill('');
    await tap('.tp .btn.primary');
    await page.locator('.ad-chip[data-name="지인2"] i').waitFor({ state: 'detached' });
    const n = (await readDb()).roster.numbers;
    expect(n['지인1'] === '10' && !('지인2' in n), JSON.stringify([n['지인1'], n['지인2']]));
    await shot('02b-roster-numbers');
    await tap('.ad .dlg-head > .btn');
    return '지인1 → 10번 · 지인2는 넣었다가 지움';
  });

  // ===== 2. 경기 정보: 드롭다운만으로 =====
  await check('경기 정보를 드롭다운으로만 설정 (상대 팀, 시간, 경기 수)', async () => {
    await tap('[data-role="opponent"]');
    await noTyping();
    await shot('03-dropdown-opponent');
    await option('상대팀A').tap();
    await tap('[data-role="time"]');
    await option('07:00~09:00').tap();
    await tap('[data-role="time"]');
    await option('06:00~09:00').tap();
    // 새 경기일의 기본은 6경기, 11대11이다. 아래 검증은 5경기 기준이라 드롭다운으로 5경기로 바꾼다
    const first = await day();
    expect(first.matchCount === 6 && first.teamSize === 11, `기본값이 6경기·11대11이 아님: ${first.matchCount}경기, ${first.teamSize}명`);
    await tap('[data-role="count"]');
    await option('5경기').tap();
    const d = await day();
    expect(d.opponent === '상대팀A' && d.time === '06:00~09:00' && d.matchCount === 5 && d.venue === '수원월드컵보조 인조1', JSON.stringify([d.opponent, d.time, d.matchCount, d.venue]));
  });

  // ===== 3. 출석 11명 → 상태 지정 → 분배, 이후 14 / 16 / 22 / 30명 =====
  let n = 0;
  const addUntil = async (target) => {
    while (n < target) {
      await register(ORDER[n][0], ORDER[n][1]);
      n++;
    }
  };
  await check('출석: 이미 출석한 이름은 목록에서 사라져 중복 등록 불가', async () => {
    await addUntil(3);
    await tap('[data-role="pick"]');
    for (const [kind, name] of ORDER.slice(0, 3)) {
      if (kind !== 'member') await tap(`.np [data-tab="${kind}"]`);
      expect((await page.locator(`.np [data-name="${name}"]`).count()) === 0, `${name}이 다시 보임`);
    }
    await tap('.np .dlg-head > .btn');
  });
  await addUntil(11);
  await check('늦참 1명 + 조퇴 3명 지정 (이름 터치 → 상태 → 경기 번호)', async () => {
    await setStatus(11, 'late', 2);
    await setStatus(2, 'early', 3);
    await setStatus(5, 'early', 4);
    await setStatus(8, 'early', 5);
    const d = await day();
    expect(d.attendees.filter((a) => a.status.type === 'late').length === 1 && d.attendees.filter((a) => a.status.type === 'early').length === 3, '상태 저장 안 됨');
  });
  for (const target of [11, 14, 16, 22, 30]) {
    if (target === 22) {
      // 16명 → 22명은 "출석 받기" 화면에서 받는다
      await check('출석 받기 화면: 이름 선택만 되고 다른 정보는 바뀌지 않음', async () => {
        const before = await day();
        await tap('[data-role="attend"]');
        await page.locator('.full .mode-attend').waitFor();
        expect((await page.locator('.full [data-cell]:not([disabled])').count()) === 0, '라인업 칸이 눌림');
        expect((await page.locator('.full [data-score]:not([disabled]), .full [data-refs]:not([disabled]), .full [data-match]:not([disabled])').count()) === 0, '스코어·심판 칸이 눌림');
        expect((await page.locator('.full .c-name:not([disabled])').count()) === 0, '이름 메뉴가 열림');
        expect((await page.locator('.full [data-role="auto"], .full [data-role="end"]').count()) === 0, '운영 버튼이 보임');
        await page.locator('.full [data-cell="1-1"]').tap({ force: true }).catch(() => {});
        while (n < 22) {
          await page.locator('.full [data-role="pick"]').tap();
          if (ORDER[n][0] !== 'member') await tap(`.np [data-tab="${ORDER[n][0]}"]`);
          await tap(`.np [data-name="${ORDER[n][1]}"]`);
          await tap(okBtn);
          await page.locator('.np').waitFor({ state: 'detached' });
          n++;
        }
        await shot('06-attend-mode');
        const after = await day();
        const info = (d) => JSON.stringify([d.date, d.time, d.venue, d.opponent, d.matchCount, d.matches, d.attendees.slice(0, 16)]);
        expect(info(before) === info(after), '출석 외의 정보가 바뀜');
        expect(after.attendees.length === 22, `출석 ${after.attendees.length}명`);
        // 짧게 누르면 끝나지 않고, 길게 눌러야 끝난다
        await tap('.full .hold');
        expect((await page.locator('.full').count()) === 1, '짧게 눌렀는데 끝남');
        const c = await center('.full .hold');
        await touch('touchStart', [c]);
        await sleep(1300);
        await touch('touchEnd', []);
        await page.locator('.full').waitFor({ state: 'detached' });
        await sleep(500);
        expect((await day()).attendees.length === 22, '끝내는 순간 아래 화면의 버튼이 눌림');
        expect((await page.locator('.lt-foot .btn.warn', { hasText: '다시 분배' }).count()) === 1, '"다시 분배" 표시가 없음');
      });
    } else {
      await addUntil(target);
    }
    await check(`자동 분배: 출석 ${target}명 (늦참 1 + 조퇴 3)`, async () => {
      await distribute();
      const d = await day();
      expect(d.attendees.length === target, `출석 ${d.attendees.length}명`);
      const rep = lineupReport(d);
      consistent(d);
      await tap('[data-match="1"]');
      await shot(`04-distribute-${target}`);
      return rep;
    });
  }
  await check('출석 30명: 터치만으로 등록, 중복 없음, 31번째는 받지 않음', async () => {
    const d = await day();
    const keys = d.attendees.map((a) => a.kind + ':' + a.name);
    expect(d.attendees.length === 30 && new Set(keys).size === 30, `출석 ${d.attendees.length}명, 서로 다른 이름 ${new Set(keys).size}`);
    const by = (k) => d.attendees.filter((a) => a.kind === k).length;
    expect((await page.locator('.app [data-role="pick"]').count()) === 0, '31번째 이름 선택이 보임');
    expect(typingSeen === 0, '입력 칸이 나타남');
    expect(toastOverlap === 0, `출석 알림이 이름 선택 버튼을 ${toastOverlap}번 가림`);
    return `회원 ${by('member')} · 자주 오는 용병 ${by('regular')} · 새 용병 ${by('guest')} · 글자 입력 칸 0개`;
  });

  // ===== 4. 라인업 직접 고르기: 터치 순서 번호, 10명 제한, 취소 =====
  await check('라인업 선택: 누른 순서대로 번호가 붙고 10명에서 멈추며 취소 가능', async () => {
    // 4경기를 모두 비운 뒤 직접 고른다
    let d = await day();
    for (const id of [...d.matches[3].field]) {
      const row = d.attendees.findIndex((a) => a.id === id) + 1;
      await page.locator(`.app [data-cell="${row}-4"]`).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await tap(`.app [data-cell="${row}-4"]`);
    }
    d = await day();
    expect(d.matches[3].field.length === 0, '비우기 실패');
    const gkRow = d.attendees.findIndex((a) => a.id === d.matches[3].gk) + 1;
    const rows = [];
    for (let r = 30; r >= 1 && rows.length < 11; r--) if (r !== gkRow && available(d.attendees[r - 1], 4)) rows.push(r);
    for (const r of rows.slice(0, 10)) {
      await page.locator(`.app [data-cell="${r}-4"]`).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await tap(`.app [data-cell="${r}-4"]`);
    }
    d = await day();
    expect(d.matches[3].field.join() === rows.slice(0, 10).map((r) => d.attendees[r - 1].id).join(), '번호가 누른 순서와 다름');
    await page.locator(`.app [data-cell="${rows[10]}-4"]`).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await tap(`.app [data-cell="${rows[10]}-4"]`); // 11번째
    await page.locator('.toast.warn', { hasText: '10명' }).waitFor();
    expect((await day()).matches[3].field.length === 10, '11명이 선택됨');
    await shot('05-pick-order');
    await tap(`.app [data-cell="${rows[2]}-4"]`); // 3번째로 고른 사람 취소
    d = await day();
    expect(d.matches[3].field.length === 9 && d.matches[3].field[2] === d.attendees[rows[3] - 1].id, '취소 뒤 번호가 당겨지지 않음');
    const cnt = await page.locator(`.app [data-row="${rows[0]}"] .c-cnt`).innerText();
    return `누적 출전 표시 예: ${cnt.replace(/\s+/g, '')} (4경기까지/전체)`;
  });
  await check('직접 고른 직후 말은 그라운드 맨 위에 붙어 모여 있고(가운데가 아님), 안 뛰는 선수는 그라운드 밖', async () => {
    const d = await day();
    const m = d.matches[3];
    expect(m.formation === '', '포메이션이 미지정이 아님: ' + m.formation);
    for (const id of m.field) expect(m.pos[id].y <= 26, '맨 위 두 줄이 아님: ' + JSON.stringify(m.pos[id]));
    // 10명을 고른 뒤 3번째를 취소했으므로 맨 윗줄에 4명, 그 아랫줄에 5명
    expect(['7:4', '26:5'].every((k) => m.field.filter((id) => m.pos[id].y === Number(k.split(':')[0])).length === Number(k.split(':')[1])), '위부터 채워지지 않음: ' + m.field.map((id) => m.pos[id].y).join());
    expect(new Set(m.field.map((id) => `${m.pos[id].x},${m.pos[id].y}`)).size === m.field.length, '말이 같은 자리에 겹침');
    expect((await page.locator('.pitch [data-id]').count()) === m.field.length + 1, '그라운드 위 말 수가 다름');
    const pitch = await page.locator('.pitch').boundingBox();
    const chips = await page.locator('.bench .chip').count();
    const first = await page.locator('.bench .chip').first().boundingBox();
    expect(first.y >= pitch.y + pitch.height, '대기 선수가 그라운드 안에 있음');
    await shot('05b-center-cluster');
    return `그라운드 안 ${m.field.length + 1}명 · 그라운드 밖 대기 ${chips}명`;
  });

  // ===== 5. 그라운드: 말 이동, 맞바꾸기, 교체, 드롭다운 (두 해상도) =====
  for (const [w, h] of [[1280, 800], [1180, 820]]) {
    await page.setViewportSize({ width: w, height: h });
    await sleep(150);
    const tag = `${w}x${h}`;
    await check(`${tag}: 화면이 잘리지 않음`, async () => {
      const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight }));
      expect(o.sw <= o.w && o.sh <= o.h, JSON.stringify(o));
      const foot = await page.locator('.lt-foot').boundingBox();
      expect(foot.y + foot.height <= h, '아래 버튼 줄이 잘림');
    });
    await check(`${tag}: 포메이션 드롭다운 → 자동 배치`, async () => {
      await tap('[data-match="2"]');
      await tap('.g-head .btn');
      await shot(`07-${tag}-dropdown`);
      await option(w === 1280 ? '4-3-3' : '3-5-2').tap();
      const m = (await day()).matches[1];
      expect(m.formation === (w === 1280 ? '4-3-3' : '3-5-2'), m.formation);
      const ys = new Set(m.field.map((id) => Math.round(m.pos[id].y)));
      expect(ys.size >= 3, '줄이 나뉘지 않음');
    });
    await check(`${tag}: 말을 끌어 위치 이동`, async () => {
      let m = (await day()).matches[1];
      const id = m.field[9];
      const pitch = await page.locator('.pitch').boundingBox();
      const to = { x: pitch.x + pitch.width * 0.5, y: pitch.y + pitch.height * 0.08 };
      await drag(await center(`.pitch [data-id="${id}"]`), to, `08-${tag}-drag`);
      m = (await day()).matches[1];
      expect(Math.abs(m.pos[id].x - 50) < 3 && Math.abs(m.pos[id].y - 8) < 3, JSON.stringify(m.pos[id]));
    });
    await check(`${tag}: 말을 다른 말 위에 놓으면 자리 맞바꿈`, async () => {
      let m = (await day()).matches[1];
      const [a, b] = m.field;
      const pa = m.pos[a], pb = m.pos[b];
      await drag(await center(`.pitch [data-id="${a}"]`), await center(`.pitch [data-id="${b}"]`));
      m = (await day()).matches[1];
      expect(JSON.stringify([m.pos[a], m.pos[b]]) === JSON.stringify([pb, pa]), '자리가 바뀌지 않음');
    });
    await check(`${tag}: 대기 선수를 뛰는 선수 위로 끌면 교체, 표에도 반영`, async () => {
      let d = await day();
      let m = d.matches[1];
      const out = m.field[4];
      const inn = await page.locator('.bench .chip').first().getAttribute('data-id');
      await drag(await center(`.bench [data-id="${inn}"]`), await center(`.pitch [data-id="${out}"]`), `09-${tag}-substitute`);
      d = await day();
      m = d.matches[1];
      expect(m.field[4] === inn && !m.field.includes(out), '교체되지 않음');
      const row = d.attendees.findIndex((a) => a.id === inn) + 1;
      await page.locator(`.app [data-cell="${row}-2"]`).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      expect((await page.locator(`.app [data-cell="${row}-2"] .cn`).innerText()) === '5', '표에 반영되지 않음');
      expect((await page.locator(`.bench [data-id="${out}"]`).count()) === 1, '나간 선수가 대기에 없음');
      consistent(d);
      await shot(`10-${tag}-after`);
    });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await sleep(200);
  await check('이전 경기 배치 가져오기', async () => {
    await tap('[data-match="3"]');
    await page.locator('.g-head .btn', { hasText: '이전 경기 배치' }).tap();
    const d = await day();
    expect(d.matches[2].formation === '3-5-2' && d.matches[2].formation === d.matches[1].formation, '포메이션이 넘어오지 않음');
    const same = d.matches[2].field.filter((id) => d.matches[1].field.includes(id));
    for (const id of same) expect(JSON.stringify(d.matches[2].pos[id]) === JSON.stringify(d.matches[1].pos[id]), '같은 선수의 위치가 다름');
    consistent(d);
  });
  await check('보여주기: 버튼으로 가로 전체 화면, 이름 36px 이상, 수정 불가', async () => {
    await tap('[data-match="2"]');
    // 말(유니폼 + 이름 타원)은 이름 길이와 상관없이 같은 크기이고, 이름은 타원 밖으로 나가지 않는다
    const tokens = (scope) =>
      page.evaluate((scope) => {
        const r1 = (v) => Math.round(v * 10) / 10;
        return [...document.querySelectorAll(scope + ' .pitch .tk')].map((tk) => {
          const c = tk.getBoundingClientRect();
          const pill = tk.querySelector('.tk-name');
          const nm = pill.querySelector('em');
          const pr = pill.getBoundingClientRect();
          const t = nm.getBoundingClientRect();
          return {
            w: r1(c.width),
            h: r1(c.height),
            pw: r1(pr.width),
            ph: r1(pr.height),
            spill: t.left < pr.left + 2 || t.right > pr.right - 2,
            units: parseFloat(tk.style.getPropertyValue('--u')),
            font: parseFloat(getComputedStyle(nm).fontSize),
            name: nm.textContent,
            no: tk.querySelector('.tk-no')?.textContent ?? '',
            kit: getComputedStyle(tk.querySelector('.tk-kit'), '::before').backgroundImage,
          };
        });
      }, scope);
    const numbers = (await readDb()).roster.numbers;
    const same = (list, where) => {
      expect(list.length === 11, `${where}: 말 ${list.length}개`);
      const f = list[0];
      expect(list.every((t) => t.w === f.w && t.h === f.h && t.pw === f.pw && t.ph === f.ph), `${where}: 말 크기가 서로 다름 ${JSON.stringify(list.map((t) => [t.w, t.h, t.pw]))}`);
      expect(list.every((t) => !t.spill), `${where}: 이름이 타원 밖으로 나감`);
      expect(list.every((t) => t.kit.includes('kit')), `${where}: 유니폼 그림이 없음`);
      // 등번호: 명단에 번호가 있는 선수는 그 번호, 없는 선수(새 용병 등)는 비워 둔다(GK는 "GK")
      expect(list.every((t) => t.no === (numbers[t.name] ?? '') || (t.no === 'GK' && !numbers[t.name])), `${where}: 등번호가 명단과 다름 ${JSON.stringify(list.map((t) => [t.name, t.no]))}`);
      expect(list.some((t) => /^\d+$/.test(t.no)), `${where}: 등번호가 보이는 말이 없음`);
    };
    same(await tokens('.app'), '편집 화면');
    await page.locator('.g-head .btn', { hasText: '보여주기' }).tap();
    await page.locator('.show').waitFor();
    const shown = await tokens('.show');
    same(shown, '보여주기');
    // 한글 3글자까지는 36px, 더 긴 이름만 줄어든다
    const size = Math.max(...shown.map((t) => t.font));
    expect(size >= 36, `이름 글자 ${size}px`);
    expect(shown.every((t) => t.units > 3 || t.font >= 36), `짧은 이름이 36px보다 작음 ${JSON.stringify(shown)}`);
    const before = JSON.stringify((await day()).matches[1].pos);
    const id = (await day()).matches[1].field[0];
    const c = await center(`.show [data-id="${id}"]`);
    await drag(c, { x: c.x + 150, y: c.y + 60 });
    expect(JSON.stringify((await day()).matches[1].pos) === before, '보여주기에서 말이 움직임');
    await shot('11-show');
    await page.locator('.show .btn').tap();
    return `이름 글자 ${size}px · 말 ${shown[0].w}x${shown[0].h}px(모두 같은 크기) · 등번호 ${shown.filter((t) => /^\d+$/.test(t.no)).length}명`;
  });
  await check('크게 보기: 22명 × 6경기를 스크롤 없이, 칸 수정 가능', async () => {
    await tap('[data-role="count"]');
    await option('6경기').tap();
    await tap('[data-role="big"]');
    await page.locator('.full .mode-big').waitFor();
    const fit = await page.evaluate(() => {
      const rows = document.querySelector('.full .lt-rows');
      const r22 = document.querySelector('.full [data-row="22"]').getBoundingClientRect();
      const box = rows.getBoundingClientRect();
      return { visible: r22.bottom <= box.bottom + 0.5, cols: document.querySelectorAll('.full [data-row="1"] [data-cell]').length, h: Math.round(r22.height) };
    });
    expect(fit.visible && fit.cols === 6, JSON.stringify(fit));
    await shot('12-big');
    await page.locator('.full .lt-bar .btn').tap();
    return `22번째 줄까지 보임 · 줄 높이 ${fit.h}px`;
  });

  // ===== 6. 6경기 기록 =====
  await distribute();
  const SCORES = [[2, 1], [0, 0], [8, 3], [1, 2], [3, 3], [1, 0]];
  await check('6경기 스코어·득점자·도움 입력 (득점 수 = 득점자 줄 수 = 합계)', async () => {
    let total = 0, opp = 0;
    for (let i = 0; i < 6; i++) {
      await tap(`.app [data-score="${i + 1}"]`);
      await noTyping();
      await tap(`.sd [data-pad="gt-${SCORES[i][0]}"]`);
      await tap(`.sd [data-pad="opp-${SCORES[i][1]}"]`);
      expect((await page.locator('.sd .g-row').count()) === SCORES[i][0], `${i + 1}경기 득점자 줄 수`);
      for (let g = 1; g <= SCORES[i][0]; g++) {
        if (i === 2 && g === 8) continue; // 한 줄은 일부러 "미지정"으로 둔다
        await tap(`.sd [data-scorer="${g}"]`);
        if (i === 4 && g === 3) await option('상대 자책골').tap();
        else await page.locator('.gs .gs-opt').nth((g * 3) % 10).tap();
        if (i === 4 && g === 3) {
          expect(await page.locator(`.sd [data-assist="${g}"]`).isDisabled(), '자책골인데 도움을 고를 수 있음');
          continue;
        }
        await tap(`.sd [data-assist="${g}"]`);
        if (g % 2) await option('없음').tap();
        else await page.locator('.gs .gs-opt').nth(2 + ((g * 5) % 9)).tap();
      }
      if (i === 2) {
        const m = await page.evaluate(() => {
          const r = document.querySelector('.sd .sd-right');
          const hs = [...document.querySelectorAll('.sd .g-row .sel-btn')].map((b) => b.getBoundingClientRect().height);
          const dlg = document.querySelector('.sd').getBoundingClientRect();
          return { scroll: r.scrollHeight > r.clientHeight + 1, minH: Math.min(...hs), inView: dlg.top >= 0 && dlg.bottom <= innerHeight };
        });
        expect(!m.scroll && m.minH >= 48 && m.inView, '8골 화면: ' + JSON.stringify(m));
        await shot('13-score-8goals');
      }
      total += SCORES[i][0];
      opp += SCORES[i][1];
      const d = await day();
      expect(consistent(d) === total, '합계 불일치');
      expect((await page.locator('[data-role="total"]').innerText()).replace(/\s+/g, '') === `${total}:${opp}`, '위쪽 합계 스코어 불일치');
      if (i < 5) await tap('.sd [data-role="confirm-match"]');
      await tap('.sd .dlg-head > .btn');
    }
    const d = await day();
    expect(d.matches[2].goals[7].scorer === '', '미지정 줄이 없음');
    return `합계 ${total} : ${opp} · 득점자 줄 ${d.matches.slice(0, 6).reduce((s, m) => s + m.goals.length, 0)}개`;
  });
  await check('표에 득점·도움 표시: 이름 옆은 그날 합계, 경기 칸은 그 경기 것', async () => {
    const d = await day();
    const seen = await page.evaluate(() =>
      [...document.querySelectorAll('.app .lt-row')].map((row) => {
        const num = (el, k) => (el ? Number(el.dataset[k]) : 0);
        return {
          g: num(row.querySelector('.c-name .ga.g'), 'g'),
          a: num(row.querySelector('.c-name .ga.a'), 'a'),
          cells: [...row.querySelectorAll('.cell')].map((c) => [num(c.querySelector('.ga.g'), 'g'), num(c.querySelector('.ga.a'), 'a')]),
          cut: row.querySelector('.c-name .nm').scrollWidth > row.querySelector('.c-name .nm').clientWidth + 0.5,
        };
      }),
    );
    let scorers = 0;
    let assisters = 0;
    d.attendees.forEach((a, r) => {
      const per = d.matches.slice(0, d.matchCount).map((m) => [m.goals.filter((x) => x.scorer === a.id).length, m.goals.filter((x) => x.assist === a.id).length]);
      const g = per.reduce((s, x) => s + x[0], 0);
      const as = per.reduce((s, x) => s + x[1], 0);
      if (g) scorers++;
      if (as) assisters++;
      expect(seen[r].g === g && seen[r].a === as, `${r + 1}번 이름 옆 표시가 기록과 다름: ${seen[r].g}/${seen[r].a} ≠ ${g}/${as}`);
      expect(JSON.stringify(seen[r].cells) === JSON.stringify(per), `${r + 1}번 경기 칸 표시가 기록과 다름`);
      expect(!seen[r].cut, `${r + 1}번 이름이 잘림`);
    });
    expect(scorers > 0 && assisters > 0, '득점자·도움 기록이 없어 확인할 수 없음');
    await shot('10b-goal-marks');
    return `득점 ${scorers}명 · 도움 ${assisters}명 표시`;
  });
  await check('경기 띠: 띠끼리 붙지 않고, 머리칸의 이름표·상태 표시("GK 없음"까지)가 칸 안에 들어간다', async () => {
    const r = await page.evaluate(() => {
      const hs = [...document.querySelectorAll('.app .hc.mno[data-match]')];
      const inner = (h) => { const c = h.getBoundingClientRect(), s = getComputedStyle(h); return { left: c.left + parseFloat(s.paddingLeft), right: c.right - parseFloat(s.paddingRight) }; };
      let gap = 99, room = 99;
      for (let i = 1; i < hs.length; i++) gap = Math.min(gap, inner(hs[i]).left - inner(hs[i - 1]).right);
      // 가장 긴 상태 표시를 모든 칸에 넣어 본다
      const added = [];
      for (const h of hs) if (!h.querySelector('.tag')) { const t = document.createElement('span'); t.className = 'tag warn'; t.textContent = 'GK 없음'; h.querySelector('.mpill').append(t); added.push(t); }
      for (const h of hs) { const b = inner(h), p = h.querySelector('.mpill').getBoundingClientRect(); room = Math.min(room, p.left - b.left, b.right - p.right); }
      added.forEach((t) => t.remove());
      const sel = document.querySelector('.app .cell.sel');
      return { n: hs.length, gap, room, clip: getComputedStyle(sel).backgroundClip, circle: getComputedStyle(document.querySelector('.app .cn')).backgroundColor };
    });
    expect(r.gap >= 3.5, `띠 사이 틈 ${r.gap}`);
    expect(r.room >= 0, `머리칸 밖으로 ${-r.room}px 넘침`);
    expect(r.clip === 'content-box', '칸 배경이 띠 모양으로 잘리지 않음');
    expect(r.circle !== 'rgb(255, 255, 255)', '순번 원이 흰색');
    return `${r.n}경기 · 띠 사이 ${r.gap.toFixed(1)}px · 머리칸 여유 ${r.room.toFixed(1)}px`;
  });
  await check('득점을 줄이면 입력한 줄이 사라진다고 확인을 받음', async () => {
    await tap('.app [data-score="6"]');
    await tap('.sd [data-pad="gt-3"]');
    await tap('.sd [data-scorer="3"]');
    await page.locator('.gs .gs-opt').nth(1).tap();
    await tap('.sd [data-pad="gt-1"]');
    await page.locator('.cf', { hasText: '줄일까요' }).waitFor();
    await tap('.cf .cf-btns .btn:first-child'); // 취소
    expect((await day()).matches[5].gt === 3, '취소했는데 줄어듦');
    await tap('.sd [data-pad="gt-1"]');
    await tap(okBtn);
    const d = await day();
    expect(d.matches[5].gt === 1 && d.matches[5].goals.length === 1, '줄이기 실패');
    await tap('.sd .dlg-head > .btn');
  });
  await check('확정한 경기는 라인업·기록·말이 잠기고, 풀면 다시 수정 가능', async () => {
    let d = await day();
    const before = JSON.stringify(d.matches[0]);
    const row = d.attendees.findIndex((a) => !d.matches[0].field.includes(a.id) && d.matches[0].gk !== a.id && available(a, 1)) + 1;
    await page.locator(`.app [data-cell="${row}-1"]`).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await tap(`.app [data-cell="${row}-1"]`);
    const c = await center(`.pitch [data-id="${d.matches[0].field[0]}"]`);
    await drag(c, { x: c.x + 80, y: c.y + 40 });
    await tap('.app [data-score="1"]');
    expect(await page.locator('.sd [data-pad="gt-5"]').isDisabled(), '확정 경기 스코어가 눌림');
    expect(JSON.stringify((await day()).matches[0]) === before, '확정 경기가 바뀜');
    await tap('.sd [data-role="confirm-match"]'); // 확정 풀기
    await tap('.sd [data-pad="opp-2"]');
    expect((await day()).matches[0].opp === 2, '풀었는데 수정 안 됨');
    await tap('.sd [data-pad="opp-1"]');
    await tap('.sd [data-role="confirm-match"]');
    await tap('.sd .dlg-head > .btn');
  });
  await check('심판·GK 지정 (한 창에서 주심·부심1·부심2·GK)', async () => {
    await tap('.app [data-refs="6"]');
    await tap('.rd [data-ref="0"]');
    const labels = await page.locator('.gs .gs-opt').allInnerTexts();
    const firstGroup = await page.locator('.gs .gs-group').first().innerText();
    expect(labels[0] === '없음' && labels[1] === '상대 팀' && firstGroup.includes('쉬는'), '없음·상대 팀·쉬는 선수 순서가 아님: ' + labels.slice(0, 3).join(','));
    await page.locator('.gs .gs-opt').nth(2).tap(); // 쉬는 선수 중 첫 번째
    await tap('.rd [data-ref="1"]');
    await option('상대 팀').tap();
    const d = await day();
    expect(d.matches[5].refs[0] && d.matches[5].refs[1] === '@opp' && d.matches[5].refs[2] === '', JSON.stringify(d.matches[5].refs));
    await shot('14-refs');
    await tap('.rd .dlg-head > .btn');
  });

  // ===== 7. 삭제 · 순번 이동 · 되돌리기 =====
  await check('출석자 삭제: 확인 후 삭제, 라인업·기록이 어긋나지 않음', async () => {
    let d = await day();
    const m = d.matches[5];
    const scorer = m.goals[0].scorer;
    const row = d.attendees.findIndex((a) => a.id === scorer) + 1;
    await page.locator(`.app [data-row="${row}"]`).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await tap(`.app [data-row="${row}"] .c-name`);
    await tap('.pm [data-role="delete"]');
    await page.locator('.cf', { hasText: '라인업이나 기록' }).waitFor();
    await tap(okBtn);
    d = await day();
    expect(d.attendees.length === 29 && !d.attendees.some((a) => a.id === scorer), '삭제되지 않음');
    expect(d.matches[5].goals[0].scorer === '' && d.matches[5].gt === 1, '기록 처리 오류');
    const total = consistent(d);
    expect((await page.locator('[data-role="total"]').innerText()).startsWith(String(total)), '합계가 달라짐');
    return `29명 · 합계 ${total}골 유지 · 삭제된 선수의 득점은 "미지정"`;
  });
  await check('되돌리기: 방금 삭제한 출석자가 원래 자리로 복구', async () => {
    await tap('[data-role="undo"]');
    const d = await day();
    expect(d.attendees.length === 30 && d.matches[5].goals[0].scorer !== '', '복구되지 않음');
    consistent(d);
  });
  await check('순번 이동: 뒤 순번이 밀리고 라인업·기록은 같은 사람을 가리킴', async () => {
    let d = await day();
    const id = d.attendees[19].id;
    const matches = JSON.stringify(d.matches);
    await page.locator('.app [data-row="20"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await tap('.app [data-row="20"] .c-name');
    await tap('.pm [data-role="move"]');
    await option('3번').tap();
    d = await day();
    expect(d.attendees[2].id === id && d.attendees.length === 30, '이동되지 않음');
    expect(JSON.stringify(d.matches) === matches, '라인업·기록이 바뀜');
    consistent(d);
    await tap('.pm .dlg-head > .btn');
  });

  // ===== 8. 오프라인 =====
  await check('오프라인 사용 준비 완료 표시 + 앱 버전 표시', async () => {
    await tap('[data-role="admin"]');
    await tap('.ad [data-tab="app"]');
    await page.locator('[data-role="offline-state"]', { hasText: '오프라인 사용 준비 완료' }).waitFor({ timeout: 15000 });
    const v = (await page.locator('[data-role="version"]').innerText()).trim();
    await shot('15-app-info');
    await tap('.ad .dlg-head > .btn');
    return `버전 ${v.replace(/\s+/g, ' ')}`;
  });
  await check('홈 화면 설치: 브라우저가 설치할 수 있다고 알리면 버튼이 보이고, 누르면 설치 창을 띄운다', async () => {
    await tap('[data-role="admin"]');
    await tap('.ad [data-tab="app"]');
    expect((await page.locator('[data-role="install"]').count()) === 0, '설치 신호가 없는데 버튼이 보임');
    expect((await page.locator('[data-role="install-state"]').innerText()).includes('브라우저로 여는 중'), '상태 표시가 다름');
    // 브라우저가 보내는 설치 신호를 흉내 낸다(실제 설치 창은 띄울 수 없다)
    await page.evaluate(() => {
      window.__prompted = 0;
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = () => { window.__prompted++; return Promise.resolve(); };
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
      window.__prevented = e.defaultPrevented;
    });
    await page.locator('[data-role="install"]').waitFor({ timeout: 3000 });
    await shot('15b-install-button');
    const box = await page.locator('[data-role="install"]').boundingBox();
    expect(box.height >= 44, `버튼 높이 ${box.height}`);
    await tap('[data-role="install"]');
    await page.locator('[data-role="install-state"]', { hasText: '설치됨' }).waitFor({ timeout: 3000 });
    const r = await page.evaluate(() => ({ prompted: window.__prompted, prevented: window.__prevented }));
    expect(r.prompted === 1 && r.prevented, `설치 창 호출 ${r.prompted}회, 기본 안내 막음 ${r.prevented}`);
    expect((await page.locator('[data-role="install"]').count()) === 0, '설치한 뒤에도 버튼이 남음');
    await page.locator('.toast').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
    await tap('.ad .dlg-head > .btn');
  });
  const snapshot = JSON.stringify(await readDb());
  await check('인터넷을 끊고 다시 열어도 화면과 데이터가 그대로', async () => {
    await ctx.setOffline(true);
    await page.reload();
    await page.locator('.app [data-row="30"]').waitFor();
    expect(JSON.stringify(await readDb()) === snapshot, '데이터가 달라짐');
    expect(await page.evaluate(() => document.fonts.check('16px Pretendard')), '글꼴이 없음');
  });
  await check('오프라인에서 입력 → 브라우저를 완전히 껐다 켜도 유지', async () => {
    await tap('.app [data-score="6"]');
    await tap('.sd [data-pad="opp-4"]');
    await tap('.sd .dlg-head > .btn');
    await sleep(200);
    await ctx.close();
    ctx = await launch();
    await ctx.setOffline(true);
    ctx.setDefaultTimeout(8000);
    page = ctx.pages()[0] || (await ctx.newPage());
    watch(page);
    await page.goto(url);
    await page.locator('.app [data-row="30"]').waitFor();
    const d = await day();
    expect(d.matches[5].opp === 4 && d.attendees.length === 30, '재시작 뒤 데이터가 다름');
    expect((await page.locator('.app [data-score="6"]').innerText()).replace(/\s+/g, '') === '1:4', '화면 표시가 다름');
    await shot('16-offline-restart');
  });
  await check('갑자기 꺼짐: 입력 직후 강제 종료해도 다시 켜면 입력과 보던 화면이 그대로', async () => {
    // 저장이 "디스크 기록 확인" 방식으로 나가는지 본다
    await page.evaluate(() => {
      window.__dur = [];
      const orig = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (s, mode, o) {
        const t = orig.call(this, s, mode, o);
        if (mode === 'readwrite') window.__dur.push(t.durability);
        return t;
      };
    });
    await tap('.app [data-score="6"]');
    await tap('.sd [data-pad="opp-5"]');
    await tap('.sd .dlg-head > .btn');
    await tap('[data-role="big"]');
    await page.locator('.full').waitFor();
    const dur = await page.evaluate(() => window.__dur);
    expect(dur.length >= 2 && dur.every((d) => d === 'strict'), `저장 방식: ${dur.join(',')}`);
    await sleep(150);
    // 전원이 끊긴 것처럼 브라우저를 정리할 틈 없이 죽인다
    try {
      require('child_process').execSync(`pkill -9 -f -- "--user-data-dir=${profile}"`);
    } catch {
      /* 이미 꺼졌으면 넘어간다 */
    }
    await ctx.close().catch(() => {});
    await sleep(300);
    ctx = await launch();
    await ctx.setOffline(true);
    ctx.setDefaultTimeout(8000);
    page = ctx.pages()[0] || (await ctx.newPage());
    watch(page);
    await page.goto(url);
    await page.locator('.full [data-row="30"]').waitFor();
    const d = await day();
    expect(d.matches[5].opp === 5 && d.attendees.length === 30, '강제 종료 뒤 데이터가 다름');
    expect((await readDb()).meta.view === 'big', '보던 화면이 저장되지 않음');
    await shot('16b-crash-restore');
    await tap('.full .lt-bar .btn');
    await page.locator('.full').waitFor({ state: 'detached' });
    await sleep(150);
    expect((await readDb()).meta.view === 'main', '닫은 뒤 화면이 저장되지 않음');
    await tap('.app [data-score="6"]');
    await tap('.sd [data-pad="opp-4"]');
    await tap('.sd .dlg-head > .btn');
    return `저장 ${dur.length}회 모두 strict`;
  });
  await check('저장 실패: 기기에 저장하지 못하면 빨간 알림으로 알린다', async () => {
    await page.evaluate(() => {
      window.__put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () {
        throw new DOMException('quota', 'QuotaExceededError');
      };
    });
    const was = (await readDb()).meta.sel; // 선택한 경기(0부터). 끝나면 원래대로 돌려놓는다
    const other = was === 0 ? 1 : 0;
    await tap(`.app [data-match="${other + 1}"]`);
    const t = page.locator('.toast.warn', { hasText: '저장하지 못했습니다' });
    await t.waitFor();
    // 일부러 낸 저장 실패 한 건만 "실행 중 오류" 목록에서 뺀다
    const made = errors.filter((e) => e.includes('저장 실패') && e.includes('QuotaExceededError'));
    expect(made.length === 1, `저장 실패 기록 ${made.length}건`);
    errors.splice(errors.indexOf(made[0]), 1);
    expect((await readDb()).meta.sel === was, '실패해야 할 저장이 들어감');
    await shot('16c-save-failed');
    await page.evaluate(() => {
      IDBObjectStore.prototype.put = window.__put;
    });
    await tap(`.app [data-match="${was + 1}"]`);
    await sleep(200);
    expect((await readDb()).meta.sel === was, '다시 저장되지 않음');
    await t.waitFor({ state: 'detached', timeout: 10000 });
  });

  // ===== 9. 경기 종료 · 결과 파일 · 결과 화면 (오프라인 상태 그대로) =====
  let firstId = '';
  await check('경기 종료: 빠진 항목을 알려줌', async () => {
    await tap('[data-role="end"]');
    const items = await page.locator('.ed .ed-list li').allInnerTexts();
    expect(items.some((t) => t.includes('확정하지 않은 경기: 6경기')) && items.some((t) => t.includes('3경기: 득점자 미지정 1골')), items.join(' / '));
    await shot('17-end');
    return items.slice(0, 4).join(' / ');
  });
  const parse = (file) => {
    const buf = fs.readFileSync(file);
    expect(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf, 'BOM 없음');
    return buf.toString('utf8').slice(1).split('\r\n').filter(Boolean).map((l) => l.split(','));
  };
  await check('결과 파일 저장 (오프라인, CSV 1개, 고유번호·수정 1차)', async () => {
    expect((await page.locator('[data-role="send-result"]').count()) === 0, '받는 주소가 없는데 보내기 버튼이 보임');
    const [dl] = await Promise.all([page.waitForEvent('download'), tap('[data-role="save-result"]')]);
    const name = dl.suggestedFilename();
    const file = path.join(OUT, 'result-1.csv');
    await dl.saveAs(file);
    const rows = parse(file);
    const info = Object.fromEntries(rows.filter((r) => r[0] === '정보').map((r) => [r[1], r[2]]));
    const d = await day();
    firstId = d.id;
    expect(/^GTFC_\d{6}_상대팀A\.csv$/.test(name), name);
    expect(info['고유번호'] === d.id && info['수정차수'] === '1' && info['상대팀'] === '상대팀A', JSON.stringify(info));
    const count = (k) => rows.filter((r) => r[0] === k).length;
    expect(count('경기') === 6 && count('출석') === 30 && count('심판') === 6 && count('득점') === 15, JSON.stringify([count('경기'), count('출석'), count('심판'), count('득점')]));
    expect(rows.filter((r) => r[0] === '라인업' && r[5] === '필드').length === d.matches.reduce((s, m) => s + m.field.length, 0), '라인업 줄 수');
    expect(d.savedRev === 1, '저장 표시 안 됨');
    return `${name} · ${rows.length}줄 · 고유번호 ${'X'.repeat(4)}-${'X'.repeat(4)} 형식 · 수정 1차`;
  });
  await check('수정 후 다시 저장: 고유번호 그대로, 수정 차수만 +1', async () => {
    await tap('.ed .dlg-head > .btn');
    await tap('.app [data-score="6"]');
    await tap('.sd [data-pad="opp-0"]');
    await tap('.sd [data-role="confirm-match"]');
    await tap('.sd .dlg-head > .btn');
    await tap('[data-role="end"]');
    await page.locator('.ed .ed-state.warn', { hasText: '내용이 바뀌었습니다' }).waitFor();
    const [dl] = await Promise.all([page.waitForEvent('download'), tap('[data-role="save-result"]')]);
    const file = path.join(OUT, 'result-2.csv');
    await dl.saveAs(file);
    const info = Object.fromEntries(parse(file).filter((r) => r[0] === '정보').map((r) => [r[1], r[2]]));
    expect(info['고유번호'] === firstId && info['수정차수'] === '2', JSON.stringify(info));
    // 내용이 그대로면 다시 저장해도 차수가 오르지 않는다
    const [dl2] = await Promise.all([page.waitForEvent('download'), tap('[data-role="save-result"]')]);
    const file3 = path.join(OUT, 'result-3.csv');
    await dl2.saveAs(file3);
    const info3 = Object.fromEntries(parse(file3).filter((r) => r[0] === '정보').map((r) => [r[1], r[2]]));
    expect(info3['수정차수'] === '2', '내용이 같은데 차수가 오름');
  });
  await check('결과 화면: 흰 바탕 한 화면(스크롤 없음), 고유번호·수정 차수 표시', async () => {
    await tap('[data-role="result-screen"]');
    await page.locator('.rs').waitFor();
    const m = await page.evaluate(() => {
      const rs = document.querySelector('.rs');
      const last = [...document.querySelectorAll('.rs-tbl tr')].pop().getBoundingClientRect();
      const mt = document.querySelector('.rs-legend').getBoundingClientRect();
      return { bg: getComputedStyle(rs).backgroundColor, fit: last.bottom <= innerHeight && mt.bottom <= innerHeight && rs.scrollHeight <= rs.clientHeight + 1, text: rs.querySelector('.rs-id').innerText };
    });
    expect(m.bg === 'rgb(255, 255, 255)' && m.fit, JSON.stringify(m));
    expect(m.text.includes(firstId) && m.text.includes('2차'), m.text);
    await shot('18-result-screen');
    await page.locator('.rs .btn').tap();
  });

  // ===== 10. 보관 규칙 =====
  await check('최근 4경기일만 보관 · 결과 파일을 저장하지 않은 경기는 지우지 않음', async () => {
    // 2번째 경기일은 저장하지 않고, 3~6번째는 저장한 뒤 7번째를 시작한다
    const ids = [firstId];
    for (let k = 2; k <= 7; k++) {
      await tap('[data-role="admin"]');
      await tap('.ad [data-tab="days"]');
      await tap('[data-role="new-day"]');
      if (await page.locator('.cf').count()) await tap(okBtn);
      await page.locator('.ad').waitFor({ state: 'detached' });
      await register('guest', '용병1');
      const d = await day();
      ids.push(d.id);
      if (k >= 3 && k <= 6) {
        await tap('[data-role="end"]');
        const [dl] = await Promise.all([page.waitForEvent('download'), tap('[data-role="save-result"]')]);
        await dl.cancel().catch(() => {});
        await tap('.ed .dlg-head > .btn');
      }
    }
    const all = await readDb();
    const left = Object.keys(all).filter((k) => k.startsWith('day:')).map((k) => k.slice(4));
    const expectLeft = [ids[1], ids[3], ids[4], ids[5], ids[6]]; // 최근 4경기일(오늘 포함) + 오래됐지만 미저장인 1개
    expect(left.sort().join() === expectLeft.sort().join(), `남은 경기일 ${left.length}개`);
    expect(all['day:' + ids[1]].savedRev === 0 && all['day:' + ids[1]].attendees.length === 1, '미저장 경기가 손상됨');
    expect(new Set(ids).size === 7, '고유번호 중복');
    await tap('[data-role="admin"]');
    await tap('.ad [data-tab="days"]');
    expect((await page.locator(`.ad [data-day="${ids[1]}"] .tag.warn`, { hasText: '결과 파일 미저장' }).count()) === 1, '"결과 파일 미저장" 표시 없음');
    await shot('19-days');
    // 최근 경기 다시 열기
    await page.locator(`.ad [data-day="${ids[5]}"] [data-role="open-day"]`).tap();
    expect((await day()).id === ids[5], '다시 열기 실패');
    return `7경기일 중 ${left.length}개 보관: 최근 4경기일 + 오래된 미저장 1개 (오래된 저장본 2개는 자동 삭제)`;
  });

  // ===== 11. 새 버전: 자동으로 바뀌지 않고 버튼을 눌렀을 때만 적용 =====
  await check('새 버전은 자동 적용되지 않고 "새 버전 적용"을 눌렀을 때만 바뀜 (데이터 유지)', async () => {
    await tap('.ad .dlg-head > .btn').catch(() => {});
    await ctx.setOffline(false);
    await page.reload();
    await page.locator('.app [data-role="admin"]').waitFor();
    const before = JSON.stringify(await readDb());
    await page.evaluate(() => void (window.__sameDocument = true));
    const sw = path.join(DIST, 'sw.js');
    fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(/const VERSION = "([^"]+)"/, 'const VERSION = "$1-next"'));
    await tap('[data-role="admin"]');
    await tap('.ad [data-tab="app"]');
    await page.locator('.ad-app .btn', { hasText: '새 버전 확인' }).tap();
    await page.locator('[data-role="apply-update"]').waitFor({ timeout: 15000 });
    await sleep(800);
    expect(await page.evaluate(() => window.__sameDocument === true), '버튼을 누르기 전에 화면이 새로 열림');
    await shot('20-update-ready');
    await tap('[data-role="apply-update"]');
    await page.waitForFunction(() => window.__sameDocument !== true, null, { timeout: 15000 });
    await page.locator('.app [data-role="admin"]').waitFor();
    const version = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return new Promise((resolve) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => resolve(e.data.version);
        reg.active.postMessage({ type: 'STATUS' }, [ch.port2]);
      });
    });
    expect(String(version).endsWith('-next'), '새 버전으로 바뀌지 않음: ' + version);
    expect(JSON.stringify(await readDb()) === before, '적용 뒤 데이터가 달라짐');
    expect((await page.locator('.topbar .btn', { hasText: '새 버전' }).count()) === 0, '적용 뒤에도 새 버전 표시가 남음');
  });

  // ===== 경기 인원, 경기 중 교체, 시간 목록 (저장하지 않는 예시 화면에서 확인) =====
  {
    const main = page;
    page = await ctx.newPage();
    watch(page);
    await page.goto(url + '?demo=16');
    await page.locator('.app [data-match="4"]').waitFor();
    await page.locator('.app [data-match="4"]').tap(); // 아직 확정하지 않은 4경기
    const colCount = (mno) => page.locator(`.app [data-cell$="-${mno}"] .cn`).count();
    const fieldText = async () => (await page.locator('.app .g-refs').innerText()).replace(/\s+/g, ' ').match(/필드 (\d+\/\d+)/)[1];
    const rowWith = (mno, n) =>
      page.evaluate(([mno, n]) => {
        const c = [...document.querySelectorAll(`.app [data-cell$="-${mno}"]`)].find((el) => el.querySelector('.cn')?.innerText === String(n));
        return c ? Number(c.dataset.cell.split('-')[0]) : 0;
      }, [mno, n]);
    const total = async (row) => Number((await page.locator(`.app [data-row="${row}"] .c-cnt i`).innerText()).replace('/', ''));
    const toastGone = () => page.locator('.toast').waitFor({ state: 'detached', timeout: 8000 });

    await check('경기 인원: 기본은 11대11, 10대10으로 바꾸면 필드 9명으로 나누고 그 이상은 고를 수 없음', async () => {
      expect((await page.locator('[data-role="count"] .k').innerText()) === '경기 수', '기본 표시가 다름');
      expect((await fieldText()) === '10/10', '기본 인원이 필드 10명이 아님: ' + (await fieldText()));
      await tap('[data-role="count"]');
      expect((await page.locator('.gs .gs-opt.on').allInnerTexts()).map((t) => t.split('\n')[0]).join(',') === '5경기,11대11', '지금 값 표시가 다름');
      await shot('23-team-size-pick');
      await option('10대10').tap();
      expect((await page.locator('[data-role="count"] .k').innerText()) === '10대10', '맨 위 줄에 바뀐 인원이 보이지 않음');
      expect((await fieldText()) === '10/9' && (await colCount(4)) === 10, '인원을 바꾸자마자 라인업이 달라짐');
      expect((await page.locator('[data-role="auto"]').innerText()) === '다시 분배', '"다시 분배" 표시가 없음');
      await tap('[data-role="auto"]');
      await tap(okBtn);
      await sleep(300);
      expect((await fieldText()) === '9/9', '분배 뒤 필드: ' + (await fieldText()));
      for (const mno of [3, 4, 5]) expect((await colCount(mno)) === 9, `${mno}경기 필드 ${await colCount(mno)}명`);
      expect((await colCount(1)) === 10 && (await colCount(2)) === 10, '확정한 경기가 바뀜');
      expect((await page.locator('.app .hc.mno .tag.warn').count()) === 0, '인원 경고가 남아 있음');
      // 쉬는 선수의 칸을 눌러도 9명을 넘지 않는다
      const rest = await page.locator('.bench .chip').first().getAttribute('data-id');
      await page.locator(`.app [data-cell="${rest.slice(1)}-4"]`).tap();
      expect(/필드 9명을 모두/.test(await page.locator('.toast').innerText()), '안내가 다름');
      expect((await colCount(4)) === 9, '9명을 넘겨 선택됨');
      await shot('24-team-size-10');
      await toastGone();
      // 다시 11대11로
      await tap('[data-role="count"]');
      await option('11대11').tap();
      expect((await page.locator('[data-role="count"] .k').innerText()) === '경기 수' && (await fieldText()) === '9/10', '기본으로 돌아오지 않음');
      await tap('[data-role="auto"]');
      await tap(okBtn);
      await sleep(300);
      expect((await fieldText()) === '10/10' && (await colCount(5)) === 10, '11대11 분배가 다름');
      await toastGone();
      return '10대10 → 필드 9명 · 11대11 → 필드 10명';
    });

    await check('경기 중 교체: "교체" 버튼으로 바꾸면 나간 선수와 들어온 선수 모두 출전으로 남음', async () => {
      const rowOut = await rowWith(4, 3);
      const inn = await page.locator('.bench .chip').first().getAttribute('data-id');
      const rowIn = Number(inn.slice(1));
      const before = { out: await total(rowOut), inn: await total(rowIn) };
      await tap('[data-role="sub"]');
      await shot('25-sub-out');
      await page.locator('.gs .gs-opt').nth(2).tap(); // 고른 순서 3번 선수가 나간다
      await page.locator('.gs .gs-opt').first().tap(); // 대기 첫 번째 선수가 들어간다
      await sleep(250);
      expect(/^교체: .+ → .+ · 둘 다 출전/.test(await page.locator('.toast').innerText()), '교체 알림이 다름');
      expect((await page.locator(`.app [data-cell="${rowOut}-4"] .subc`).count()) === 1, '표에 "교체" 표시가 없음');
      expect((await page.locator(`.app [data-cell="${rowIn}-4"] .cn`).innerText()) === '3', '들어온 선수가 자리를 물려받지 않음');
      expect((await total(rowOut)) === before.out && (await total(rowIn)) === before.inn + 1, '출전 수가 기대와 다름');
      expect((await fieldText()) === '10/10' && (await page.locator(`.pitch [data-id="${inn}"]`).count()) === 1, '그라운드에 반영되지 않음');
      expect((await page.locator(`.bench .chip.off[data-id="a${rowOut}"]`).count()) === 1, '나간 선수가 대기에 표시되지 않음');
      await shot('26-sub-done');
      // 잘못 넣었으면 표의 "교체" 칸을 눌러 지운다
      await page.locator(`.app [data-cell="${rowOut}-4"]`).tap();
      await tap(okBtn);
      await sleep(200);
      expect((await page.locator('.app .subc').count()) === 0 && (await total(rowOut)) === before.out - 1, '교체 기록이 지워지지 않음');
      await tap('[data-role="undo"]');
      await sleep(200);
      expect((await page.locator('.app .subc').count()) === 1 && (await total(rowOut)) === before.out, '되돌리기로 복구되지 않음');
      await toastGone();
      return `나간 선수 ${before.out}경기 그대로 · 들어온 선수 ${before.inn} → ${before.inn + 1}경기`;
    });

    await check('끌어서 바꾼 뒤 "경기 중 교체로 기록"을 누르면 교체로 남고, 누르지 않으면 라인업 변경', async () => {
      const row1 = await rowWith(4, 1);
      const row2 = await rowWith(4, 2);
      const chips = await page.locator('.bench .chip:not(.off)').evaluateAll((els) => els.map((e) => e.dataset.id));
      const t1 = await total(row1);
      const t2 = await total(row2);
      // 누르지 않으면: 나간 선수는 이 경기에 뛰지 않은 것이 된다
      await drag(await center(`.bench [data-id="${chips[0]}"]`), await center(`.pitch [data-id="a${row1}"]`));
      expect((await page.locator('.toast .toast-btn').innerText()) === '경기 중 교체로 기록', '기록 버튼이 없음');
      await toastGone();
      expect((await total(row1)) === t1 - 1 && (await page.locator('.app .subc').count()) === 1, '라인업 변경이 교체로 기록됨');
      // 누르면: 둘 다 출전
      await drag(await center(`.bench [data-id="${chips[1]}"]`), await center(`.pitch [data-id="a${row2}"]`));
      await tap('.toast .toast-btn');
      await sleep(200);
      expect((await total(row2)) === t2 && (await page.locator(`.app [data-cell="${row2}-4"] .subc`).count()) === 1, '교체로 기록되지 않음');
      expect((await page.locator('.app .subc').count()) === 2, '교체 표시 수가 다름');
      return '기록 버튼을 누른 교체만 출전으로 남음';
    });

    await check('시간 목록: 06:00~09:00이 기본이고 06:00~08:30을 고를 수 있음', async () => {
      await toastGone().catch(() => {});
      expect((await page.locator('[data-role="time"] .vt').innerText()) === '06:00~09:00', '기본 시간이 다름');
      await tap('[data-role="time"]');
      const times = await page.locator('.gs .gs-opt').allInnerTexts();
      expect(times.length === 15 && times[0] === '06:00~09:00', '시간 목록: ' + times.length);
      for (const t of ['06:00~08:00', '06:00~08:30', '07:00~09:00', '08:00~10:00']) expect(times.includes(t), t + ' 없음');
      await option('06:00~08:30').tap();
      expect((await page.locator('[data-role="time"] .vt').innerText()) === '06:00~08:30', '시간이 바뀌지 않음');
      return `${times.length}개`;
    });

    await page.close();
    page = main;
  }

  // ===== 앱에 들어 있는 기본 명단 =====
  const publish = (rows, tag) => {
    fs.writeFileSync(path.join(DIST, 'roster.csv'), [['구분', '이름', '등번호'], ...rows].map((r) => r.join(',')).join('\r\n'));
    const sw = path.join(DIST, 'sw.js');
    fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(/const VERSION = "([^"]+)"/, `const VERSION = "$1-${tag}"`));
  };
  const applyUpdate = async () => {
    await tap('[data-role="admin"]');
    await tap('.ad [data-tab="app"]');
    await page.locator('.ad-app .btn', { hasText: '새 버전 확인' }).tap();
    await page.locator('[data-role="apply-update"]').waitFor({ timeout: 15000 });
    await page.evaluate(() => void (window.__sameDocument = true));
    await tap('[data-role="apply-update"]');
    await page.waitForFunction(() => window.__sameDocument !== true, null, { timeout: 15000 });
    await page.locator('.app [data-role="admin"]').waitFor();
    await sleep(600);
  };
  const daysOf = (db) => JSON.stringify(Object.keys(db).filter((k) => k.startsWith('day:')).sort().map((k) => db[k]));
  await check('기본 명단이 든 새 버전: 적용 전에는 그대로, 적용하면 없는 이름만 더해지고 경기 기록은 유지', async () => {
    const before = await readDb();
    publish([['회원', '기본선수1', '77'], ['회원', '선수1', '99'], ['용병', '기본지인1', ''], ['상대팀', '기본상대A', ''], ['경기장', '기본구장1', '']], 'r1');
    await page.reload();
    await page.locator('.app [data-role="admin"]').waitFor();
    await sleep(600);
    expect(JSON.stringify((await readDb()).roster) === JSON.stringify(before.roster), '새 버전을 적용하기 전에 명단이 바뀜');
    await applyUpdate();
    const db = await readDb();
    const r = db.roster;
    expect(r.members.length === 41 && r.members.includes('기본선수1') && r.numbers['기본선수1'] === '77', `회원 ${r.members.length}명`);
    expect(r.numbers['선수1'] === '99' && r.numbers['선수7'] === '7', '등번호가 기대와 다름');
    expect(r.regulars.includes('기본지인1') && r.regulars.includes('지인1') && r.numbers['지인1'] === '10', '용병 목록이 기대와 다름');
    expect(r.opponents.includes('기본상대A') && r.opponents.includes('상대팀A') && r.venues.includes('기본구장1'), '상대 팀·경기장이 기대와 다름');
    expect(daysOf(db) === daysOf(before), '경기 기록이 달라짐');
    return `회원 40 → ${r.members.length}명`;
  });
  await check('기본 명단에서 회원을 빼고 넣은 새 버전: 그 차이만 반영, 태블릿에서 넣은 명단은 유지', async () => {
    const before = await readDb();
    publish([['회원', '기본선수2', '8'], ['회원', '선수1', '99'], ['상대팀', '기본상대A', '']], 'r2');
    await applyUpdate();
    const db = await readDb();
    const r = db.roster;
    expect(!r.members.includes('기본선수1') && !('기본선수1' in r.numbers), '빠진 회원이 남아 있음');
    expect(r.members.includes('기본선수2') && r.numbers['기본선수2'] === '8', '새 회원이 들어오지 않음');
    expect(!r.regulars.includes('기본지인1') && !r.venues.includes('기본구장1') && r.opponents.includes('기본상대A'), '빠진 용병·경기장이 남아 있음');
    expect(r.members.length === 41 && r.members.includes('선수40') && r.regulars.includes('지인1') && r.opponents.includes('상대팀A'), '태블릿에서 넣은 명단이 사라짐');
    expect(daysOf(db) === daysOf(before), '경기 기록이 달라짐');
    await tap('[data-role="admin"]');
    await page.locator('.ad-chip[data-name="기본선수2"] i', { hasText: '8' }).waitFor();
    await shot('21-bundled-roster');
    await tap('.ad .dlg-head > .btn');
    return '기본선수1 빠짐 · 기본선수2 들어옴 · 불러온 40명 유지';
  });
  await check('새 태블릿: 설치만 하면 기본 명단이 들어 있어 바로 이름을 눌러 출석', async () => {
    const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'gtfc-profile2-'));
    const ctx2 = await chromium.launchPersistentContext(fresh, { viewport: { width: 1280, height: 800 }, hasTouch: true, env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
    const p2 = ctx2.pages()[0] || (await ctx2.newPage());
    watch(p2);
    try {
      await p2.goto(url);
      await p2.locator('.app [data-role="pick"]').waitFor();
      await sleep(500);
      expect((await p2.locator('.dlg', { hasText: '명단이 비어 있습니다' }).count()) === 0, '명단이 비어 있다는 안내가 뜸');
      await p2.locator('[data-role="pick"]').tap();
      await p2.locator('.np [data-name="기본선수2"]').tap();
      await p2.locator('.dlg .btn.primary').tap();
      await p2.locator('.app [data-row="1"]', { hasText: '기본선수2' }).waitFor();
      // 그 선수를 1경기에 넣으면 말에 등번호가 보인다
      await p2.locator('[data-cell="1-1"]').tap();
      await p2.locator('.app .pitch .tk-no', { hasText: '8' }).waitFor();
      const r = await p2.evaluate(
        () =>
          new Promise((resolve) => {
            const q = indexedDB.open('gtfc-match-app');
            q.onsuccess = () => {
              const g = q.result.transaction('kv').objectStore('kv').get('roster');
              g.onsuccess = () => resolve(g.result);
            };
          }),
      );
      expect(JSON.stringify(r.members) === JSON.stringify(['기본선수2', '선수1']) && r.numbers['선수1'] === '99' && r.opponents[0] === '기본상대A', JSON.stringify(r));
      await p2.screenshot({ path: path.join(OUT, '22-fresh-tablet.png') });
    } finally {
      await ctx2.close();
    }
    return '안내 없이 바로 출석 · 말에 등번호 8';
  });

  await check('결과 업로드: 암호 확인 → 업로드 → 인터넷이 끊기면 대기했다가 연결되면 자동으로, 껐다 켜도 이어서 올림', async () => {
    // 받는 쪽 흉내: 구글처럼 다른 주소(다른 출처)에 있고, 보낸 뒤 다른 경로로 한 번 넘겨서(302) 답한다
    const got = [];
    const replies = new Map();
    const cors = { 'Access-Control-Allow-Origin': '*' };
    const mock = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (req.method === 'POST' && u.pathname === '/exec') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          let msg = null;
          try {
            msg = JSON.parse(body);
          } catch {
            /* 형식 오류로 답한다 */
          }
          const type = req.headers['content-type'] || '';
          let out;
          if (!msg || !type.startsWith('text/plain')) out = { ok: false, error: 'format' };
          else if (msg.code !== '2468') out = { ok: false, error: 'code' };
          else if (msg.ping) out = { ok: true, ping: true };
          else out = { ok: true, id: msg.id, rev: msg.rev };
          got.push({ ...msg, reply: out });
          const key = String(got.length);
          replies.set(key, out);
          res.writeHead(302, { ...cors, Location: `/echo?k=${key}` });
          res.end();
        });
      } else if (req.method === 'GET' && u.pathname === '/echo') {
        res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(replies.get(u.searchParams.get('k'))));
      } else {
        res.writeHead(404, cors);
        res.end();
      }
    });
    await new Promise((r) => mock.listen(0, 'localhost', r));
    // 앱은 127.0.0.1, 받는 쪽은 localhost라 출처가 다르다
    fs.writeFileSync(path.join(DIST, 'upload.json'), JSON.stringify({ url: `http://localhost:${mock.address().port}/exec` }));
    const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'gtfc-profile3-'));
    const open3 = async () => {
      const c = await chromium.launchPersistentContext(fresh, { viewport: { width: 1280, height: 800 }, hasTouch: true, env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
      const p = c.pages()[0] || (await c.newPage());
      watch(p);
      await p.goto(url);
      await p.locator('.app [data-role="pick"]').waitFor();
      return [c, p];
    };
    let [c3, p3] = await open3();
    const db3 = () =>
      p3.evaluate(
        () =>
          new Promise((resolve) => {
            const q = indexedDB.open('gtfc-match-app');
            q.onsuccess = () => {
              const out = {};
              const t = q.result.transaction('kv');
              const cur = t.objectStore('kv').openCursor();
              cur.onsuccess = () => {
                if (cur.result) {
                  out[String(cur.result.key)] = cur.result.value;
                  cur.result.continue();
                }
              };
              t.oncomplete = () => resolve(out);
            };
          }),
      );
    const day3 = async () => {
      const all = await db3();
      return all['day:' + all.meta.currentId];
    };
    const state = () => p3.locator('[data-role="send-state"]').innerText();
    const keys = async (code) => {
      await p3.locator('.kp').waitFor();
      for (const k of code) await p3.locator(`.kp [data-key="${k}"]`).tap();
      await p3.locator('.kp [data-role="code-ok"]').tap();
    };
    const score = async (n) => {
      await p3.locator('.app [data-score="1"]').tap();
      await p3.locator(`.sd [data-pad="opp-${n}"]`).tap();
      await p3.locator('.sd .dlg-head > .btn').tap();
    };
    const openEnd = async () => {
      await p3.locator('.toast').waitFor({ state: 'detached', timeout: 9000 }).catch(() => {});
      await p3.locator('[data-role="end"]').tap();
      await p3.locator('.ed').waitFor();
    };
    const closeEnd = () => p3.locator('.ed .dlg-head > .btn').tap();
    let step = '준비';
    try {
      await p3.locator('[data-role="pick"]').tap();
      await p3.locator('.np [data-name="기본선수2"]').tap();
      await p3.locator('.dlg .btn.primary').tap();
      await p3.locator('.app [data-row="1"]').waitFor();
      await score(1);

      step = '1 암호와 첫 업로드';
      // 1) 암호 없이 누르면 숫자판이 뜬다. 틀린 암호는 다시 묻고, 맞으면 보낸다
      await openEnd();
      expect((await state()).includes('아직 업로드하지 않았습니다'), await state());
      expect((await p3.locator('[data-role="send-result"]').innerText()).trim() === '결과 업로드' && (await p3.locator('[data-role="net-state"]').innerText()).includes('인터넷 연결됨'), '버튼 이름이나 연결 안내가 다름');
      expect(!(await p3.locator('.ed').innerText()).includes('구글'), '화면에 구글이라는 말이 보임');
      await p3.locator('[data-role="send-result"]').tap();
      expect((await p3.locator('.kp [data-role="code-ok"]').isDisabled()) === true, '숫자를 넣기 전에 확인이 눌림');
      await p3.screenshot({ path: path.join(OUT, '23-upload-code.png') });
      await keys('1111');
      await p3.locator('.toast', { hasText: '암호가 맞지 않습니다' }).waitFor();
      await keys('2468');
      await p3.locator('.toast', { hasText: '결과를 업로드했습니다 (수정 1차)' }).waitFor();
      expect((await state()).includes('업로드 완료 (수정 1차)'), await state());
      expect((await p3.locator('input:not([type=file]), textarea').count()) === 0, '글자 입력 칸이 생김');
      await p3.screenshot({ path: path.join(OUT, '24-upload-sent.png') });
      let d = await day3();
      const first = got[got.length - 1];
      expect(got.length === 2 && got[0].reply.error === 'code', `받은 횟수 ${got.length}`);
      expect(first.id === d.id && first.rev === 1 && first.csv.startsWith('\ufeff형식,GTFC-RESULT') && first.csv.includes(`정보,고유번호,${d.id}`), '보낸 내용이 결과 파일과 다름');
      expect(d.sentRev === 1 && d.sendWanted === false && (await db3()).uploadCode === '2468', '보낸 기록이 저장되지 않음');
      await closeEnd();

      step = '2 인터넷 끊김';
      // 2) 내용을 고친 뒤 인터넷이 끊긴 채 누르면 대기로 남고, 연결되면 저절로 보낸다
      await score(2);
      await openEnd();
      expect((await state()).includes('업로드한 뒤 내용이 바뀌었습니다'), await state());
      await c3.setOffline(true);
      await p3.locator('[data-role="net-state"].off', { hasText: '인터넷 연결 안 됨' }).waitFor();
      await p3.locator('[data-role="send-result"]').tap();
      await p3.locator('.toast', { hasText: '연결되면 자동으로 올립니다' }).waitFor();
      expect((await state()).includes('업로드 대기 중'), await state());
      expect((await day3()).sendWanted === true && got.length === 2, '대기로 남지 않음');
      await p3.screenshot({ path: path.join(OUT, '25-upload-waiting.png') });
      step = '2 다시 연결';
      await c3.setOffline(false);
      await p3.locator('.toast', { hasText: '결과를 업로드했습니다' }).waitFor({ timeout: 15000 });
      d = await day3();
      expect(got.length === 3 && got[2].rev === 2 && got[2].id === d.id && d.sentRev === 2 && d.sendWanted === false, `자동으로 보내지 않음 (받은 횟수 ${got.length})`);
      expect((await state()).includes('업로드 완료 (수정 2차)'), await state());
      await closeEnd();

      step = '3 껐다 켜기';
      // 3) 대기 중에 앱을 껐다 켜도 이어서 보낸다
      await score(3);
      await openEnd();
      await c3.setOffline(true);
      await p3.locator('[data-role="send-result"]').tap();
      await p3.locator('.toast', { hasText: '연결되면 자동으로 올립니다' }).waitFor();
      await sleep(200);
      await c3.close();
      [c3, p3] = await open3();
      await p3.locator('.toast', { hasText: '결과를 업로드했습니다' }).waitFor({ timeout: 15000 });
      d = await day3();
      expect(got.length === 4 && got[3].rev === 3 && got[3].csv.includes('경기,1,0,3,') && d.sentRev === 3 && d.sendWanted === false, `다시 켠 뒤 보내지 않음 (받은 횟수 ${got.length})`);

      step = '4 관리 화면';
      // 4) 관리 → 앱 정보: 상태와 연결 확인
      await p3.locator('.toast').waitFor({ state: 'detached', timeout: 9000 }).catch(() => {});
      await p3.locator('[data-role="admin"]').tap();
      await p3.locator('.ad [data-tab="app"]').tap();
      expect((await p3.locator('[data-role="upload-state"]').innerText()).includes('업로드할 수 있습니다'), await p3.locator('[data-role="upload-state"]').innerText());
      await p3.locator('[data-role="upload-test"]').tap();
      await p3.locator('.toast', { hasText: '연결 확인 완료' }).waitFor();
      expect(got.length === 5 && got[4].ping === true && !('csv' in got[4]), '연결 확인이 결과를 보냄');
      await p3.screenshot({ path: path.join(OUT, '26-upload-admin.png') });
      await p3.locator('.ad [data-tab="days"]').tap();
      await p3.locator('.ad-day .tag', { hasText: '업로드됨 · 수정 3차' }).waitFor();
    } catch (e) {
      await p3.screenshot({ path: path.join(OUT, 'FAIL-upload.png') }).catch(() => {});
      e.message = `[${step}] ${String(e.message).replace(/\s+/g, ' ').slice(0, 400)}`;
      throw e;
    } finally {
      await c3.close().catch(() => {});
      mock.close();
      fs.writeFileSync(path.join(DIST, 'upload.json'), JSON.stringify({ url: '' }));
    }
    return `받은 요청 ${got.length}건 (틀린 암호 1 · 결과 3 · 연결 확인 1)`;
  });

  await check('실행 중 오류 없음', async () => {
    const bad = errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR/.test(e));
    expect(bad.length === 0, bad.slice(0, 2).join(' | '));
  });

  await ctx.close();
  server.close();
  const fail = results.filter((r) => !r.ok).length;
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  console.log(`\n${results.length - fail}/${results.length} 통과 · 캡처: ${OUT}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
