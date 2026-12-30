/**
 * GT FC 경기 운영 앱 → 구글 시트 결과 받기 (Google Apps Script 웹 앱)
 *
 * 태블릿의 "결과 업로드"가 보낸 결과를 받아 구글 시트에 적는다.
 *   앱_받은결과 : 경기일마다 한 줄(받은 시각, 고유번호, 수정차수, 날짜, 상대팀, 스코어 등)
 *   앱_원본     : 결과 파일(CSV)의 모든 줄. 앞 두 칸은 고유번호와 수정차수
 *   경기        : 그 날짜 줄의 득점·실점·세부스코어를 채운다(줄이 없으면 날짜 순서에 맞춰 새로 넣는다)
 *   기록        : 그 날짜의 줄을 출석한 사람들의 출석·골·어시로 바꾼다
 * 같은 경기일(고유번호)을 다시 보내면 예전 내용을 지우고 새 내용으로 바꾼다.
 * 이 네 탭 밖의 내용(회원, 회비, 입출금 등)은 읽지도 고치지도 않는다.
 *
 * 아래 ①, ② 두 줄만 고치고 "웹 앱"으로 배포한다(실행: 나, 액세스: 모든 사용자).
 */

// ① 보내기 암호. 숫자 4~8자리를 따옴표 안에 넣는다. 태블릿에 넣는 암호와 같아야 한다.
const CODE = '';

// ② 결과를 받을 구글 시트의 주소(브라우저 주소창의 주소 전체)를 따옴표 안에 넣는다.
//    비워 두면 "GT FC 앱 결과"라는 새 구글 시트를 만들어 거기에 받는다.
const SHEET_URL = '';

// ③ 받은 결과를 '경기'·'기록' 탭에도 바로 반영할지. 받기만 하고 직접 옮기려면 false로 바꾼다.
const APPLY_TO_RECORDS = true;

const TAB_MATCH = '경기'; // 머리글: 날짜, 시간, 장소, 상대, 득점, 실점, 세부스코어, 비고
const TAB_STATS = '기록'; // 머리글: 날짜, 이름, 출석, 골, 어시, 비고
const TAB_LIST = '앱_받은결과';
const TAB_ROWS = '앱_원본';
const LIST_HEAD = ['받은 시각', '고유번호', '수정차수', '날짜', '시간', '경기장', '상대팀', 'GT 득점', '상대 득점', '경기수', '경기인원', '출석인원', '앱버전', '저장시각'];
const ROWS_HEAD = ['고유번호', '수정차수', '구분', '값1', '값2', '값3', '값4', '값5', '값6', '값7', '값8'];
const MAX_CHARS = 400000; // 결과 파일 하나는 보통 1만 자 안팎이다
const MAX_LINES = 3000;

/** 주소를 브라우저로 열었을 때: 배포가 됐는지 확인하는 용도. */
function doGet() {
  return reply({ ok: true, name: 'GT FC 결과 받기', ready: codeReady() });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return reply({ ok: false, error: 'busy' });
  }
  try {
    return reply(receive(e && e.postData ? e.postData.contents : ''));
  } catch (err) {
    return reply({ ok: false, error: 'error', message: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function codeReady() {
  return /^[0-9]{4,8}$/.test(CODE);
}

/** 받은 글(JSON)을 확인하고 시트에 적는다. 결과를 객체로 돌려준다. */
function receive(text) {
  if (!codeReady()) return { ok: false, error: 'setup' };
  let req;
  try {
    req = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: 'format' };
  }
  if (!req || String(req.code) !== CODE) return { ok: false, error: 'code' };
  if (req.ping) return { ok: true, ping: true };

  const csv = typeof req.csv === 'string' ? req.csv.replace(/^\uFEFF/, '') : '';
  if (!csv || csv.length > MAX_CHARS) return { ok: false, error: 'format' };
  const lines = Utilities.parseCsv(csv).filter(function (r) {
    return r.length > 0 && String(r[0]) !== '';
  });
  if (lines.length < 3 || lines.length > MAX_LINES) return { ok: false, error: 'format' };
  if (lines[0][0] !== '형식' || lines[0][1] !== 'GTFC-RESULT') return { ok: false, error: 'format' };

  const info = {};
  let total = ['', ''];
  lines.forEach(function (r) {
    if (r[0] === '정보') info[r[1]] = r[2];
    if (r[0] === '합계') total = [r[1], r[2]];
  });
  const id = String(info['고유번호'] || '');
  const rev = Number(info['수정차수']);
  if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(id) || id !== String(req.id) || !(rev >= 1)) return { ok: false, error: 'format' };

  const book = openBook();
  const list = openTab(book, TAB_LIST, LIST_HEAD);
  const rows = openTab(book, TAB_ROWS, ROWS_HEAD);

  // 이미 더 새로운 차수를 받았으면 그대로 둔다
  const at = findRow(list, 2, id);
  if (at > 0 && Number(list.getRange(at, 3, 1, 1).getValues()[0][0]) > rev) return { ok: true, id: id, rev: rev, stale: true };

  // 원본 탭: 이 경기일의 예전 줄을 지우고 새 줄을 맨 아래에 붙인다
  const width = Math.max(
    ROWS_HEAD.length,
    2 +
      lines.reduce(function (m, r) {
        return Math.max(m, r.length);
      }, 0),
  );
  const block = lines.map(function (r) {
    const out = [id, String(rev)];
    for (let i = 0; i < width - 2; i++) out.push(safe(r[i]));
    return out;
  });
  grow(rows, rows.getLastRow() + block.length + 1, width);
  removeBlocks(rows, id);
  write(rows, rows.getLastRow() + 1, block);

  // 받은결과 탭: 이 경기일 줄을 새로 쓰거나 고친다
  const now = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
  const line = [now, id, String(rev), info['날짜'], info['시간'], info['경기장'], info['상대팀'], total[0], total[1], info['경기수'], info['경기인원'], info['출석인원'], info['앱버전'], info['저장시각']].map(safe);
  const target = at > 0 ? at : list.getLastRow() + 1;
  grow(list, target, LIST_HEAD.length);
  write(list, target, [line]);

  // 경기·기록 탭 반영. 여기서 문제가 생겨도 위에서 받은 내용은 남는다
  let applied = 'off';
  if (APPLY_TO_RECORDS) {
    try {
      applied = applyRecords(book, lines, info, total);
    } catch (err) {
      applied = 'error: ' + String(err);
    }
  }
  return { ok: true, id: id, rev: rev, lines: block.length, applied: applied };
}

/**
 * 받은 결과를 '경기'·'기록' 탭에 반영한다. 반영했으면 'ok', 탭이나 머리글이 없으면 그 이유를 돌려준다.
 * 두 탭 모두 날짜가 열쇠다: 그 날짜의 경기 줄을 채우고, 그 날짜의 기록 줄을 이번 결과로 바꾼다.
 */
function applyRecords(book, lines, info, total) {
  const date = String(info['날짜'] || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'no-date';
  const zone = book.getSpreadsheetTimeZone();
  const day = function (v) {
    if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, zone, 'yyyy-MM-dd');
    return String(v === undefined || v === null ? '' : v).trim().slice(0, 10);
  };
  const of = function (kind) {
    return lines.filter(function (r) {
      return r[0] === kind;
    });
  };

  // 확정하지 않았고 스코어도 없는 경기(예: 5경기만 하고 끝낸 날의 6경기)는 세부스코어에서 뺀다
  const detail = of('경기')
    .filter(function (r) {
      return r[4] === '확정' || Number(r[2]) + Number(r[3]) > 0;
    })
    .map(function (r) {
      return r[2] + ':' + r[3];
    })
    .join(', ');

  // 사람별 골·어시(출석 순번으로 센다)
  const goals = {};
  const assists = {};
  of('득점').forEach(function (r) {
    if (r[3]) goals[r[3]] = (goals[r[3]] || 0) + 1;
    if (r[5]) assists[r[5]] = (assists[r[5]] || 0) + 1;
  });
  // 이름: 회원과 자주 오는 용병은 이름 그대로, 새 용병은 "실명(용병1)"(실명을 안 넣었으면 "용병1")
  const people = of('출석')
    .map(function (r) {
      const name = r[3] === '새 용병' && r[4] ? r[4] + '(' + r[2] + ')' : r[2];
      return { name: String(name), goals: goals[r[1]] || 0, assists: assists[r[1]] || 0 };
    })
    .sort(function (a, b) {
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });

  const match = book.getSheetByName(TAB_MATCH);
  const stats = book.getSheetByName(TAB_STATS);
  if (!match || !stats) return 'no-tab';
  const mc = columns(match, ['날짜', '시간', '장소', '상대', '득점', '실점', '세부스코어']);
  const sc = columns(stats, ['날짜', '이름', '출석', '골', '어시']);
  if (!mc || !sc) return 'no-column';

  // 경기 탭: 그 날짜 줄을 찾는다. 없으면 날짜 순서에 맞는 자리에 새 줄을 넣는다
  const mDates = dates(match, mc['날짜'], day);
  let row = mDates.indexOf(date) + 2;
  if (row < 2) {
    row = place(match, mDates, date, 1);
    match.getRange(row, mc['날짜'], 1, 1).setValues([[date]]);
  }
  const fill = function (name, value, always) {
    const cell = match.getRange(row, mc[name], 1, 1);
    if (always || String(cell.getValues()[0][0]) === '') cell.setValues([[value]]);
  };
  // 일정으로 미리 적어 둔 시간·장소·상대는 그대로 두고 빈칸만 채운다
  fill('시간', safe(info['시간']), false);
  fill('장소', safe(info['경기장']), false);
  fill('상대', safe(info['상대팀']), false);
  fill('득점', Number(total[0]) || 0, true);
  fill('실점', Number(total[1]) || 0, true);
  fill('세부스코어', "'" + detail, true); // "1:0"이 시각으로 바뀌지 않게 글자로 적는다

  // 기록 탭: 그 날짜의 줄을 지우고 이번 출석자로 다시 적는다
  removeBlocks(stats, date, sc['날짜'], day);
  if (people.length) {
    const at = place(stats, dates(stats, sc['날짜'], day), date, people.length);
    const width = stats.getMaxColumns();
    const out = people.map(function (p) {
      const line = [];
      for (let i = 0; i < width; i++) line.push('');
      line[sc['날짜'] - 1] = date;
      line[sc['이름'] - 1] = safe(p.name);
      line[sc['출석'] - 1] = 1;
      line[sc['골'] - 1] = p.goals;
      line[sc['어시'] - 1] = p.assists;
      return line;
    });
    stats.getRange(at, 1, out.length, width).setValues(out);
  }
  return 'ok';
}

/** 머리글 이름으로 칸 번호를 찾는다. 하나라도 없으면 null. */
function columns(sh, names) {
  const head = sh.getRange(1, 1, 1, sh.getMaxColumns()).getValues()[0].map(function (v) {
    return String(v).trim();
  });
  const out = {};
  for (let i = 0; i < names.length; i++) {
    const at = head.indexOf(names[i]);
    if (at < 0) return null;
    out[names[i]] = at + 1;
  }
  return out;
}

/** col 칸의 날짜를 머리글 아래부터 차례로 돌려준다('2026-12-19' 꼴). */
function dates(sh, col, day) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, col, last - 1, 1).getValues().map(function (r) {
    return day(r[0]);
  });
}

/** 날짜 순서에 맞춰 count줄이 들어갈 빈 자리를 만들고 그 첫 줄 번호를 돌려준다. */
function place(sh, list, date, count) {
  let at = -1;
  for (let i = 0; i < list.length; i++) {
    if (list[i] > date) {
      at = i + 2;
      break;
    }
  }
  if (at < 0) {
    at = list.length + 2;
    grow(sh, at + count - 1, 1);
  } else {
    sh.insertRowsBefore(at, count);
  }
  return at;
}

/** 받을 구글 시트를 연다. 주소를 넣지 않았으면 처음 한 번 새로 만들고 그 뒤로는 같은 시트를 쓴다. */
function openBook() {
  if (SHEET_URL) return SpreadsheetApp.openByUrl(SHEET_URL);
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty('SHEET_ID');
  if (saved) return SpreadsheetApp.openById(saved);
  const made = SpreadsheetApp.create('GT FC 앱 결과');
  props.setProperty('SHEET_ID', made.getId());
  return made;
}

/** 탭을 찾고, 없으면 머리글과 함께 만든다. */
function openTab(book, name, head) {
  let sh = book.getSheetByName(name);
  if (!sh) {
    sh = book.insertSheet(name);
    grow(sh, 1, head.length);
    write(sh, 1, [head]);
    sh.setFrozenRows(1);
  }
  return sh;
}

/** 줄과 칸이 모자라면 늘린다. */
function grow(sh, needRows, needCols) {
  if (sh.getMaxRows() < needRows) sh.insertRowsAfter(sh.getMaxRows(), needRows - sh.getMaxRows());
  if (sh.getMaxColumns() < needCols) sh.insertColumnsAfter(sh.getMaxColumns(), needCols - sh.getMaxColumns());
}

/** 값을 글자 그대로 적는다(날짜·숫자로 바뀌거나 수식으로 실행되지 않게 "일반 텍스트" 서식으로). */
function write(sh, row, values) {
  sh.getRange(row, 1, values.length, values[0].length).setNumberFormat('@').setValues(values);
}

/** 수식으로 읽힐 수 있는 값(=, +, @로 시작)은 글자로 남도록 앞에 작은따옴표를 붙인다. */
function safe(v) {
  const s = v === undefined || v === null ? '' : String(v);
  return /^[=+@]/.test(s) ? "'" + s : s;
}

/** col 칸의 값이 value인 첫 줄 번호(머리글 제외). 없으면 0. */
function findRow(sh, col, value) {
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const vals = sh.getRange(2, col, last - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) if (String(vals[i][0]) === value) return i + 2;
  return 0;
}

/** col 칸(기본 첫 칸)의 값이 id인 줄을 모두 지운다(이어진 구간 단위로, 아래에서부터). read는 값을 비교할 꼴로 바꾼다. */
function removeBlocks(sh, id, col, read) {
  const last = sh.getLastRow();
  if (last < 2) return;
  if (sh.getMaxRows() <= last) grow(sh, last + 1, 1); // 고정하지 않은 줄을 모두 지우면 오류가 나므로 빈 줄을 하나 둔다
  const ids = sh.getRange(2, col || 1, last - 1, 1).getValues();
  let end = -1;
  for (let i = ids.length - 1; i >= -1; i--) {
    const hit = i >= 0 && (read ? read(ids[i][0]) : String(ids[i][0])) === id;
    if (hit && end < 0) end = i;
    if (!hit && end >= 0) {
      sh.deleteRows(i + 3, end - i);
      end = -1;
    }
  }
}
