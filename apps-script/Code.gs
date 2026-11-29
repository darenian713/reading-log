/**
 * 「나의 독서기록장」 — 서버 코드 (Google Apps Script)
 *
 * ▶ 처음 한 번만: 편집기 위쪽 함수 목록에서 'setup'을 고르고 [실행]을 누르세요.
 *   - 데이터 시트(학생·책·기록·설정 탭)와 드라이브 폴더를 만들고
 *   - 선생님 비밀번호를 정해 '실행 로그'에 보여 줍니다.
 *
 * 모든 저장·수정 요청은 이 서버 코드가 로그인 상태와 권한을 다시 확인한 뒤 시트에 반영합니다.
 * 비밀번호는 화면 코드에 들어가지 않습니다.
 */

const APP_TITLE = '나의 독서기록장';
const TZ = 'Asia/Seoul';
const TEACHER_NUM = 'T';
const TEACHER_NAME = '선생님';
const SESSION_SECONDS = 6 * 60 * 60; // 로그인 유지 시간(쓸 때마다 다시 연장)
const MAX_LOGIN_FAILS = 5;           // 연속으로 틀리면 1분 쉬기

const SHEET = { STUDENTS: '학생', BOOKS: '책', RECORDS: '기록', SETTINGS: '설정' };

const HEAD = {
  학생: ['번호', '이름', '비밀번호'],
  책: ['책ID', '제목', '지은이', '표지 주소', '처음 등록한 학생', '등록일'],
  기록: ['기록ID', '날짜', '학생 번호', '책ID', '읽은 부분', '다 읽음', '활동 번호', '활동별 내용',
    '그림 주소', '별점', '도서관 상태', '교사 메모', '수정일'],
};

const STATUS = { PRIVATE: '비공개', PENDING: '승인 대기', PUBLIC: '공개', RETURNED: '돌려받음' };

const SET = {
  CLASS: '학급 이름',
  YEAR: '학년도',
  MAX_ACTS: '한 번에 고를 활동 수',
  APPROVAL: '도서관 승인 사용',
  BOOK_TITLE: '책 만들기 제목',
  INTRO: '여는 글(선생님 한마디)',
  IMG_LOGIN: '이미지: 입장 화면 배경',
  IMG_EMPTY: '이미지: 빈 책장',
  IMG_LIBRARY: '이미지: 도서관 머리 그림',
  IMG_COVER_GREEN: '이미지: 기본 표지(초록)',
  IMG_COVER_BROWN: '이미지: 기본 표지(갈색)',
  IMG_COVER_ORANGE: '이미지: 기본 표지(주황)',
  IMG_BOOK_BG: '이미지: 책 만들기 표지 배경',
  IMG_LOGO: '이미지: 로고(세로)',
  IMG_LOGO_BAR: '이미지: 로고(가로, 밝은 글자)',
  IMG_LOGO_DOC: '이미지: 로고(가로)',
  IMG_APPICON: '이미지: 앱 아이콘',
};

const DEFAULT_ACTIVITIES = [
  [1, '줄거리 쓰기', '오늘 읽은 부분에서 일어난 일을 순서대로 짧게 써 보세요.', '요약하기'],
  [2, '인상 깊은 장면', '가장 기억에 남는 장면은 무엇인가요? 왜 그 장면이 마음에 남았나요?', '근거 들어 말하기'],
  [3, '등장인물에게 하고 싶은 말', '이야기 속 인물 한 명에게 편지를 써 보세요.', '공감하기'],
  [4, '느낀 점·더 알고 싶은 점', '읽고 나서 든 생각과, 궁금해진 점을 적어 보세요.', '질문하기'],
  [5, '마음에 남는 문장 수집', '책에서 골라 낸 문장을 그대로 옮겨 쓰고, 고른 까닭을 덧붙여 보세요.', '정확히 읽기, 문장 감각'],
  [6, '내가 주인공이라면', '내가 주인공이었다면 그 상황에서 어떻게 했을까요?', '자기 삶과 연결하기'],
  [7, '뒷이야기 상상하기', '다음에 어떤 일이 일어날지 예상해 써 보세요. 다 읽었다면 뒷이야기를 지어 보세요.', '예측하기, 창의적 사고'],
  [8, '그림으로 나타내기', '한 장면을 그리거나 네 칸 만화로 표현해 보세요. (그림판에 그리거나, 종이에 그리고 사진 올리기)', '시각화하기'],
  [9, '친구에게 추천하기', '별점(1~5개)을 주고, 이 책을 어떤 친구에게 왜 추천하는지 써 보세요.', '평가하기'],
];

const ACT_DRAWING = 8;
const ACT_RECOMMEND = 9;

/* ──────────────────────────── API (깃허브 페이지 화면 → 이 서버) ──────────────────────────── */

/** 화면에서 부를 수 있는 함수 목록. 여기에 없는 함수(setup 등)는 밖에서 부를 수 없어요. */
const API = {
  getPublicInfo: function () { return getPublicInfo(); },
  studentLogin: function (a) { return studentLogin(a[0], a[1]); },
  teacherLogin: function (a) { return teacherLogin(a[0]); },
  logout: function (a) { return logout(a[0]); },
  getBootstrap: function (a) { return getBootstrap(a[0]); },
  saveRecord: function (a) { return saveRecord(a[0], a[1]); },
  deleteRecord: function (a) { return deleteRecord(a[0], a[1]); },
  setLibraryStatus: function (a) { return setLibraryStatus(a[0], a[1], a[2]); },
  getLibrary: function (a) { return getLibrary(a[0]); },
  searchCovers: function (a) { return searchCovers(a[0], a[1]); },
  setBookCover: function (a) { return setBookCover(a[0], a[1], a[2], a[3]); },
  uploadImage: function (a) { return uploadImage(a[0], a[1], a[2]); },
  getTeacherData: function (a) { return getTeacherData(a[0]); },
  reviewRecord: function (a) { return reviewRecord(a[0], a[1], a[2], a[3]); },
  updateBook: function (a) { return updateBook(a[0], a[1], a[2]); },
  mergeBooks: function (a) { return mergeBooks(a[0], a[1], a[2]); },
  deleteBook: function (a) { return deleteBook(a[0], a[1]); },
  resetPassword: function (a) { return resetPassword(a[0], a[1], a[2]); },
  updateSettings: function (a) { return updateSettings(a[0], a[1]); },
  changeTeacherPassword: function (a) { return changeTeacherPassword(a[0], a[1], a[2]); },
  makeBook: function (a) { return makeBook(a[0], a[1], a[2], a[3]); },
};

/**
 * 화면(깃허브 페이지)이 보내는 요청: 본문 = {"fn": "함수 이름", "args": [...]}
 * 답: {"ok": true, "result": ...} 또는 {"ok": false, "error": "학생에게 보여 줄 말"}
 */
function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const fn = API.hasOwnProperty(req.fn) ? API[req.fn] : null;
    if (!fn) throw new Error('알 수 없는 요청이에요.');
    const result = fn(Array.isArray(req.args) ? req.args : []);
    out = { ok: true, result: result === undefined ? null : result };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** 주소를 브라우저로 열면 연결 상태를 알려 줌 (배포가 잘 됐는지 확인용) */
function doGet() {
  let ready = false;
  try { ss_(); ready = true; } catch (e) { /* setup 전 */ }
  return ContentService.createTextOutput(JSON.stringify({
    app: APP_TITLE, ok: true, ready: ready,
    message: ready ? '서버가 잘 연결되었어요. 이 주소를 깃허브의 web/config.js에 넣으세요.' : 'setup()을 먼저 실행해 주세요.',
  })).setMimeType(ContentService.MimeType.JSON);
}

/* ──────────────────────────── 처음 설정 ──────────────────────────── */

function setup() {
  const props = PropertiesService.getScriptProperties();
  let ss = null;
  const savedId = props.getProperty('SPREADSHEET_ID');
  if (savedId) {
    try { ss = SpreadsheetApp.openById(savedId); } catch (e) { ss = null; }
  }
  let created = false;
  if (!ss) {
    ss = SpreadsheetApp.getActiveSpreadsheet ? SpreadsheetApp.getActiveSpreadsheet() : null;
  }
  if (!ss) {
    ss = SpreadsheetApp.create(APP_TITLE + ' 데이터');
    created = true;
  }
  props.setProperty('SPREADSHEET_ID', ss.getId());
  _ss = ss;

  ensureSheet_(ss, SHEET.STUDENTS, HEAD.학생, function (sh) {
    const rows = [];
    for (let i = 1; i <= 19; i++) rows.push([String(i), '학생' + i, randomDigits_(4)]);
    sh.getRange(2, 1, rows.length, 3).setValues(rows);
  });
  ensureSheet_(ss, SHEET.BOOKS, HEAD.책);
  ensureSheet_(ss, SHEET.RECORDS, HEAD.기록);
  ensureSettingsSheet_(ss);

  // 처음 만들 때 생기는 빈 '시트1' 정리
  ss.getSheets().forEach(function (sh) {
    const n = sh.getName();
    if ((n === '시트1' || n === 'Sheet1') && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });

  const root = ensureFolder_(props, 'FOLDER_ROOT', null, APP_TITLE);
  ensureFolder_(props, 'FOLDER_COVERS', root, '표지');
  ensureFolder_(props, 'FOLDER_DRAWINGS', root, '그림');
  ensureFolder_(props, 'FOLDER_BOOKS', root, '책 만들기');
  if (created) {
    try { DriveApp.getFileById(ss.getId()).moveTo(root); } catch (e) { /* 그대로 두어도 괜찮음 */ }
  }

  let pw = props.getProperty('TEACHER_PASSWORD');
  if (!pw) {
    pw = randomDigits_(6);
    props.setProperty('TEACHER_PASSWORD', pw);
    props.setProperty('TEACHER_PW_VER', '1');
  }

  Logger.log('✅ 준비 완료!');
  Logger.log('데이터 시트: ' + ss.getUrl());
  Logger.log('드라이브 폴더: ' + root.getUrl());
  Logger.log('선생님 비밀번호: ' + pw + '  (선생님 방 > 설정에서 바꿀 수 있어요)');
  Logger.log('이제 [배포] > [새 배포] > 웹 앱(실행: 나, 액세스: 모든 사용자)으로 배포하고, 웹 앱 URL을 깃허브 web/config.js에 넣으세요.');
}

function ensureSheet_(ss, name, header, seed) {
  let sh = ss.getSheetByName(name);
  if (sh) return sh;
  sh = ss.insertSheet(name);
  sh.getRange(1, 1, sh.getMaxRows(), header.length).setNumberFormat('@'); // 0123 같은 비밀번호·날짜가 바뀌지 않도록 글자로
  sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold').setBackground('#e7efe3');
  sh.setFrozenRows(1);
  if (seed) seed(sh);
  return sh;
}

function ensureSettingsSheet_(ss) {
  if (ss.getSheetByName(SHEET.SETTINGS)) return;
  const sh = ss.insertSheet(SHEET.SETTINGS);
  sh.getRange(1, 1, sh.getMaxRows(), 8).setNumberFormat('@');
  const year = Utilities.formatDate(new Date(), TZ, 'yyyy');
  const settings = [
    ['항목', '값'],
    [SET.CLASS, '우리 반'],
    [SET.YEAR, year],
    [SET.MAX_ACTS, '2'],
    [SET.APPROVAL, '끄기'],
    [SET.BOOK_TITLE, '나의 독서기록장'],
    [SET.INTRO, '한 해 동안 한 쪽 한 쪽 쌓아 온 여러분의 생각을 한 권의 책으로 엮었습니다. 앞으로도 책과 좋은 친구가 되기를 바랍니다.'],
    [SET.IMG_LOGIN, ''],
    [SET.IMG_EMPTY, ''],
    [SET.IMG_LIBRARY, ''],
    [SET.IMG_COVER_GREEN, ''],
    [SET.IMG_COVER_BROWN, ''],
    [SET.IMG_COVER_ORANGE, ''],
    [SET.IMG_BOOK_BG, ''],
    [SET.IMG_LOGO, ''],
    [SET.IMG_LOGO_BAR, ''],
    [SET.IMG_LOGO_DOC, ''],
    [SET.IMG_APPICON, ''],
  ];
  sh.getRange(1, 1, settings.length, 2).setValues(settings);
  const acts = [['번호', '활동 이름', '안내 문구', '키우는 힘', '아이콘(이미지 주소 또는 이모지)']]
    .concat(DEFAULT_ACTIVITIES.map(function (a) { return [String(a[0]), a[1], a[2], a[3], '']; }));
  sh.getRange(1, 4, acts.length, 5).setValues(acts);
  sh.getRange(1, 1, 1, 8).setFontWeight('bold').setBackground('#e7efe3');
  sh.setFrozenRows(1);
  sh.setColumnWidth(1, 220); sh.setColumnWidth(2, 320); sh.setColumnWidth(5, 180); sh.setColumnWidth(6, 420);
}

function ensureFolder_(props, key, parent, name) {
  const id = props.getProperty(key);
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* 새로 만듦 */ }
  }
  const f = parent ? parent.createFolder(name) : DriveApp.createFolder(name);
  props.setProperty(key, f.getId());
  return f;
}

function folder_(key) {
  const id = PropertiesService.getScriptProperties().getProperty(key);
  if (!id) throw new Error('드라이브 폴더가 없어요. 선생님이 setup()을 다시 실행해 주세요.');
  return DriveApp.getFolderById(id);
}

/* ──────────────────────────── 시트 읽고 쓰기 ──────────────────────────── */

let _ss = null;
function ss_() {
  if (_ss) return _ss;
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (id) return (_ss = SpreadsheetApp.openById(id));
  const active = SpreadsheetApp.getActiveSpreadsheet ? SpreadsheetApp.getActiveSpreadsheet() : null;
  if (active) return (_ss = active);
  throw new Error('아직 준비가 안 되었어요. 선생님이 Apps Script에서 setup()을 먼저 실행해 주세요.');
}

function table_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error("'" + name + "' 탭이 없어요. 선생님이 setup()을 다시 실행해 주세요.");
  const values = sh.getDataRange().getValues();
  return { sh: sh, rows: values.slice(1) };
}

function writeRow_(sh, obj, arr) {
  if (obj.row) {
    sh.getRange(obj.row, 1, 1, arr.length).setValues([arr]);
  } else {
    const r = Math.max(sh.getLastRow(), 1) + 1;
    sh.getRange(r, 1, 1, arr.length).setNumberFormat('@').setValues([arr]);
    obj.row = r;
  }
}

function str_(v) {
  if (v === null || v === undefined) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v).trim();
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/* 설정 탭: A:B 항목/값, D:H 활동 목록 */
function loadSettings_() {
  const t = table_(SHEET.SETTINGS);
  const settings = {};
  const activities = [];
  t.rows.forEach(function (r) {
    const k = str_(r[0]);
    if (k) settings[k] = str_(r[1]);
    const n = parseInt(r[3], 10);
    if (n >= 1 && str_(r[4])) {
      activities.push({ num: n, name: str_(r[4]), guide: str_(r[5]), skill: str_(r[6]), icon: normalizeImageUrl_(str_(r[7])) });
    }
  });
  activities.sort(function (a, b) { return a.num - b.num; });
  return { settings: settings, activities: activities };
}

function isOn_(v) { return /^(켜기|켬|켜짐|사용|예|o|on|true|y|yes|1)$/i.test(String(v || '').trim()); }
function maxActs_(settings) { return Math.max(1, parseInt(settings[SET.MAX_ACTS], 10) || 2); }

function clientSettings_(st) {
  return {
    className: st[SET.CLASS] || '',
    year: st[SET.YEAR] || '',
    maxActs: maxActs_(st),
    approval: isOn_(st[SET.APPROVAL]),
    bookTitle: st[SET.BOOK_TITLE] || APP_TITLE,
    intro: st[SET.INTRO] || '',
    images: {
      login: normalizeImageUrl_(st[SET.IMG_LOGIN]),
      empty: normalizeImageUrl_(st[SET.IMG_EMPTY]),
      library: normalizeImageUrl_(st[SET.IMG_LIBRARY]),
      coverGreen: normalizeImageUrl_(st[SET.IMG_COVER_GREEN]),
      coverBrown: normalizeImageUrl_(st[SET.IMG_COVER_BROWN]),
      coverOrange: normalizeImageUrl_(st[SET.IMG_COVER_ORANGE]),
      bookBg: normalizeImageUrl_(st[SET.IMG_BOOK_BG]),
      logo: normalizeImageUrl_(st[SET.IMG_LOGO]),
      logoBar: normalizeImageUrl_(st[SET.IMG_LOGO_BAR]),
      logoDoc: normalizeImageUrl_(st[SET.IMG_LOGO_DOC]),
      appIcon: normalizeImageUrl_(st[SET.IMG_APPICON]),
    },
  };
}

function loadStudents_() {
  const t = table_(SHEET.STUDENTS);
  const list = [];
  t.rows.forEach(function (r, i) {
    const s = { num: str_(r[0]), name: str_(r[1]), pw: str_(r[2]), row: i + 2 };
    if (s.num && s.name) list.push(s);
  });
  return list;
}

function nameMap_(students) {
  const m = {};
  students.forEach(function (s) { m[s.num] = s.name; });
  m[TEACHER_NUM] = TEACHER_NAME;
  return m;
}

function rowToBook_(r, i) {
  return { id: str_(r[0]), title: str_(r[1]), author: str_(r[2]), cover: str_(r[3]), firstBy: str_(r[4]), createdAt: str_(r[5]), row: i + 2 };
}
function bookToRow_(b) { return [b.id, b.title, b.author || '', b.cover || '', b.firstBy || '', b.createdAt || '']; }
function loadBooks_() {
  const t = table_(SHEET.BOOKS);
  const books = t.rows.map(rowToBook_).filter(function (b) { return b.id; });
  return { sh: t.sh, books: books };
}
function pubBook_(b) { return { id: b.id, title: b.title, author: b.author, cover: b.cover, firstBy: b.firstBy, createdAt: b.createdAt }; }

function rowToRecord_(r, i) {
  let contents = {};
  try { contents = r[7] ? JSON.parse(r[7]) : {}; } catch (e) { contents = { 0: str_(r[7]) }; }
  return {
    id: str_(r[0]), date: str_(r[1]), studentNum: str_(r[2]), bookId: str_(r[3]), part: str_(r[4]),
    finished: /^(o|true|예|y|1|다 읽음)$/i.test(str_(r[5])),
    activities: str_(r[6]).split(/[,\s]+/).map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x > 0; }),
    contents: contents, drawingUrl: str_(r[8]), rating: parseInt(r[9], 10) || 0,
    status: str_(r[10]) || STATUS.PRIVATE, memo: str_(r[11]), updatedAt: str_(r[12]), row: i + 2,
  };
}
function recordToRow_(x) {
  return [x.id, x.date, x.studentNum, x.bookId, x.part || '', x.finished ? 'O' : '', x.activities.join(', '),
    JSON.stringify(x.contents || {}), x.drawingUrl || '', x.rating ? String(x.rating) : '', x.status || STATUS.PRIVATE,
    x.memo || '', x.updatedAt || ''];
}
function loadRecords_() {
  const t = table_(SHEET.RECORDS);
  const records = t.rows.map(rowToRecord_).filter(function (r) { return r.id; });
  return { sh: t.sh, records: records };
}
function pubRecord_(x, names) {
  const o = {
    id: x.id, date: x.date, studentNum: x.studentNum, bookId: x.bookId, part: x.part, finished: x.finished,
    activities: x.activities, contents: x.contents, drawingUrl: x.drawingUrl, rating: x.rating,
    status: x.status, memo: x.memo, updatedAt: x.updatedAt,
  };
  if (names) o.studentName = names[x.studentNum] || (x.studentNum + '번');
  return o;
}

/* ──────────────────────────── 작은 도구들 ──────────────────────────── */

function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function nowStamp_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'); }
function newId_(prefix) { return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
function randomDigits_(n) { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 10); return s; }
function clip_(v, n) { return String(v === undefined || v === null ? '' : v).trim().slice(0, n); }

/** 같은 책 묶기: 띄어쓰기·문장부호를 빼고 비교 */
function normTitle_(t) {
  return String(t || '').toLowerCase()
    .replace(/[\s.,·・!?！？'"“”‘’`~\-–—_:;()\[\]{}<>《》〈〉「」『』【】…\/\\|@#$%^&*+=]/g, '');
}

function imageUrl_(fileId) { return 'https://lh3.googleusercontent.com/d/' + fileId; }

/** 드라이브 공유 링크를 화면에서 바로 보이는 이미지 주소로 바꿈 */
function normalizeImageUrl_(u) {
  u = String(u || '').trim();
  if (!u) return '';
  if (/^https:\/\/(drive|docs)\.google\.com\//.test(u)) {
    const m = /\/d\/([\w-]{20,})/.exec(u) || /[?&]id=([\w-]{20,})/.exec(u);
    if (m) return imageUrl_(m[1]);
  }
  return safeUrl_(u) || (u.length <= 8 ? u : ''); // 짧은 값은 이모지 아이콘으로 허용
}

function safeUrl_(u) {
  u = String(u || '').trim();
  if (!u) return '';
  if (/^http:\/\/books\.google/.test(u)) u = u.replace(/^http:/, 'https:');
  return /^https?:\/\/[^\s"'<>]+$/.test(u) ? u.slice(0, 1000) : '';
}

/* ──────────────────────────── 로그인 ──────────────────────────── */

function cache_() { return CacheService.getScriptCache(); }

function startSession_(sess) {
  const token = Utilities.getUuid().replace(/-/g, '');
  cache_().put('sess_' + token, JSON.stringify(sess), SESSION_SECONDS);
  return token;
}

function session_(token) {
  if (!token) throw new Error('LOGIN_EXPIRED');
  const raw = cache_().get('sess_' + String(token));
  if (!raw) throw new Error('LOGIN_EXPIRED');
  const s = JSON.parse(raw);
  if (s.role === 'teacher') {
    const ver = PropertiesService.getScriptProperties().getProperty('TEACHER_PW_VER') || '1';
    if (s.pwv !== ver) throw new Error('LOGIN_EXPIRED');
  }
  cache_().put('sess_' + String(token), raw, SESSION_SECONDS);
  return s;
}

function teacher_(token) {
  const s = session_(token);
  if (s.role !== 'teacher') throw new Error('선생님만 할 수 있어요.');
  return s;
}

function checkFails_(key) {
  const n = Number(cache_().get('fail_' + key) || 0);
  if (n >= MAX_LOGIN_FAILS) throw new Error('비밀번호를 여러 번 틀렸어요. 1분 뒤에 다시 해 보세요.');
}
function addFail_(key) {
  const n = Number(cache_().get('fail_' + key) || 0) + 1;
  cache_().put('fail_' + key, String(n), 60);
  return n;
}

/** 입장 화면에 필요한 정보(이름 목록 등). 비밀번호는 보내지 않음 */
function getPublicInfo() {
  const st = loadSettings_().settings;
  const cs = clientSettings_(st);
  return {
    title: APP_TITLE, className: cs.className, year: cs.year, images: cs.images,
    students: loadStudents_().map(function (s) { return { num: s.num, name: s.name }; }),
  };
}

function studentLogin(num, pw) {
  num = String(num || '').trim();
  checkFails_(num);
  const st = loadStudents_().filter(function (s) { return s.num === num; })[0];
  if (!st) throw new Error('이름을 다시 골라 주세요.');
  const want = st.pw.length < 4 && /^\d+$/.test(st.pw) ? ('0000' + st.pw).slice(-4) : st.pw; // 시트가 0123을 123으로 바꾼 경우
  if (String(pw || '') !== want) {
    const n = addFail_(num);
    throw new Error(n >= MAX_LOGIN_FAILS ? '비밀번호를 여러 번 틀렸어요. 1분 뒤에 다시 해 보세요.' : '비밀번호가 달라요. 다시 눌러 보세요.');
  }
  cache_().remove('fail_' + num);
  return { token: startSession_({ role: 'student', num: st.num, name: st.name }) };
}

function teacherLogin(pw) {
  checkFails_(TEACHER_NUM);
  const props = PropertiesService.getScriptProperties();
  const real = props.getProperty('TEACHER_PASSWORD');
  if (!real) throw new Error('선생님 비밀번호가 아직 없어요. setup()을 먼저 실행해 주세요.');
  if (String(pw || '') !== real) {
    addFail_(TEACHER_NUM);
    throw new Error('선생님 비밀번호가 달라요.');
  }
  cache_().remove('fail_' + TEACHER_NUM);
  const ver = props.getProperty('TEACHER_PW_VER') || '1';
  return { token: startSession_({ role: 'teacher', num: TEACHER_NUM, name: TEACHER_NAME, pwv: ver }) };
}

function logout(token) {
  if (token) cache_().remove('sess_' + String(token));
  return true;
}

/* ──────────────────────────── 1단계: 기록하기 ──────────────────────────── */

/** 로그인 직후 한 번에: 설정·활동·전체 책 목록(자동완성용)·내 기록 */
function getBootstrap(token) {
  const s = session_(token);
  const cfg = loadSettings_();
  const books = loadBooks_().books.map(pubBook_);
  const records = loadRecords_().records
    .filter(function (r) { return r.studentNum === s.num; })
    .map(function (r) { return pubRecord_(r); });
  return {
    me: { num: s.num, name: s.name, role: s.role },
    settings: clientSettings_(cfg.settings),
    activities: cfg.activities,
    books: books,
    records: records,
  };
}

function canEdit_(s, rec) {
  if (s.role === 'teacher' || rec.studentNum === s.num) return true;
  throw new Error('내 기록만 고칠 수 있어요.');
}

/**
 * 기록 저장(새로 쓰기·고치기).
 * input: { id?, title, bookId?, author?, cover?, part, finished, activities:[번호], contents:{번호:글},
 *          drawingUrl?, rating?, sendToLibrary? }
 */
function saveRecord(token, input) {
  const s = session_(token);
  input = input || {};
  const title = clip_(input.title, 120);
  if (!title) throw new Error('책 제목을 적어 주세요.');

  const cfg = loadSettings_();
  const maxActs = maxActs_(cfg.settings);
  const approvalOn = isOn_(cfg.settings[SET.APPROVAL]);
  const valid = cfg.activities.map(function (a) { return a.num; });
  let acts = (input.activities || []).map(function (n) { return parseInt(n, 10); })
    .filter(function (n) { return valid.indexOf(n) >= 0; });
  acts = acts.filter(function (n, i) { return acts.indexOf(n) === i; });
  if (!acts.length) throw new Error('오늘 할 활동을 하나 이상 골라 주세요.');
  if (acts.length > maxActs) throw new Error('활동은 ' + maxActs + '개까지 고를 수 있어요.');

  const contents = {};
  acts.forEach(function (n) { contents[n] = clip_((input.contents || {})[n], 5000); });
  const rating = acts.indexOf(ACT_RECOMMEND) >= 0 ? Math.max(0, Math.min(5, parseInt(input.rating, 10) || 0)) : 0;
  if (acts.indexOf(ACT_RECOMMEND) >= 0 && !rating) throw new Error('별점을 골라 주세요.');
  const drawingUrl = acts.indexOf(ACT_DRAWING) >= 0 ? safeUrl_(input.drawingUrl) : '';

  return withLock_(function () {
    const R = loadRecords_();
    let existing = null;
    if (input.id) {
      existing = R.records.filter(function (r) { return r.id === input.id; })[0];
      if (!existing) throw new Error('기록을 찾을 수 없어요. 이미 지워졌을 수 있어요.');
      canEdit_(s, existing);
    }
    const owner = existing ? existing.studentNum : s.num;
    const book = findOrCreateBook_(title, input.bookId, input.author, input.cover, owner);

    const rec = existing || { id: newId_('R'), date: today_(), studentNum: owner, status: STATUS.PRIVATE, memo: '' };
    rec.bookId = book.id;
    rec.part = clip_(input.part, 200);
    rec.finished = !!input.finished;
    rec.activities = acts;
    rec.contents = contents;
    rec.drawingUrl = drawingUrl;
    rec.rating = rating;
    rec.updatedAt = nowStamp_();

    // 승인 모드에서 학생이 공개된 기록을 고치면 다시 선생님 확인을 받음
    if (existing && s.role !== 'teacher' && approvalOn && rec.status === STATUS.PUBLIC) rec.status = STATUS.PENDING;
    if (input.sendToLibrary) applySend_(rec, true, s, approvalOn);

    writeRow_(R.sh, rec, recordToRow_(rec));
    return { record: pubRecord_(rec), book: pubBook_(book) };
  });
}

function findOrCreateBook_(title, bookId, author, cover, owner) {
  const B = loadBooks_();
  const key = normTitle_(title);
  let book = bookId ? B.books.filter(function (b) { return b.id === bookId; })[0] : null;
  if (book && normTitle_(book.title) !== key) book = null; // 제목을 바꿨으면 다시 찾기
  if (!book) book = B.books.filter(function (b) { return normTitle_(b.title) === key; })[0] || null;
  if (!book) {
    book = { id: newId_('B'), title: title, author: clip_(author, 100), cover: safeUrl_(cover), firstBy: owner, createdAt: today_() };
    writeRow_(B.sh, book, bookToRow_(book));
    return book;
  }
  let changed = false;
  if (!book.author && clip_(author, 100)) { book.author = clip_(author, 100); changed = true; }
  if (!book.cover && safeUrl_(cover)) { book.cover = safeUrl_(cover); changed = true; }
  if (changed) writeRow_(B.sh, book, bookToRow_(book));
  return book;
}

function deleteRecord(token, id) {
  const s = session_(token);
  return withLock_(function () {
    const R = loadRecords_();
    const rec = R.records.filter(function (r) { return r.id === id; })[0];
    if (!rec) return true;
    canEdit_(s, rec);
    R.sh.deleteRow(rec.row);
    return true;
  });
}

/* ──────────────────────────── 2단계: 나누기 ──────────────────────────── */

function applySend_(rec, send, s, approvalOn) {
  if (send) {
    rec.status = (approvalOn && s.role !== 'teacher') ? STATUS.PENDING : STATUS.PUBLIC;
    rec.memo = '';
  } else {
    rec.status = STATUS.PRIVATE;
  }
}

/** 우리반 도서관으로 보내기(send=true) / 돌려받기(send=false) */
function setLibraryStatus(token, id, send) {
  const s = session_(token);
  const approvalOn = isOn_(loadSettings_().settings[SET.APPROVAL]);
  return withLock_(function () {
    const R = loadRecords_();
    const rec = R.records.filter(function (r) { return r.id === id; })[0];
    if (!rec) throw new Error('기록을 찾을 수 없어요.');
    canEdit_(s, rec);
    applySend_(rec, !!send, s, approvalOn);
    rec.updatedAt = nowStamp_();
    writeRow_(R.sh, rec, recordToRow_(rec));
    return pubRecord_(rec);
  });
}

/** 우리반 도서관: 공개된 기록만 책별로 */
function getLibrary(token) {
  session_(token);
  const names = nameMap_(loadStudents_());
  const books = {};
  loadBooks_().books.forEach(function (b) { books[b.id] = b; });
  const groups = {};
  loadRecords_().records.forEach(function (r) {
    if (r.status !== STATUS.PUBLIC || !books[r.bookId]) return;
    (groups[r.bookId] = groups[r.bookId] || []).push(pubRecord_(r, names));
  });
  return Object.keys(groups).map(function (bid) {
    const recs = groups[bid].sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    const rated = recs.filter(function (r) { return r.rating > 0; });
    const readers = {};
    recs.forEach(function (r) { readers[r.studentNum] = true; });
    return {
      book: pubBook_(books[bid]),
      records: recs,
      readers: Object.keys(readers).length,
      ratingCount: rated.length,
      avgRating: rated.length ? Math.round(rated.reduce(function (t, r) { return t + r.rating; }, 0) / rated.length * 10) / 10 : 0,
      lastDate: recs[0].date,
    };
  }).sort(function (a, b) { return a.lastDate < b.lastDate ? 1 : -1; });
}

/** 책 표지 찾기: 카카오(키가 있을 때) → Google Books */
function searchCovers(token, query) {
  session_(token);
  const q = clip_(query, 100);
  if (!q) return [];
  const out = [];
  const seen = {};
  const push = function (item) {
    if (!item.thumbnail || seen[item.thumbnail]) return;
    seen[item.thumbnail] = true;
    out.push(item);
  };
  const kakaoKey = PropertiesService.getScriptProperties().getProperty('KAKAO_API_KEY');
  if (kakaoKey) {
    try {
      const res = UrlFetchApp.fetch('https://dapi.kakao.com/v3/search/book?size=12&query=' + encodeURIComponent(q), {
        headers: { Authorization: 'KakaoAK ' + kakaoKey }, muteHttpExceptions: true,
      });
      if (res.getResponseCode() === 200) {
        (JSON.parse(res.getContentText()).documents || []).forEach(function (d) {
          push({ title: d.title, authors: (d.authors || []).join(', '), publisher: d.publisher || '', thumbnail: safeUrl_(d.thumbnail), source: '카카오' });
        });
      }
    } catch (e) { /* 다음 방법으로 */ }
  }
  try {
    const res = UrlFetchApp.fetch('https://www.googleapis.com/books/v1/volumes?maxResults=12&q=' + encodeURIComponent(q), { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) {
      (JSON.parse(res.getContentText()).items || []).forEach(function (it) {
        const v = it.volumeInfo || {};
        const img = (v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail)) || '';
        push({ title: v.title || '', authors: (v.authors || []).join(', '), publisher: v.publisher || '', thumbnail: safeUrl_(img), source: 'Google' });
      });
    }
  } catch (e) { /* 결과 없음 */ }
  return out.slice(0, 16);
}

/** 표지 정하기: 아직 표지가 없거나, 처음 등록한 학생이거나, 선생님일 때 */
function setBookCover(token, bookId, cover, author) {
  const s = session_(token);
  return withLock_(function () {
    const B = loadBooks_();
    const book = B.books.filter(function (b) { return b.id === bookId; })[0];
    if (!book) throw new Error('책을 찾을 수 없어요.');
    if (s.role !== 'teacher' && book.cover && book.firstBy !== s.num) {
      throw new Error('이 책 표지는 이미 정해져 있어요. 바꾸고 싶으면 선생님께 말씀드려요.');
    }
    const url = safeUrl_(cover);
    if (!url) throw new Error('표지 주소가 올바르지 않아요.');
    book.cover = url;
    if (!book.author && clip_(author, 100)) book.author = clip_(author, 100);
    writeRow_(B.sh, book, bookToRow_(book));
    return pubBook_(book);
  });
}

/** 사진·그림 올리기 (화면에서 미리 줄인 이미지를 받음) */
function uploadImage(token, dataUrl, kind) {
  const s = session_(token);
  const m = /^data:(image\/(png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('사진 파일만 올릴 수 있어요.');
  const bytes = Utilities.base64Decode(m[3]);
  if (bytes.length > 4 * 1024 * 1024) throw new Error('사진이 너무 커요. 더 작은 사진을 골라 주세요.');
  const folder = folder_(kind === 'cover' ? 'FOLDER_COVERS' : 'FOLDER_DRAWINGS');
  const ext = m[2] === 'jpeg' ? 'jpg' : m[2];
  const name = (kind === 'cover' ? '표지' : '그림') + '_' + s.num + '_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd_HHmmss') + '.' + ext;
  const file = folder.createFile(Utilities.newBlob(bytes, m[1], name));
  shareFile_(file);
  return imageUrl_(file.getId());
}

function shareFile_(file) {
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e2) { /* 학교 정책상 공유 불가 */ }
  }
}

/* ──────────────────────────── 3단계: 관리하기 (선생님 방) ──────────────────────────── */

function getTeacherData(token) {
  teacher_(token);
  const cfg = loadSettings_();
  const students = loadStudents_();
  const names = nameMap_(students);
  const recs = loadRecords_().records;
  const books = loadBooks_().books;

  const stats = {};
  recs.forEach(function (r) {
    const st = stats[r.studentNum] = stats[r.studentNum] || { count: 0, books: {}, finished: {}, last: '', pending: 0, public: 0 };
    st.count++;
    st.books[r.bookId] = true;
    if (r.finished) st.finished[r.bookId] = true;
    if (r.date > st.last) st.last = r.date;
    if (r.status === STATUS.PENDING) st.pending++;
    if (r.status === STATUS.PUBLIC) st.public++;
  });
  const bookStats = {};
  recs.forEach(function (r) {
    const b = bookStats[r.bookId] = bookStats[r.bookId] || { count: 0, readers: {} };
    b.count++; b.readers[r.studentNum] = true;
  });

  const props = PropertiesService.getScriptProperties();
  let folderUrl = '';
  try { folderUrl = DriveApp.getFolderById(props.getProperty('FOLDER_ROOT')).getUrl(); } catch (e) { /* 없음 */ }

  return {
    students: students.map(function (s) {
      const st = stats[s.num] || { count: 0, books: {}, finished: {}, last: '', pending: 0, public: 0 };
      return { num: s.num, name: s.name, count: st.count, books: Object.keys(st.books).length, finished: Object.keys(st.finished).length, last: st.last, pending: st.pending, public: st.public };
    }),
    records: recs.map(function (r) { return pubRecord_(r, names); }),
    books: books.map(function (b) {
      const bs = bookStats[b.id] || { count: 0, readers: {} };
      const o = pubBook_(b); o.count = bs.count; o.readers = Object.keys(bs.readers).length;
      return o;
    }),
    settings: clientSettings_(cfg.settings),
    activities: cfg.activities,
    links: { sheet: ss_().getUrl(), folder: folderUrl },
    kakao: !!props.getProperty('KAKAO_API_KEY'),
  };
}

/** 승인(approve=true) 또는 메모와 함께 돌려보내기 */
function reviewRecord(token, id, approve, memo) {
  teacher_(token);
  return withLock_(function () {
    const R = loadRecords_();
    const rec = R.records.filter(function (r) { return r.id === id; })[0];
    if (!rec) throw new Error('기록을 찾을 수 없어요.');
    if (approve) { rec.status = STATUS.PUBLIC; rec.memo = ''; }
    else { rec.status = STATUS.RETURNED; rec.memo = clip_(memo, 300); }
    rec.updatedAt = nowStamp_();
    writeRow_(R.sh, rec, recordToRow_(rec));
    return pubRecord_(rec);
  });
}

function updateBook(token, bookId, fields) {
  teacher_(token);
  fields = fields || {};
  return withLock_(function () {
    const B = loadBooks_();
    const book = B.books.filter(function (b) { return b.id === bookId; })[0];
    if (!book) throw new Error('책을 찾을 수 없어요.');
    if (fields.title !== undefined) {
      const t = clip_(fields.title, 120);
      if (!t) throw new Error('제목을 적어 주세요.');
      const dup = B.books.filter(function (b) { return b.id !== bookId && normTitle_(b.title) === normTitle_(t); })[0];
      if (dup) throw new Error("'" + dup.title + "' 책이 이미 있어요. '합치기'를 써 주세요.");
      book.title = t;
    }
    if (fields.author !== undefined) book.author = clip_(fields.author, 100);
    if (fields.cover !== undefined) book.cover = safeUrl_(fields.cover);
    writeRow_(B.sh, book, bookToRow_(book));
    return pubBook_(book);
  });
}

/** 오타로 두 권이 된 책 합치기: fromId의 기록을 모두 toId로 옮기고 fromId를 지움 */
function mergeBooks(token, fromId, toId) {
  teacher_(token);
  if (!fromId || !toId || fromId === toId) throw new Error('합칠 두 책을 골라 주세요.');
  return withLock_(function () {
    const B = loadBooks_();
    const from = B.books.filter(function (b) { return b.id === fromId; })[0];
    const to = B.books.filter(function (b) { return b.id === toId; })[0];
    if (!from || !to) throw new Error('책을 찾을 수 없어요.');
    const R = loadRecords_();
    let moved = 0;
    if (R.records.length) {
      const col = R.sh.getRange(2, 4, R.sh.getLastRow() - 1, 1).getValues();
      col.forEach(function (c) { if (str_(c[0]) === fromId) { c[0] = toId; moved++; } });
      if (moved) R.sh.getRange(2, 4, col.length, 1).setValues(col);
    }
    if (!to.cover && from.cover) to.cover = from.cover;
    if (!to.author && from.author) to.author = from.author;
    writeRow_(B.sh, to, bookToRow_(to));
    B.sh.deleteRow(from.row);
    return { moved: moved, book: pubBook_(to) };
  });
}

/** 기록이 하나도 없는 책만 지울 수 있음 */
function deleteBook(token, bookId) {
  teacher_(token);
  return withLock_(function () {
    if (loadRecords_().records.some(function (r) { return r.bookId === bookId; })) {
      throw new Error('기록이 남아 있는 책은 지울 수 없어요. 다른 책과 합쳐 주세요.');
    }
    const B = loadBooks_();
    const book = B.books.filter(function (b) { return b.id === bookId; })[0];
    if (book) B.sh.deleteRow(book.row);
    return true;
  });
}

function resetPassword(token, num, newPw) {
  teacher_(token);
  newPw = String(newPw || '').trim();
  if (!/^\d{4}$/.test(newPw)) throw new Error('비밀번호는 숫자 4자리로 정해 주세요.');
  return withLock_(function () {
    const st = loadStudents_().filter(function (s) { return s.num === String(num); })[0];
    if (!st) throw new Error('학생을 찾을 수 없어요.');
    ss_().getSheetByName(SHEET.STUDENTS).getRange(st.row, 3).setNumberFormat('@').setValue(newPw);
    cache_().remove('fail_' + st.num);
    return true;
  });
}

function updateSettings(token, patch) {
  teacher_(token);
  patch = patch || {};
  const map = {};
  if (patch.approval !== undefined) map[SET.APPROVAL] = patch.approval ? '켜기' : '끄기';
  if (patch.intro !== undefined) map[SET.INTRO] = clip_(patch.intro, 2000);
  if (patch.bookTitle !== undefined) map[SET.BOOK_TITLE] = clip_(patch.bookTitle, 60);
  if (patch.className !== undefined) map[SET.CLASS] = clip_(patch.className, 40);
  return withLock_(function () {
    setSettings_(map);
    return clientSettings_(loadSettings_().settings);
  });
}

/** 설정 탭 A:B에 값 쓰기 (항목 줄이 없으면 A열 빈 줄에 새로 만듦) */
function setSettings_(map) {
  const t = table_(SHEET.SETTINGS);
  const used = {};
  Object.keys(map).forEach(function (key) {
    let row = 0;
    t.rows.forEach(function (r, i) { if (str_(r[0]) === key) row = i + 2; });
    if (!row) {
      for (let i = 0; i < t.rows.length && !row; i++) {
        if (!str_(t.rows[i][0]) && !used[i + 2]) row = i + 2;
      }
      if (!row) { row = t.rows.length + 2; while (used[row]) row++; }
      used[row] = true;
      t.sh.getRange(row, 1).setValue(key);
    }
    t.sh.getRange(row, 2).setValue(map[key]);
  });
}

function changeTeacherPassword(token, oldPw, newPw) {
  teacher_(token);
  const props = PropertiesService.getScriptProperties();
  if (String(oldPw || '') !== props.getProperty('TEACHER_PASSWORD')) throw new Error('지금 비밀번호가 달라요.');
  newPw = String(newPw || '').trim();
  if (newPw.length < 4) throw new Error('새 비밀번호는 4글자 이상으로 정해 주세요.');
  const ver = String((parseInt(props.getProperty('TEACHER_PW_VER'), 10) || 1) + 1);
  props.setProperty('TEACHER_PASSWORD', newPw);
  props.setProperty('TEACHER_PW_VER', ver); // 다른 기기의 선생님 로그인은 모두 끝남
  return { token: startSession_({ role: 'teacher', num: TEACHER_NUM, name: TEACHER_NAME, pwv: ver }) };
}
