/* 「나의 독서기록장」 화면 코드 — 서버(Apps Script 웹 앱)에 fetch로 요청합니다. 주소는 config.js에 있어요. */
(function () {
  'use strict';

  const ICONS = { 1: '📜', 2: '✨', 3: '✉️', 4: '💡', 5: '🪶', 6: '🪞', 7: '🚪', 8: '🎨', 9: '💝' };
  const ACT_DRAWING = 8;
  const ACT_RECOMMEND = 9;
  const ST = { PRIVATE: '비공개', PENDING: '승인 대기', PUBLIC: '공개', RETURNED: '돌려받음' };
  const DAYS = ['일', '월', '화', '수', '목', '금', '토'];

  const S = {
    info: null, token: null, me: null, settings: { images: {} }, activities: [], books: [], records: [],
    view: 'boot', params: {}, library: null, teacher: null, editor: null, pin: null,
    coverResults: [], coverTarget: null, makeResults: [], makeType: 'student',
  };

  /* ───────── 저장소 ───────── */
  const LS = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } },
  };
  const TOKEN_KEY = 'rl_token';
  function saveToken(t) { try { sessionStorage.setItem(TOKEN_KEY, t || ''); } catch (e) { /* 무시 */ } }
  function loadToken() { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }

  /* ───────── 서버 부르기 ───────── */
  // 깃허브 페이지의 화면이 Apps Script 웹 앱(…/exec)에 요청을 보냅니다.
  // Content-Type을 text/plain으로 보내야 브라우저의 사전 확인(CORS preflight) 없이 바로 전달됩니다.
  const API_URL = String((window.APP_CONFIG && window.APP_CONFIG.apiUrl) || '').trim();
  async function api(fn, ...args) {
    if (!API_URL) throw new Error('NOT_CONFIGURED');
    let res;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ fn: fn, args: args }),
          redirect: 'follow',
        });
        break;
      } catch (e) {
        if (attempt >= 1) throw new Error('서버에 닿지 못했어요. 인터넷 연결을 확인하고 다시 해 보세요.');
        await new Promise((r) => setTimeout(r, 800));
      }
    }
    let data;
    try { data = await res.json(); } catch (e) {
      throw new Error('서버 답을 읽지 못했어요. (선생님: Apps Script 배포의 액세스 권한이 \'모든 사용자\'인지 확인해 주세요)');
    }
    if (!data || !data.ok) {
      const msg = String((data && data.error) || '').replace(/^(Exception|Error|ScriptError):\s*/i, '');
      throw new Error(msg || '잠시 문제가 생겼어요. 다시 해 보세요.');
    }
    return data.result;
  }
  async function call(fn, ...args) {
    try {
      return await api(fn, ...args);
    } catch (e) {
      if (/LOGIN_EXPIRED/.test(e.message)) { expired(); e.silent = true; }
      throw e;
    }
  }
  async function run(label, fn) {
    busy(label);
    try { return await fn(); } catch (e) {
      if (!e.silent) toast(e.message || '잠시 문제가 생겼어요.');
      throw e;
    } finally { busy(false); }
  }
  function expired() {
    saveToken('');
    S.token = null; S.me = null;
    closeModal();
    go('login');
    toast('다시 들어가 주세요. (오래 쉬어서 문이 닫혔어요)');
  }

  /* ───────── 작은 도구 ───────── */
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function norm(t) { return String(t || '').toLowerCase().replace(/[\s.,·・!?！？'"“”‘’`~\-–—_:;()\[\]{}<>《》〈〉「」『』【】…\/\\|@#$%^&*+=]/g, ''); }
  function hash(s) { let h = 0; s = String(s || ''); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function todayStr() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function fmtDate(s, withYear) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
    if (!m) return esc(s);
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return (withYear ? m[1] + '년 ' : '') + (+m[2]) + '월 ' + (+m[3]) + '일 (' + DAYS[d.getDay()] + ')';
  }
  function stars(n) { n = +n || 0; return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); }
  function byDateAsc(a, b) { return a.date === b.date ? (a.updatedAt < b.updatedAt ? -1 : 1) : (a.date < b.date ? -1 : 1); }
  function isTeacher() { return S.me && S.me.role === 'teacher'; }
  // 앱 이미지는 이 사이트의 images 폴더에 있어요. 설정 탭에 다른 주소를 적으면 그쪽을 씁니다.
  const DEFAULT_IMAGES = {
    login: 'images/login-background.jpg', empty: 'images/empty-shelf.jpg', library: 'images/empty-shelf.jpg',
    coverGreen: 'images/cover-green.png', coverBrown: 'images/cover-brown.png', coverOrange: 'images/cover-orange.png',
    bookBg: 'images/login-background.jpg', logo: 'images/logo-vertical.png', logoBar: 'images/logo-horizontal-light.png',
    logoDoc: 'images/logo-horizontal.png', appIcon: 'images/logo-appicon.png',
  };
  function img(key) {
    return (S.settings.images && S.settings.images[key]) || (S.info && S.info.images && S.info.images[key]) || DEFAULT_IMAGES[key] || '';
  }
  /** 서버(책 만들기)가 이 사이트의 그림을 가져갈 수 있도록 절대 주소로 */
  function absUrl(u) { try { return u ? new URL(u, location.href).href : ''; } catch (e) { return ''; } }
  function actOf(n) { return S.activities.find((a) => a.num === +n) || { num: +n, name: n + '번 활동', guide: '', icon: '' }; }
  function bookOf(id) {
    return S.books.find((b) => b.id === id) ||
      (S.teacher && S.teacher.books.find((b) => b.id === id)) || { id: id, title: '(이름 없는 책)', author: '', cover: '' };
  }
  function upsert(list, item) { const i = list.findIndex((x) => x.id === item.id); if (i >= 0) list[i] = Object.assign({}, list[i], item); else list.push(item); }

  /* ───────── 화면 알림 ───────── */
  let toastTimer = 0;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function busy(label) {
    const el = document.getElementById('busy');
    if (label) { document.getElementById('busy-text').textContent = label; el.hidden = false; } else el.hidden = true;
  }
  function stamp() {
    const el = document.createElement('div');
    el.className = 'stamp';
    el.textContent = '참';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  /* ───────── 모달 ───────── */
  let modalResolve = null;
  function openModal(html, cls) {
    const root = document.getElementById('modal-root');
    root.innerHTML = '<div class="modal-back ' + (cls || '') + '" data-act="backdrop"><div class="modal' + (cls && cls.indexOf('wide') >= 0 ? ' wide' : '') + '" role="dialog" aria-modal="true">' +
      '<button class="modal-x" data-act="closeModal" aria-label="닫기">✕</button>' + html + '</div></div>';
    const f = root.querySelector('[autofocus]');
    if (f) setTimeout(() => f.focus(), 50);
  }
  function closeModal(value) {
    document.getElementById('modal-root').innerHTML = '';
    if (modalResolve) { const r = modalResolve; modalResolve = null; r(value === undefined ? null : value); }
  }
  function confirmBox(msg, ok, danger) {
    return new Promise((resolve) => {
      openModal('<h2>' + esc(msg) + '</h2><div class="row end" style="margin-top:18px"><button class="btn" data-act="closeModal">아니요</button>' +
        '<button class="btn ' + (danger ? 'danger' : 'primary') + '" data-act="modalOk">' + esc(ok || '네') + '</button></div>');
      modalResolve = resolve;
    });
  }
  function promptBox(title, opts) {
    opts = opts || {};
    return new Promise((resolve) => {
      const field = opts.multiline
        ? '<textarea id="prompt-in" rows="4" maxlength="' + (opts.max || 300) + '" placeholder="' + esc(opts.placeholder || '') + '" autofocus>' + esc(opts.value || '') + '</textarea>'
        : '<input id="prompt-in" type="' + (opts.type || 'text') + '" inputmode="' + (opts.inputmode || 'text') + '" maxlength="' + (opts.max || 100) + '" value="' + esc(opts.value || '') + '" placeholder="' + esc(opts.placeholder || '') + '" data-enter="modalOkInput" autofocus>';
      openModal('<h2>' + esc(title) + '</h2>' + (opts.help ? '<p class="muted">' + esc(opts.help) + '</p>' : '') + field +
        '<div class="row end" style="margin-top:16px"><button class="btn" data-act="closeModal">그만두기</button><button class="btn primary" data-act="modalOkInput">' + esc(opts.ok || '확인') + '</button></div>');
      modalResolve = resolve;
    });
  }

  /* ───────── 화면 그리기 ───────── */
  function go(view, params, opts) {
    S.view = view;
    S.params = params || {};
    render(opts);
    if (!(opts && opts.keepScroll)) window.scrollTo(0, 0);
  }
  function render(opts) {
    const y = window.scrollY;
    const v = VIEWS[S.view];
    document.getElementById('app').innerHTML = v ? v() : '';
    if (MOUNT[S.view]) MOUNT[S.view]();
    if (opts && opts.keepScroll) window.scrollTo(0, y);
  }

  function topbar(active) {
    const items = isTeacher()
      ? [['teacher', '🏫 선생님 방'], ['shelf', '📚 선생님 책장'], ['library', '🌳 우리반 도서관']]
      : [['shelf', '📚 내 책장'], ['library', '🌳 우리반 도서관'], ['preview', '📖 내 책 미리보기']];
    const logo = img('logoBar');
    return '<header class="topbar"><div class="topbar-inner">' +
      '<div class="brand">' + (logo ? '<img src="' + esc(logo) + '" alt="나의 독서기록장">' : '「나의 독서기록장」') +
      '</div><nav class="nav">' +
      items.map((it) => '<button class="' + (active === it[0] ? 'on' : '') + '" data-act="nav" data-arg="' + it[0] + '">' + it[1] + '</button>').join('') +
      '<button data-act="logout">🚪 ' + esc(S.me ? S.me.name : '') + ' 나가기</button></nav></div></header>';
  }

  function coverHtml(book) {
    book = book || {};
    if (book.cover) {
      return '<div class="cover"><img src="' + esc(book.cover) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-title="' + esc(book.title) + '" data-id="' + esc(book.id) + '" onerror="App.coverError(this)"></div>';
    }
    return defaultCover(book.title, book.id);
  }
  function defaultCover(title, id) {
    const i = hash(id || title) % 3;
    const im = img(['coverGreen', 'coverBrown', 'coverOrange'][i]);
    return '<div class="cover cover-default ' + (im ? 'img' : 'c' + i) + '"' + (im ? ' style="--cimg:url(\'' + esc(im) + '\')"' : '') +
      '><span class="cover-title">' + esc(title || '') + '</span><span class="cover-leaf">🍃</span></div>';
  }
  function actIcon(act, cls) {
    const ic = act.icon || (ICONS[act.num] && act.num <= 9 ? 'images/activity-' + act.num + '.png' : '');
    if (/^(https?:|images\/)/.test(ic)) return '<img class="' + (cls || '') + '" src="' + esc(ic) + '" alt="">';
    return '<span class="' + (cls || '') + '">' + esc(ic || ICONS[act.num] || '📘') + '</span>';
  }

  /* ───────── 입장 화면 ───────── */
  function viewLogin() {
    const info = S.info || { students: [], images: {} };
    const bg = img('login');
    const logo = img('logo');
    const cards = info.students.map((s) =>
      '<button class="name-card" data-act="pickStudent" data-arg="' + esc(s.num) + '"><span class="num">' + esc(s.num) + '번</span><span class="nm">' + esc(s.name) + '</span></button>').join('');
    const title = '<div class="login-title"><small>' + esc((info.year ? info.year + ' ' : '') + (info.className || '')) + '</small>' +
      (logo ? '<img class="login-logo" src="' + esc(logo) + '" alt="나의 독서기록장">' : '<h1>「나의 독서기록장」</h1>') + '</div>';
    const body = info.students.length
      ? '<p class="login-hint">내 이름을 눌러 주세요</p><div class="name-grid">' + cards + '</div>'
      : '<p class="login-hint">아직 학생 명단이 없어요. 선생님이 시트의 \'학생\' 탭에 이름을 적어 주세요.</p>';
    return '<div class="login' + (bg ? ' has-img' : '') + '"' + (bg ? ' style="--login-bg:url(\'' + esc(bg) + '\')"' : '') + '>' + title +
      (bg ? '<div class="login-panel">' + body + '</div>' : body) +
      '<button class="link-btn teacher-link" data-act="teacherLoginOpen">🔑 선생님 방</button></div>';
  }

  function pinHtml() {
    const p = S.pin;
    const dots = [0, 1, 2, 3].map((i) => '<span class="' + (i < p.digits.length ? 'on' : '') + '"></span>').join('');
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '←']
      .map((k) => '<button data-act="pinKey" data-arg="' + k + '" aria-label="' + (k === 'C' ? '모두 지우기' : k === '←' ? '하나 지우기' : k) + '">' + k + '</button>').join('');
    return '<div class="pin-box"><p class="pin-who">' + esc(p.name) + '</p><p class="muted" style="margin:0">비밀번호 네 자리를 눌러 주세요</p>' +
      '<div class="pin-dots" id="pin-dots">' + dots + '</div><div class="pin-pad">' + keys + '</div><p class="pin-msg" id="pin-msg">' + esc(p.msg || '') + '</p></div>';
  }

  /* ───────── 내 책장 ───────── */
  function myGroups() {
    const g = {};
    S.records.forEach((r) => { (g[r.bookId] = g[r.bookId] || []).push(r); });
    return Object.keys(g).map((bid) => {
      const recs = g[bid].sort(byDateAsc);
      return { book: bookOf(bid), records: recs, first: recs[0].date, last: recs[recs.length - 1].date };
    });
  }

  function viewShelf() {
    const groups = myGroups().sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : 0));
    const returned = S.records.filter((r) => r.status === ST.RETURNED);
    let html = topbar('shelf') + '<main class="wrap">';
    html += '<h1 class="page-title">' + esc(S.me.name) + '의 책장<span class="pen">책 ' + groups.length + '권 · 기록 ' + S.records.length + '개</span></h1>';
    if (returned.length) {
      html += '<div class="notice">↩️ 선생님이 돌려보낸 기록이 ' + returned.length + '개 있어요. 책을 열어 선생님 메모를 확인해 보세요.</div>';
    }
    html += '<section class="bookcase">';
    if (!groups.length) {
      const im = img('empty');
      html += '<div class="empty-shelf">' + (im ? '<img src="' + esc(im) + '" alt="">' : '<div class="empty-art">🐦</div>') +
        '<p style="font-size:1.3rem;margin:0 0 6px">아직 책장이 비어 있어요.</p><p style="margin:0">오른쪽 아래 <b>[+ 새 기록]</b>을 눌러 첫 기록을 남겨 볼까요?</p></div>';
    } else {
      html += '<div class="shelf">' + groups.map((g) =>
        '<button class="shelf-item" data-act="openBook" data-arg="' + esc(g.book.id) + '" title="' + esc(g.book.title) + '">' + coverHtml(g.book) +
        '<span class="count"><b>기록 ' + g.records.length + '</b></span></button>').join('') + '</div>';
    }
    html += '</section></main><button class="fab" data-act="newRecord">＋ 새 기록</button>';
    return html;
  }

  /* ───────── 책 한 권 펼치기 ───────── */
  function canChangeCover(book) {
    return isTeacher() || !book.cover || book.firstBy === S.me.num;
  }

  function viewBook() {
    const book = bookOf(S.params.bookId);
    const recs = S.records.filter((r) => r.bookId === book.id).sort(byDateAsc);
    let html = topbar('shelf') + '<main class="wrap"><div class="book-view">';
    html += '<aside class="book-side">' + coverHtml(book) + '<div><h2>' + esc(book.title) + '</h2><div class="author">' + esc(book.author || '') + '</div>' +
      '<div class="muted small">기록 ' + recs.length + '개' + (recs.some((r) => r.finished) ? ' · <span class="badge">다 읽음</span>' : '') + '</div></div>' +
      '<div class="stack"><button class="btn lamp" data-act="newRecord" data-arg="' + esc(book.id) + '">✏️ 이 책에 새 기록</button>' +
      (canChangeCover(book) ? '<button class="btn" data-act="coverForBook" data-arg="' + esc(book.id) + '">🖼️ 표지 ' + (book.cover ? '바꾸기' : '넣기') + '</button>' : '') +
      '<button class="btn ghost" data-act="nav" data-arg="shelf">← 책장으로</button></div></aside>';
    html += '<section><div class="pages-head"><span class="pen">날짜순으로 넘겨 보기</span>' +
      (recs.length > 1 ? '<div class="pager"><button data-act="pagePrev" aria-label="앞 쪽">◀</button><span><b id="pg-now">1</b> / ' + recs.length + '</span><button data-act="pageNext" aria-label="다음 쪽">▶</button></div>' : '') +
      '</div><div class="pages" id="pages">' +
      (recs.length ? recs.map((r, i) => recordPage(r, { pageNo: i + 1, owner: true })).join('') : '<article class="notebook"><p>이 책의 기록이 없어요.</p></article>') +
      '</div></section></div></main>';
    return html;
  }

  function statusHtml(r) {
    if (r.status === ST.PENDING) return '<div class="rec-status pending">🕓 선생님이 확인 중이에요</div>';
    if (r.status === ST.PUBLIC) return '<div class="rec-status public">🌳 우리반 도서관에 있어요</div>';
    if (r.status === ST.RETURNED) return '<div class="rec-status returned">↩️ 선생님이 돌려보냈어요' + (r.memo ? ': ' + esc(r.memo) : '') + '</div>';
    return '';
  }

  /** 기록 한 쪽. opts: pageNo, owner(내 기록 버튼), showName, teacher(선생님 버튼), compactTitle(책 제목 표시) */
  function recordPage(r, opts) {
    opts = opts || {};
    let h = '<article class="notebook rec" data-id="' + esc(r.id) + '">';
    h += '<div class="rec-meta"><span class="rec-date">' + fmtDate(r.date) + '</span>' +
      (opts.showName ? '<span class="rec-who">' + esc(r.studentName || '') + '</span>' : '') +
      (r.finished ? '<span class="badge">다 읽음</span>' : '') + '</div>';
    if (opts.compactTitle) h += '<div class="rec-act-title">📘 ' + esc(bookOf(r.bookId).title) + '</div>';
    if (r.part) h += '<div class="rec-part"><b>읽은 부분</b>' + esc(r.part) + '</div>';
    r.activities.forEach((n) => {
      const a = actOf(n);
      h += '<div class="rec-act"><div class="rec-act-title">' + actIcon(a) + esc(a.name) + '</div>';
      if (n === ACT_RECOMMEND && r.rating) h += '<div class="rec-stars" aria-label="별점 ' + r.rating + '개">' + stars(r.rating) + '</div>';
      if (n === ACT_DRAWING && r.drawingUrl) h += '<img class="rec-drawing" src="' + esc(r.drawingUrl) + '" alt="그림" loading="lazy">';
      const text = (r.contents || {})[n];
      if (text) h += '<div class="rec-text">' + esc(text) + '</div>';
      h += '</div>';
    });
    if (opts.owner) h += statusHtml(r);
    const btns = [];
    if (opts.owner || opts.teacher) {
      btns.push('<button class="btn small" data-act="editRecord" data-arg="' + esc(r.id) + '">✏️ 고치기</button>');
      const inLib = r.status === ST.PUBLIC || r.status === ST.PENDING;
      btns.push('<button class="btn small ' + (inLib ? '' : 'primary') + '" data-act="toggleLibrary" data-arg="' + esc(r.id) + '">' +
        (inLib ? '↩️ ' + (opts.teacher && !opts.owner ? '도서관에서 내리기' : '돌려받기') : '🌳 우리반 도서관으로 보내기') + '</button>');
      btns.push('<button class="btn small danger" data-act="deleteRecord" data-arg="' + esc(r.id) + '">🗑️ 지우기</button>');
    }
    if (btns.length) h += '<div class="rec-actions">' + btns.join('') + '</div>';
    if (opts.pageNo) h += '<span class="page-no">- ' + opts.pageNo + ' -</span>';
    return h + '</article>';
  }

  /* ───────── 기록 쓰기 ───────── */
  function draftKey(e) { return 'rl_draft_' + (S.me ? S.me.num : '') + '_' + (e.id || 'new'); }

  function newEditor(rec, presetBookId) {
    const b = rec ? bookOf(rec.bookId) : presetBookId ? bookOf(presetBookId) : null;
    return {
      id: rec ? rec.id : '', ownerNum: rec ? rec.studentNum : S.me.num, ownerName: rec ? (rec.studentName || '') : S.me.name,
      date: rec ? rec.date : todayStr(), status: rec ? rec.status : ST.PRIVATE, memo: rec ? rec.memo : '',
      title: b ? b.title : '', bookId: b ? b.id : '', author: b ? b.author : '', cover: b ? b.cover : '',
      part: rec ? rec.part : '', finished: rec ? rec.finished : false,
      acts: rec ? rec.activities.slice() : [], contents: rec ? Object.assign({}, rec.contents) : {},
      rating: rec ? rec.rating : 0, drawingUrl: rec ? rec.drawingUrl : '',
      returnTo: { view: S.view, params: Object.assign({}, S.params) }, savedAt: '',
    };
  }

  async function openEditor(rec, presetBookId) {
    const e = newEditor(rec, presetBookId);
    const mine = e.ownerNum === S.me.num;
    if (mine) {
      const d = LS.get(draftKey(e));
      if (d && d.title !== undefined) {
        const useIt = await confirmBox('쓰다 만 기록이 있어요. 이어서 쓸까요?', '이어 쓰기');
        if (useIt) Object.assign(e, d, { returnTo: e.returnTo });
        else LS.del(draftKey(e));
      }
    }
    S.editor = e;
    go('editor');
  }

  function recentActs(e) {
    if (e.ownerNum !== S.me.num || S.records.length < 2) return null;
    const recent = S.records.filter((r) => r.id !== e.id).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
    const used = {};
    recent.forEach((r) => r.activities.forEach((n) => { used[n] = true; }));
    return used;
  }

  function viewEditor() {
    const e = S.editor;
    const max = S.settings.maxActs || 2;
    const used = recentActs(e);
    const editingOther = e.ownerNum !== S.me.num;
    const book = { id: e.bookId, title: e.title, cover: e.cover };
    const existingBook = e.bookId ? bookOf(e.bookId) : null;
    const coverBtn = !existingBook || canChangeCover(existingBook);

    let h = topbar(editingOther ? 'teacher' : 'shelf') + '<main class="wrap"><div class="editor">';
    h += '<div class="row between" style="margin-bottom:10px"><button class="btn ghost" data-act="editorBack">← 돌아가기</button>' +
      (editingOther ? '<span class="badge wood">' + esc(e.ownerName) + ' 학생의 기록 고치는 중</span>' : '') + '</div>';
    h += '<article class="notebook">';
    h += '<div class="ed-top"><span class="ed-date">' + fmtDate(e.date) + '</span><span class="muted small">' + (e.id ? '기록 고치기' : '새 기록') + '</span></div>';
    if (e.status === ST.RETURNED && e.memo) h += '<div class="rec-status returned" style="margin-bottom:12px">↩️ 선생님 메모: ' + esc(e.memo) + '</div>';

    h += '<div class="ed-field"><label class="ed-label" for="ed-title">책 제목</label><div class="book-pick"><div id="pick-cover">' + coverHtml(book.title ? book : { title: '?' }) + '</div><div class="grow">' +
      '<input id="ed-title" class="line-input title-input" type="text" autocomplete="off" maxlength="120" placeholder="책 제목을 적어 보세요" value="' + esc(e.title) + '" data-input="edTitle" data-blur="hideSuggest">' +
      '<div id="book-state" class="small" style="line-height:var(--line)">' + bookStateHtml() + '</div>' +
      '<div id="suggest"></div>' +
      (coverBtn ? '<button class="btn small" data-act="coverForEditor">🖼️ 표지 찾기·사진 올리기</button>' : '') +
      '</div></div></div>';

    h += '<div class="ed-field"><label class="ed-label" for="ed-part">읽은 부분</label><div class="part-row">' +
      '<input id="ed-part" class="line-input" type="text" maxlength="200" placeholder="예) 12쪽~30쪽, 또는 3장 ‘비밀의 숲’" value="' + esc(e.part) + '" data-input="edField" data-field="part">' +
      '<button class="toggle-done ' + (e.finished ? 'on' : '') + '" data-act="toggleFinished" aria-pressed="' + e.finished + '"><span class="box">' + (e.finished ? '✓' : '') + '</span>다 읽음</button></div></div>';

    h += '<div class="acts-head"><span class="ed-label">오늘 할 활동</span><span class="pen">' + max + '개까지 고를 수 있어요 (' + e.acts.length + '/' + max + ')</span></div>';
    h += '<div class="stickers">' + S.activities.map((a) => {
      const on = e.acts.indexOf(a.num) >= 0;
      const isNew = used && !used[a.num];
      const hasImg = /^https?:/.test(a.icon || '');
      return '<button class="sticker ' + (on ? 'on' : '') + (!on && e.acts.length >= max ? ' dim' : '') + '" data-act="toggleAct" data-arg="' + a.num + '" aria-pressed="' + on + '" title="' + esc(a.guide) + '">' +
        (isNew ? '<span class="new-badge">새로운 활동</span>' : '') +
        '<span class="disc' + (hasImg ? ' has-img' : '') + '">' + actIcon(a) + '</span>' + esc(a.name) + '</button>';
    }).join('') + '</div>';

    e.acts.forEach((n) => { h += actBlock(actOf(n), e); });

    h += '<div class="ed-actions">';
    const inLib = e.status === ST.PUBLIC || e.status === ST.PENDING;
    h += '<button class="btn big primary" data-act="saveRecord">💾 저장</button>';
    if (!inLib) h += '<button class="btn big lamp" data-act="saveAndSend">🌳 저장하고 우리반 도서관으로 보내기</button>';
    h += '</div>';
    if (!editingOther) h += '<div class="draft-note" id="draft-note">' + (e.savedAt ? '임시 저장됨 ' + esc(e.savedAt) : '쓰는 동안 이 기기에 자동으로 임시 저장돼요') + '</div>';
    h += '<span class="page-no">- 나의 독서기록장 -</span></article></div></main>';
    return h;
  }

  function bookStateHtml() {
    const e = S.editor;
    if (!e.title.trim()) return '<span class="muted">우리 반에 이미 있는 책이면 아래에서 골라 주세요</span>';
    if (e.bookId) return '<span class="book-tag">📚 우리 반 책장에 있는 책</span>' + (e.author ? '<span class="muted">' + esc(e.author) + '</span>' : '');
    const same = S.books.find((b) => norm(b.title) === norm(e.title));
    if (same) return '<span class="book-tag">📚 우리 반 책장에 있는 책으로 묶여요</span>';
    return '<span class="book-tag new">✨ 새 책으로 등록돼요</span>' + (e.author ? '<span class="muted">' + esc(e.author) + '</span>' : '');
  }

  function actBlock(a, e) {
    let h = '<section class="act-block"><div class="act-title">' + actIcon(a, 'mini') + esc(a.name) +
      '<button class="btn ghost small" data-act="toggleAct" data-arg="' + a.num + '" aria-label="활동 빼기" style="margin-left:auto;min-height:34px">✕</button></div>' +
      '<div class="act-guide">' + esc(a.guide) + '</div>';
    if (a.num === ACT_RECOMMEND) {
      h += '<div class="stars" role="radiogroup" aria-label="별점">' + [1, 2, 3, 4, 5].map((n) =>
        '<button class="' + (n <= e.rating ? 'on' : '') + '" data-act="setRating" data-arg="' + n + '" aria-label="별 ' + n + '개">★</button>').join('') +
        '<span class="pen" style="font-size:1.3rem;margin-left:8px">' + (e.rating ? e.rating + '개' : '별을 눌러 주세요') + '</span></div>';
    }
    if (a.num === ACT_DRAWING) {
      h += '<div class="drawing-box">' + (e.drawingUrl ? '<img src="' + esc(e.drawingUrl) + '" alt="내 그림">' : '<div class="drawing-empty">아직 그림이 없어요</div>') +
        '<div class="row" style="justify-content:center;margin-top:8px"><button class="btn" data-act="openDrawPad">🖌️ 그림판에 ' + (e.drawingUrl ? '새로 ' : '') + '그리기</button>' +
        '<label class="btn file-btn">📷 종이 그림 사진 올리기<input type="file" accept="image/*" capture="environment" data-change="drawingPhoto"></label>' +
        (e.drawingUrl ? '<button class="btn danger" data-act="removeDrawing">그림 빼기</button>' : '') + '</div></div>';
    }
    h += '<textarea class="lined" rows="4" maxlength="5000" data-input="edContent" data-num="' + a.num + '" placeholder="' +
      (a.num === ACT_DRAWING ? '그림에 대한 설명을 적어도 좋아요' : '여기에 써 보세요') + '">' + esc(e.contents[a.num] || '') + '</textarea></section>';
    return h;
  }

  function autosize(el) {
    el.style.height = 'auto';
    const line = 34;
    el.style.height = Math.max(line * 4, Math.ceil(el.scrollHeight / line) * line) + 'px';
  }

  let draftTimer = 0;
  function scheduleDraft() {
    const e = S.editor;
    if (!e || e.ownerNum !== S.me.num) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      const d = new Date();
      e.savedAt = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      const copy = Object.assign({}, e);
      delete copy.returnTo;
      if (LS.set(draftKey(e), copy)) {
        const n = document.getElementById('draft-note');
        if (n) n.textContent = '임시 저장됨 ' + e.savedAt;
      }
    }, 600);
  }

  function renderSuggest() {
    const e = S.editor;
    const box = document.getElementById('suggest');
    if (!box || !e) return;
    const q = norm(e.title);
    if (!q || S.suggestHidden) { box.innerHTML = ''; return; }
    const list = S.books.filter((b) => norm(b.title).indexOf(q) >= 0 && b.id !== e.bookId).slice(0, 6);
    box.innerHTML = list.length ? '<div class="suggest">' + list.map((b) =>
      '<button data-act="pickBook" data-arg="' + esc(b.id) + '">' + coverHtml(b) + '<span><span class="t">' + esc(b.title) + '</span><br><span class="a">' + esc(b.author || '우리 반 책장') + '</span></span></button>').join('') + '</div>' : '';
  }

  function refreshBookPick() {
    const e = S.editor;
    if (!e) return;
    const pc = document.getElementById('pick-cover');
    if (pc) pc.innerHTML = coverHtml(e.title ? { id: e.bookId, title: e.title, cover: e.cover } : { title: '?' });
    const bs = document.getElementById('book-state');
    if (bs) bs.innerHTML = bookStateHtml();
  }

  /* ───────── 우리반 도서관 ───────── */
  async function loadLibrary(silent) {
    const data = silent ? await call('getLibrary', S.token) : await run('도서관 책장을 펼치는 중…', () => call('getLibrary', S.token));
    S.library = data;
    data.forEach((g) => upsert(S.books, g.book));
    return data;
  }

  function viewLibrary() {
    const lib = S.library || [];
    const sort = S.params.sort || 'recent';
    const list = lib.slice();
    if (sort === 'readers') list.sort((a, b) => b.readers - a.readers || b.records.length - a.records.length);
    if (sort === 'rating') list.sort((a, b) => b.avgRating - a.avgRating || b.ratingCount - a.ratingCount);
    const banner = img('library');
    let h = topbar('library') + '<main class="wrap">';
    h += '<div class="lib-banner"' + (banner ? ' style="--lib-img:url(\'' + esc(banner) + '\')"' : '') + '><h1>우리반 도서관</h1></div>';
    h += '<div class="row between"><div class="sort-tabs">' + [['recent', '🕒 새로 온 책'], ['readers', '👫 많이 읽은 책'], ['rating', '⭐ 별점 높은 책']].map((s) =>
      '<button class="' + (sort === s[0] ? 'on' : '') + '" data-act="libSort" data-arg="' + s[0] + '">' + s[1] + '</button>').join('') +
      '</div><button class="btn small" data-act="libReload">🔄 새로 보기</button></div>';
    if (!list.length) {
      h += '<div class="panel center"><p style="font-size:1.2rem">아직 도서관에 온 기록이 없어요.</p><p class="muted">내 기록에서 <b>[우리반 도서관으로 보내기]</b>를 누르면 친구들과 나눌 수 있어요.</p></div>';
    } else {
      h += '<div class="lib-grid">' + list.map((g) =>
        '<button class="lib-card" data-act="openLibBook" data-arg="' + esc(g.book.id) + '">' + coverHtml(g.book) +
        '<span class="t">' + esc(g.book.title) + '</span><span class="m">친구 ' + g.readers + '명 · 기록 ' + g.records.length + '개' +
        (g.avgRating ? '<br><span class="star">★ ' + g.avgRating.toFixed(1) + '</span> (' + g.ratingCount + ')' : '') + '</span></button>').join('') + '</div>';
    }
    return h + '</main>';
  }

  function viewLibBook() {
    const g = (S.library || []).find((x) => x.book.id === S.params.bookId);
    let h = topbar('library') + '<main class="wrap"><button class="btn ghost" data-act="nav" data-arg="library" style="margin-bottom:10px">← 도서관으로</button>';
    if (!g) return h + '<div class="panel">이 책의 공개된 기록이 없어요.</div></main>';
    h += '<div class="lib-book-head">' + coverHtml(g.book) + '<div><h2>' + esc(g.book.title) + '</h2><div class="muted">' + esc(g.book.author || '') + '</div>' +
      '<p style="margin:8px 0 0">친구 ' + g.readers + '명이 기록 ' + g.records.length + '개를 나눴어요.' +
      (g.avgRating ? ' <span class="rec-stars" style="font-size:1.1rem">' + stars(Math.round(g.avgRating)) + '</span> <b>' + g.avgRating.toFixed(1) + '</b>' : '') + '</p>' +
      '<button class="btn small lamp" data-act="newRecord" data-arg="' + esc(g.book.id) + '" style="margin-top:10px">✏️ 나도 이 책 기록하기</button></div></div>';
    h += '<div class="lib-records">' + g.records.map((r) => recordPage(r, { showName: true, teacher: isTeacher(), owner: r.studentNum === S.me.num && !isTeacher() })).join('') + '</div>';
    return h + '</main>';
  }

  /* ───────── 내 책 미리보기 ───────── */
  function viewPreview() {
    const groups = myGroups().sort((a, b) => (a.first < b.first ? -1 : 1));
    const st = S.settings;
    let h = topbar('preview') + '<main class="wrap"><h1 class="page-title">내 책 미리보기<span class="pen">학년 말에 이런 책이 만들어져요</span></h1>';
    if (!groups.length) return h + '<div class="panel center">기록을 남기면 내 책이 조금씩 채워져요. 📖</div></main>';

    const recs = S.records;
    const actCount = {};
    recs.forEach((r) => r.activities.forEach((n) => { actCount[n] = (actCount[n] || 0) + 1; }));
    const top = Object.keys(actCount).sort((a, b) => actCount[b] - actCount[a]).slice(0, 3).map((n) => esc(actOf(n).name) + ' ' + actCount[n] + '번').join(' · ');
    const dates = recs.map((r) => r.date).sort();
    const bg = img('bookBg');
    const logo = img('logoDoc');

    h += '<div class="preview">';
    h += '<section class="pv-page pv-cover">' + (logo ? '<img src="' + esc(logo) + '" alt="" style="width:55%;margin-top:6%">' : '') +
      '<div class="yr">' + esc((st.year || '') + ' ' + (st.className || '')) + '</div><h1>' + esc(st.bookTitle || '나의 독서기록장') + '</h1><div class="who">' + esc(S.me.name) + '</div>' +
      '<div class="muted small">' + fmtDate(dates[0], true) + ' ~ ' + fmtDate(dates[dates.length - 1], true) + '</div>' +
      (bg ? '<img class="bg" src="' + esc(bg) + '" alt="">' : '<div class="art">🍃📖🍃</div>') + '</section>';
    h += '<section class="pv-page auto"><h2>여는 글</h2><p style="white-space:pre-wrap">' + esc(st.intro || '') + '</p><p class="pen" style="text-align:right;font-size:1.4rem;color:var(--wood)">— 선생님이</p>' +
      '<h2 style="margin-top:20px">나의 독서 통계</h2><table class="pv-stats" style="width:100%;border-collapse:collapse">' +
      '<tr><td>읽은 책</td><td>' + groups.length + '권 (끝까지 읽은 책 ' + groups.filter((g) => g.records.some((r) => r.finished)).length + '권)</td></tr>' +
      '<tr><td>남긴 기록</td><td>' + recs.length + '개</td></tr><tr><td>많이 한 활동</td><td>' + (top || '-') + '</td></tr></table></section>';
    h += '<section class="pv-page auto"><h2>차례</h2><ol class="pv-toc">' + groups.map((g) => '<li>' + esc(g.book.title) + ' <span class="muted small">(기록 ' + g.records.length + '개)</span></li>').join('') + '</ol></section>';
    groups.forEach((g) => {
      h += '<section class="pv-page auto"><h3>' + esc(g.book.title) + '</h3><div class="center muted small">' + esc(g.book.author || '') + '</div>' +
        (g.book.cover ? '<div class="center" style="margin:8px 0"><img src="' + esc(g.book.cover) + '" alt="" style="height:110px;border-radius:2px 6px 6px 2px"></div>' : '') +
        g.records.map((r) => '<div class="pv-rec"><div class="d">' + fmtDate(r.date) + (r.part ? ' <span class="muted small" style="font-family:var(--f-body)">· ' + esc(r.part) + '</span>' : '') + '</div>' +
          r.activities.map((n) => '<div class="an">● ' + esc(actOf(n).name) + '</div>' +
            (n === ACT_RECOMMEND && r.rating ? '<div class="rec-stars">' + stars(r.rating) + '</div>' : '') +
            (n === ACT_DRAWING && r.drawingUrl ? '<img src="' + esc(r.drawingUrl) + '" alt="">' : '') +
            '<p>' + esc((r.contents || {})[n] || '') + '</p>').join('') + '</div>').join('') + '</section>';
    });
    const sugg = suggestions();
    h += '<section class="pv-page auto center"><h2>다음에 읽고 싶은 책</h2>' +
      (sugg.length ? '<p class="pen" style="font-size:1.4rem;color:var(--lamp-dark)">친구들이 추천한 책 중에서</p>' + sugg.map((s) => '<p style="margin:4px 0">「' + esc(s.book.title) + '」' + (s.avgRating ? ' ★' + s.avgRating.toFixed(1) : '') + '</p>').join('') : '') +
      '<p class="pen" style="font-size:1.4rem;color:var(--lamp-dark);margin-top:20px">내가 적어 보는 다음 책</p>' + '<p style="color:#c9bfa8">______________________________</p>'.repeat(4) + '</section>';
    return h + '</div></main>';
  }

  function suggestions() {
    const mine = {};
    S.records.forEach((r) => { mine[r.bookId] = true; });
    return (S.library || []).filter((g) => !mine[g.book.id])
      .sort((a, b) => (b.avgRating || 3) + b.records.length * 0.1 - ((a.avgRating || 3) + a.records.length * 0.1)).slice(0, 5);
  }

  /* ───────── 선생님 방 ───────── */
  async function loadTeacher(silent) {
    const t = silent ? await call('getTeacherData', S.token) : await run('선생님 방을 여는 중…', () => call('getTeacherData', S.token));
    S.teacher = t;
    S.settings = t.settings;
    S.activities = t.activities;
    t.books.forEach((b) => upsert(S.books, b));
    return t;
  }

  function viewTeacher() {
    const t = S.teacher;
    if (!t) return topbar('teacher') + '<main class="wrap"><div class="boot"><div class="spinner"></div></div></main>';
    const tab = S.params.tab || 'overview';
    const pending = t.records.filter((r) => r.status === ST.PENDING);
    const tabs = [['overview', '📊 현황'], ['pending', '🕓 승인 대기'], ['records', '📝 모든 기록'], ['books', '📚 책 관리'], ['make', '📖 책 만들기'], ['settings', '⚙️ 설정']];
    let h = topbar('teacher') + '<main class="wrap"><h1 class="page-title">선생님 방<span class="pen">' + esc((t.settings.year || '') + ' ' + (t.settings.className || '')) + '</span></h1>';
    h += '<div class="tabs" role="tablist">' + tabs.map((x) => '<button role="tab" class="' + (tab === x[0] ? 'on' : '') + '" data-act="tTab" data-arg="' + x[0] + '">' + x[1] +
      (x[0] === 'pending' && pending.length ? '<span class="count">' + pending.length + '</span>' : '') + '</button>').join('') + '</div>';
    h += ({ overview: tOverview, pending: tPending, records: tRecords, books: tBooks, make: tMake, settings: tSettings }[tab] || tOverview)(t);
    return h + '</main>';
  }

  function tOverview(t) {
    const studs = t.students;
    const total = t.records.filter((r) => r.studentNum !== 'T').length;
    const maxC = Math.max(1, ...studs.map((s) => s.count));
    let h = '<div class="kpis">' + [
      [studs.length + '명', '우리 반 학생'], [total + '개', '전체 기록'], [t.books.length + '권', '등록된 책'],
      [t.records.filter((r) => r.status === ST.PUBLIC).length + '개', '도서관 공개'], [t.records.filter((r) => r.status === ST.PENDING).length + '개', '승인 대기'],
    ].map((k) => '<div class="kpi"><div class="v">' + k[0] + '</div><div class="k">' + k[1] + '</div></div>').join('') + '</div>';
    h += '<div class="panel"><div class="row between"><h3>학생별 기록 현황</h3><div class="row">' +
      '<a class="btn small" href="' + esc(t.links.sheet) + '" target="_blank" rel="noopener">📄 데이터 시트 열기</a>' +
      (t.links.folder ? '<a class="btn small" href="' + esc(t.links.folder) + '" target="_blank" rel="noopener">📁 드라이브 폴더</a>' : '') +
      '<button class="btn small" data-act="tReload">🔄 새로 보기</button></div></div>' +
      '<p class="muted small">학생 이름을 바꾸거나 더하려면 데이터 시트의 \'학생\' 탭에서 고치세요. 비밀번호를 잊은 학생은 [비밀번호 바꾸기]로 새로 정해 주세요.</p>';
    h += '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>번호</th><th>이름</th><th>기록 수</th><th></th><th>읽은 책</th><th>다 읽은 책</th><th>공개</th><th>마지막 기록</th><th></th></tr></thead><tbody>' +
      studs.map((s) => '<tr><td>' + esc(s.num) + '</td><td><b>' + esc(s.name) + '</b></td><td class="num">' + s.count + '</td>' +
        '<td style="width:20%"><div class="bar"><i style="width:' + Math.round(s.count / maxC * 100) + '%"></i></div></td>' +
        '<td class="num">' + s.books + '</td><td class="num">' + s.finished + '</td><td class="num">' + s.public + (s.pending ? ' <span class="badge lamp">대기 ' + s.pending + '</span>' : '') + '</td>' +
        '<td>' + (s.last ? fmtDate(s.last) : '<span class="muted">-</span>') + '</td>' +
        '<td><div class="row" style="flex-wrap:nowrap"><button class="btn small" data-act="tStudentRecords" data-arg="' + esc(s.num) + '">기록 보기</button>' +
        '<button class="btn small" data-act="tResetPw" data-arg="' + esc(s.num) + '">비밀번호 바꾸기</button></div></td></tr>').join('') +
      '</tbody></table></div></div>';
    return h;
  }

  function approvalSwitch(on) {
    return '<button class="switch ' + (on ? 'on' : '') + '" data-act="tToggleApproval" aria-pressed="' + on + '"><span class="track"></span>도서관 승인 사용: ' + (on ? '켜짐' : '꺼짐') + '</button>';
  }

  function tPending(t) {
    const list = t.records.filter((r) => r.status === ST.PENDING).sort(byDateAsc);
    let h = '<div class="panel">' + approvalSwitch(t.settings.approval) +
      '<p class="muted small" style="margin:6px 0 0">켜 두면 학생이 보낸 기록은 선생님이 승인한 뒤 도서관에 공개돼요. 끄면 보내는 즉시 공개돼요.</p></div>';
    if (!list.length) return h + '<div class="panel center muted">확인을 기다리는 기록이 없어요. 👍</div>';
    h += '<div class="lib-records">' + list.map((r) => {
      let page = recordPage(r, { showName: true, compactTitle: true });
      page = page.replace(/<\/article>$/, '<div class="rec-actions"><button class="btn small primary" data-act="tApprove" data-arg="' + esc(r.id) + '">✅ 승인하기</button>' +
        '<button class="btn small" data-act="tReject" data-arg="' + esc(r.id) + '">↩️ 메모 달아 돌려보내기</button>' +
        '<button class="btn small" data-act="editRecord" data-arg="' + esc(r.id) + '">✏️ 고치기</button></div></article>');
      return page;
    }).join('') + '</div>';
    return h;
  }

  function tRecords(t) {
    const f = S.params;
    let list = t.records.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    if (f.student) list = list.filter((r) => r.studentNum === f.student);
    if (f.book) list = list.filter((r) => r.bookId === f.book);
    if (f.status) list = list.filter((r) => r.status === f.status);
    const booksSorted = t.books.slice().sort((a, b) => a.title.localeCompare(b.title, 'ko'));
    let h = '<div class="filters">' +
      '<select data-change="tFilter" data-field="student"><option value="">모든 학생</option>' + t.students.map((s) => '<option value="' + esc(s.num) + '"' + (f.student === s.num ? ' selected' : '') + '>' + esc(s.num + '. ' + s.name) + '</option>').join('') + '<option value="T"' + (f.student === 'T' ? ' selected' : '') + '>선생님</option></select>' +
      '<select data-change="tFilter" data-field="book"><option value="">모든 책</option>' + booksSorted.map((b) => '<option value="' + esc(b.id) + '"' + (f.book === b.id ? ' selected' : '') + '>' + esc(b.title) + '</option>').join('') + '</select>' +
      '<select data-change="tFilter" data-field="status"><option value="">모든 상태</option>' + [ST.PRIVATE, ST.PENDING, ST.PUBLIC, ST.RETURNED].map((s) => '<option' + (f.status === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select>' +
      '<span class="muted" style="align-self:center">' + list.length + '개</span></div>';
    if (!list.length) return h + '<div class="panel center muted">해당하는 기록이 없어요.</div>';
    h += '<div class="panel tbl-wrap"><table class="tbl"><thead><tr><th>날짜</th><th>이름</th><th>책</th><th>활동</th><th>상태</th><th></th></tr></thead><tbody>' +
      list.slice(0, 300).map((r) => '<tr><td>' + fmtDate(r.date) + '</td><td>' + esc(r.studentName) + '</td><td>' + esc(bookOf(r.bookId).title) + '</td>' +
        '<td class="small">' + r.activities.map((n) => esc(actOf(n).name)).join(', ') + '</td><td>' + statusBadge(r.status) + '</td>' +
        '<td><div class="row" style="flex-wrap:nowrap"><button class="btn small" data-act="tViewRecord" data-arg="' + esc(r.id) + '">보기</button>' +
        '<button class="btn small" data-act="editRecord" data-arg="' + esc(r.id) + '">고치기</button>' +
        '<button class="btn small danger" data-act="deleteRecord" data-arg="' + esc(r.id) + '">지우기</button></div></td></tr>').join('') +
      '</tbody></table>' + (list.length > 300 ? '<p class="muted small">최근 300개만 보여요. 위에서 학생이나 책을 골라 좁혀 보세요.</p>' : '') + '</div>';
    return h;
  }

  function statusBadge(s) {
    const c = { 공개: '', '승인 대기': 'lamp', 돌려받음: 'wood', 비공개: 'gray' }[s];
    return '<span class="badge ' + (c === undefined ? 'gray' : c) + '">' + esc(s) + '</span>';
  }

  function tBooks(t) {
    const list = t.books.slice().sort((a, b) => a.title.localeCompare(b.title, 'ko'));
    let h = '<div class="panel"><h3>책 관리</h3><p class="muted small" style="margin-top:0">오타 때문에 같은 책이 두 권으로 나뉘었다면 [합치기]로 한 권에 모아 주세요. 기록은 모두 남아요.</p>';
    h += list.map((b) => '<div class="list-item">' + coverHtml(b) + '<div class="info"><div class="t">' + esc(b.title) + '</div><div class="muted small">' + esc(b.author || '지은이 없음') +
      ' · 기록 ' + b.count + '개 · 읽은 학생 ' + b.readers + '명</div></div><div class="row">' +
      '<button class="btn small" data-act="tEditBook" data-arg="' + esc(b.id) + '">고치기</button>' +
      '<button class="btn small" data-act="coverForBook" data-arg="' + esc(b.id) + '">표지</button>' +
      '<button class="btn small" data-act="tMergeBook" data-arg="' + esc(b.id) + '">합치기</button>' +
      (b.count ? '' : '<button class="btn small danger" data-act="tDeleteBook" data-arg="' + esc(b.id) + '">지우기</button>') +
      '</div></div>').join('') || '<p class="muted">아직 등록된 책이 없어요.</p>';
    return h + '</div>';
  }

  function tMake(t) {
    const type = S.makeType;
    const booksSorted = t.books.filter((b) => b.count).sort((a, b) => a.title.localeCompare(b.title, 'ko'));
    const withRecs = t.students.filter((s) => s.count);
    let h = '<div class="panel"><h3>책으로 엮기</h3><p class="muted small" style="margin-top:0">구글 문서로 만들어 드라이브 \'책 만들기\' 폴더에 PDF와 함께 저장해요. 문서는 인쇄 전에 마음대로 다듬을 수 있어요.</p>' +
      '<div class="radio-cards">' + [
        ['student', '📗 나의 독서기록장', '한 학생의 1년 기록 (개인별)'],
        ['class', '📚 우리반 독서 문집', '도서관에 공개된 기록을 책별로'],
        ['book', '📘 한 권의 책, 우리반의 생각', '같은 책에 대한 친구들의 기록 (온책읽기)'],
      ].map((c) => '<button class="radio-card ' + (type === c[0] ? 'on' : '') + '" data-act="tMakeType" data-arg="' + c[0] + '"><b>' + c[1] + '</b><span class="muted small">' + c[2] + '</span></button>').join('') + '</div>';
    if (type === 'student') {
      h += '<div class="row"><select id="mk-student" style="max-width:280px">' + t.students.map((s) => '<option value="' + esc(s.num) + '">' + esc(s.num + '. ' + s.name + ' (기록 ' + s.count + ')') + '</option>').join('') + '</select>' +
        '<button class="btn primary" data-act="tMakeOne">이 학생 책 만들기</button>' +
        '<button class="btn lamp" data-act="tMakeAll"' + (withRecs.length ? '' : ' disabled') + '>기록 있는 학생 모두 만들기 (' + withRecs.length + '명)</button></div>';
    } else if (type === 'class') {
      h += '<button class="btn primary" data-act="tMakeClass">우리반 독서 문집 만들기</button>';
    } else {
      h += '<div class="row"><select id="mk-book" style="max-width:340px">' + booksSorted.map((b) => '<option value="' + esc(b.id) + '">' + esc(b.title + ' (기록 ' + b.count + ')') + '</option>').join('') + '</select>' +
        '<label class="row" style="gap:6px;min-height:48px"><input type="checkbox" id="mk-all" style="width:22px;height:22px"> 비공개 기록도 넣기</label>' +
        '<button class="btn primary" data-act="tMakeBook"' + (booksSorted.length ? '' : ' disabled') + '>이 책 모음 만들기</button></div>';
    }
    h += '<p class="muted small">💡 책 제목은 \'제목 1\' 스타일로 들어가요. 쪽수가 있는 차례가 필요하면 구글 문서에서 [삽입 → 목차]를 누르세요. 인쇄는 학교 프린터로 양면 인쇄하면 돼요.</p></div>';
    h += '<div class="panel" id="mk-results"' + (S.makeResults.length ? '' : ' hidden') + '><h3>만든 책</h3><ul class="result-links">' + makeResultsHtml() + '</ul></div>';
    return h;
  }

  function makeResultsHtml() {
    return S.makeResults.map((r) => r.error
      ? '<li><b>' + esc(r.name) + '</b> — <span class="muted">' + esc(r.error) + '</span></li>'
      : '<li><b>' + esc(r.name) + '</b> — <a href="' + esc(r.docUrl) + '" target="_blank" rel="noopener">구글 문서</a> · <a href="' + esc(r.pdfUrl) + '" target="_blank" rel="noopener">PDF</a> <span class="muted small">(책 ' + r.books + '권, 기록 ' + r.records + '개)</span></li>').join('');
  }

  function tSettings(t) {
    const st = t.settings;
    const im = st.images || {};
    return '<div class="panel stack"><h3>학급 설정</h3>' + approvalSwitch(st.approval) +
      '<div><label class="field" for="set-class">학급 이름</label><input id="set-class" type="text" maxlength="40" value="' + esc(st.className) + '"></div>' +
      '<div><label class="field" for="set-title">책 만들기 제목</label><input id="set-title" type="text" maxlength="60" value="' + esc(st.bookTitle) + '"></div>' +
      '<div><label class="field" for="set-intro">여는 글 (선생님 한마디)</label><textarea id="set-intro" rows="5" maxlength="2000">' + esc(st.intro) + '</textarea></div>' +
      '<div class="row end"><button class="btn primary" data-act="tSaveSettings">저장</button></div>' +
      '<p class="muted small">활동 이름·안내 문구, 한 번에 고를 활동 수는 데이터 시트의 \'설정\' 탭에서 바꾸면 바로 반영돼요.</p></div>' +
      '<div class="panel"><h3>앱 이미지</h3><p class="muted small" style="margin:0">배경·로고·표지·활동 그림은 깃허브 저장소의 <b>web/images</b> 폴더에 있어요. 같은 이름의 파일로 바꿔 올리면 1~2분 뒤 반영돼요.' +
      (Object.keys(im).some((k) => im[k]) ? ' (지금은 데이터 시트 \'설정\' 탭에 적힌 이미지 주소가 먼저 쓰이고 있어요.)' : '') + '</p></div>' +
      '<div class="panel stack"><h3>선생님 비밀번호 바꾸기</h3>' +
      '<input id="pw-old" type="password" placeholder="지금 비밀번호" autocomplete="current-password">' +
      '<input id="pw-new" type="password" placeholder="새 비밀번호 (4글자 이상)" autocomplete="new-password">' +
      '<div class="row end"><button class="btn" data-act="tChangePw">비밀번호 바꾸기</button></div>' +
      '<p class="muted small">바꾸면 다른 기기에 열려 있던 선생님 방은 모두 닫혀요.</p></div>' +
      (t.kakao ? '' : '<div class="panel"><h3>책 표지 검색</h3><p class="muted small" style="margin:0">지금은 Google Books로 찾아요. 국내 어린이 책을 더 잘 찾으려면 카카오 개발자 키를 Apps Script [프로젝트 설정 → 스크립트 속성]에 <b>KAKAO_API_KEY</b>로 넣어 주세요.</p></div>');
  }

  /* ───────── 표지 찾기 창 ───────── */
  function openCoverModal(target, query) {
    S.coverTarget = target;
    S.coverResults = [];
    openModal('<h2>🖼️ 책 표지 넣기</h2><div class="row" style="flex-wrap:nowrap"><input id="cv-q" type="search" value="' + esc(query || '') + '" placeholder="책 제목으로 찾기" data-enter="coverSearch" autofocus>' +
      '<button class="btn primary" data-act="coverSearch">찾기</button></div><div id="cv-results"></div>' +
      '<div class="or-line">또는</div><div class="row" style="justify-content:center"><label class="btn file-btn">📷 표지를 사진 찍어 올리기<input type="file" accept="image/*" capture="environment" data-change="coverPhoto"></label></div>' +
      '<p class="muted small center">찾은 표지는 우리 반 안에서만 보여 줘요.</p>', 'wide');
    if (query) A.coverSearch();
  }

  async function applyCover(url, author) {
    const t = S.coverTarget;
    if (t === 'editor') {
      S.editor.cover = url;
      if (!S.editor.author && author) S.editor.author = author;
      closeModal();
      refreshBookPick();
      scheduleDraft();
      toast('표지를 골랐어요. 저장하면 책장에 들어가요.');
      return;
    }
    const book = await run('표지를 붙이는 중…', () => call('setBookCover', S.token, t, url, author || ''));
    upsert(S.books, book);
    if (S.teacher) upsert(S.teacher.books, book);
    if (S.library) S.library.forEach((g) => { if (g.book.id === book.id) g.book = book; });
    if (S.editor && S.editor.bookId === book.id) S.editor.cover = book.cover;
    closeModal();
    render({ keepScroll: true });
    toast('표지를 넣었어요.');
  }

  /* ───────── 사진 줄이기 ───────── */
  function resizeImage(file, max, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * k);
        c.height = Math.round(im.naturalHeight * k);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', quality || 0.82));
      };
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('사진을 열 수 없어요. 다른 사진을 골라 주세요.')); };
      im.src = url;
    });
  }

  /* ───────── 그림판 ───────── */
  const DP = { color: '#2b2a27', size: 6, eraser: false, history: [], drawing: false, last: null };
  const DP_COLORS = ['#2b2a27', '#d1352b', '#e8892b', '#f2c230', '#3d8b48', '#2f7bbf', '#7a4fb3', '#8b5a2b', '#f19cb0', '#ffffff'];

  function openDrawPad() {
    DP.history = [];
    DP.eraser = false;
    openModal('<div class="drawpad"><div class="dp-tools">' +
      DP_COLORS.map((c) => '<button class="dp-color' + (c === DP.color ? ' on' : '') + '" style="background:' + c + '" data-act="dpColor" data-arg="' + c + '" aria-label="색"></button>').join('') +
      '<span class="dp-sep"></span>' + [3, 6, 12, 24].map((s) => '<button class="dp-size' + (s === DP.size ? ' on' : '') + '" data-act="dpSize" data-arg="' + s + '" aria-label="굵기 ' + s + '"><i style="width:' + Math.min(s, 22) + 'px;height:' + Math.min(s, 22) + 'px"></i></button>').join('') +
      '<span class="dp-sep"></span><button class="btn small" data-act="dpEraser" id="dp-eraser">🧽 지우개</button>' +
      '<button class="btn small" data-act="dpUndo">↶ 되돌리기</button><button class="btn small" data-act="dpComic">▦ 네 칸 만화 칸</button>' +
      '<button class="btn small danger" data-act="dpClear">모두 지우기</button></div>' +
      '<div class="dp-canvas-wrap" id="dp-wrap"><canvas id="dp" width="1200" height="900"></canvas></div>' +
      '<div class="row end"><button class="btn" data-act="closeModal">그만두기</button><button class="btn primary" data-act="dpDone">다 그렸어요</button></div></div>', 'modal-full');
    const cv = document.getElementById('dp');
    const g = cv.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, cv.width, cv.height);
    fitCanvas();
    const pos = (ev) => {
      const r = cv.getBoundingClientRect();
      return { x: (ev.clientX - r.left) * cv.width / r.width, y: (ev.clientY - r.top) * cv.height / r.height };
    };
    cv.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      cv.setPointerCapture(ev.pointerId);
      DP.history.push(g.getImageData(0, 0, cv.width, cv.height));
      if (DP.history.length > 20) DP.history.shift();
      DP.drawing = true;
      DP.last = pos(ev);
      dot(g, DP.last);
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!DP.drawing) return;
      const p = pos(ev);
      g.strokeStyle = DP.eraser ? '#fff' : DP.color;
      g.lineWidth = DP.eraser ? DP.size * 3 : DP.size;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(DP.last.x, DP.last.y);
      g.lineTo(p.x, p.y);
      g.stroke();
      DP.last = p;
    });
    const end = () => { DP.drawing = false; };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
  }
  function dot(g, p) {
    g.fillStyle = DP.eraser ? '#fff' : DP.color;
    g.beginPath();
    g.arc(p.x, p.y, (DP.eraser ? DP.size * 3 : DP.size) / 2, 0, Math.PI * 2);
    g.fill();
  }
  function fitCanvas() {
    const wrap = document.getElementById('dp-wrap');
    const cv = document.getElementById('dp');
    if (!wrap || !cv) return;
    const k = Math.min(wrap.clientWidth / cv.width, wrap.clientHeight / cv.height);
    cv.style.width = Math.floor(cv.width * k) + 'px';
    cv.style.height = Math.floor(cv.height * k) + 'px';
  }
  window.addEventListener('resize', fitCanvas);

  /* ───────── 버튼 동작 ───────── */
  const A = {
    backdrop(el, ev) { if (ev.target === el && !document.getElementById('dp')) closeModal(); },
    closeModal() { closeModal(); },
    modalOk() { closeModal(true); },
    modalOkInput() { const v = document.getElementById('prompt-in').value; closeModal(v); },

    async nav(arg) {
      if (arg === 'library') {
        go('library', {});
        try { await loadLibrary(); render(); } catch (e) { /* 알림은 run에서 */ }
      } else if (arg === 'teacher') {
        go('teacher', { tab: (S.view === 'teacher' && S.params.tab) || 'overview' });
        if (!S.teacher) { try { await loadTeacher(); render(); } catch (e) { /* 알림 */ } }
      } else if (arg === 'preview') {
        go('preview');
        if (!S.library) { try { await loadLibrary(true); render({ keepScroll: true }); } catch (e) { /* 추천만 빠짐 */ } }
      } else go(arg);
    },

    /* 입장 */
    pickStudent(num) {
      const s = S.info.students.find((x) => x.num === num);
      S.pin = { num: num, name: s ? s.name : num, digits: '', msg: '' };
      openModal(pinHtml());
    },
    pinKey(k) {
      const p = S.pin;
      if (!p || p.busy) return;
      if (k === 'C') p.digits = '';
      else if (k === '←') p.digits = p.digits.slice(0, -1);
      else if (p.digits.length < 4) p.digits += k;
      p.msg = '';
      document.querySelector('.modal').innerHTML = '<button class="modal-x" data-act="closeModal" aria-label="닫기">✕</button>' + pinHtml();
      if (p.digits.length === 4) studentLogin();
    },
    teacherLoginOpen() {
      openModal('<h2>🔑 선생님 방</h2><input id="t-pw" type="password" placeholder="선생님 비밀번호" data-enter="teacherLogin" autofocus autocomplete="current-password">' +
        '<div class="row end" style="margin-top:14px"><button class="btn primary" data-act="teacherLogin">들어가기</button></div>');
    },
    async teacherLogin() {
      const pw = document.getElementById('t-pw').value;
      if (!pw) return;
      try {
        const r = await run('확인하는 중…', () => api('teacherLogin', pw));
        await afterLogin(r.token);
      } catch (e) { /* 알림 */ }
    },
    async logout() {
      if (S.token) api('logout', S.token).catch(() => {});
      saveToken('');
      Object.assign(S, { token: null, me: null, records: [], library: null, teacher: null, editor: null, makeResults: [] });
      closeModal();
      go('login');
    },

    /* 책장·책 */
    openBook(id) { go('book', { bookId: id }); },
    newRecord(bookId) { openEditor(null, bookId || ''); },
    pagePrev() { const p = document.getElementById('pages'); if (p) p.scrollBy({ left: -p.clientWidth, behavior: 'smooth' }); },
    pageNext() { const p = document.getElementById('pages'); if (p) p.scrollBy({ left: p.clientWidth, behavior: 'smooth' }); },
    editRecord(id) {
      const rec = S.records.find((r) => r.id === id) || (S.teacher && S.teacher.records.find((r) => r.id === id)) ||
        (S.library && [].concat(...S.library.map((g) => g.records)).find((r) => r.id === id));
      if (!rec) return toast('기록을 찾을 수 없어요.');
      closeModal();
      openEditor(rec);
    },
    async toggleLibrary(id) {
      const rec = S.records.find((r) => r.id === id) || (S.teacher && S.teacher.records.find((r) => r.id === id)) ||
        (S.library && [].concat(...S.library.map((g) => g.records)).find((r) => r.id === id));
      if (!rec) return;
      const inLib = rec.status === ST.PUBLIC || rec.status === ST.PENDING;
      if (inLib && !(await confirmBox(rec.status === ST.PENDING ? '선생님 확인을 기다리는 중이에요. 돌려받을까요?' : '우리반 도서관에서 돌려받을까요?', '돌려받기'))) return;
      try {
        const r = await run(inLib ? '돌려받는 중…' : '도서관으로 보내는 중…', () => call('setLibraryStatus', S.token, id, !inLib));
        afterRecordChange(r);
        toast(inLib ? '돌려받았어요. 이제 나만 볼 수 있어요.' : r.status === ST.PENDING ? '보냈어요! 선생님이 확인하면 도서관에 올라가요.' : '우리반 도서관에 올라갔어요! 🌳');
      } catch (e) { /* 알림 */ }
    },
    async deleteRecord(id) {
      if (!(await confirmBox('이 기록을 지울까요? 지우면 되살릴 수 없어요.', '지우기', true))) return;
      try {
        await run('지우는 중…', () => call('deleteRecord', S.token, id));
        S.records = S.records.filter((r) => r.id !== id);
        if (S.teacher) S.teacher.records = S.teacher.records.filter((r) => r.id !== id);
        if (S.library) S.library.forEach((g) => { g.records = g.records.filter((r) => r.id !== id); });
        if (S.library) S.library = S.library.filter((g) => g.records.length);
        closeModal();
        if (S.view === 'book' && !S.records.some((r) => r.bookId === S.params.bookId)) go('shelf');
        else render({ keepScroll: true });
        toast('지웠어요.');
      } catch (e) { /* 알림 */ }
    },
    coverForBook(id) { openCoverModal(id, bookOf(id).title); },

    /* 기록 쓰기 */
    editorBack() {
      const r = S.editor.returnTo;
      go(r.view === 'editor' ? 'shelf' : r.view, r.params);
    },
    toggleFinished() {
      S.editor.finished = !S.editor.finished;
      render({ keepScroll: true });
      scheduleDraft();
    },
    toggleAct(n) {
      const e = S.editor;
      n = +n;
      const max = S.settings.maxActs || 2;
      const i = e.acts.indexOf(n);
      if (i >= 0) e.acts.splice(i, 1);
      else if (e.acts.length >= max) { toast(max + '개까지 고를 수 있어요'); return; }
      else e.acts.push(n);
      render({ keepScroll: true });
      scheduleDraft();
    },
    setRating(n) { S.editor.rating = +n; render({ keepScroll: true }); scheduleDraft(); },
    pickBook(id) {
      const b = bookOf(id);
      Object.assign(S.editor, { title: b.title, bookId: b.id, author: b.author || '', cover: b.cover || '' });
      S.suggestHidden = true;
      document.getElementById('ed-title').value = b.title;
      renderSuggest();
      refreshBookPick();
      scheduleDraft();
    },
    coverForEditor() {
      if (!S.editor.title.trim()) { toast('책 제목을 먼저 적어 주세요.'); return; }
      if (S.editor.bookId && !canChangeCover(bookOf(S.editor.bookId))) { toast('이 책 표지는 이미 정해져 있어요.'); return; }
      openCoverModal(S.editor.bookId && bookOf(S.editor.bookId).cover ? S.editor.bookId : 'editor', S.editor.title);
    },
    async coverSearch() {
      const q = document.getElementById('cv-q').value.trim();
      if (!q) return;
      const box = document.getElementById('cv-results');
      box.innerHTML = '<div class="center" style="padding:20px"><div class="spinner"></div>찾는 중…</div>';
      try {
        S.coverResults = await call('searchCovers', S.token, q);
        box.innerHTML = S.coverResults.length
          ? '<div class="cover-results">' + S.coverResults.map((r, i) => '<button data-act="coverPick" data-arg="' + i + '"><img src="' + esc(r.thumbnail) + '" alt="" referrerpolicy="no-referrer"><span class="t">' + esc(r.title) + '</span><span class="muted">' + esc(r.authors) + '</span></button>').join('') + '</div>'
          : '<p class="muted center">찾지 못했어요. 표지를 사진으로 찍어 올려 보세요.</p>';
      } catch (e) {
        box.innerHTML = '<p class="muted center">' + esc(e.message) + '</p>';
      }
    },
    coverPick(i) { const r = S.coverResults[+i]; if (r) applyCover(r.thumbnail, r.authors).catch(() => {}); },
    openDrawPad() { openDrawPad(); },
    removeDrawing() { S.editor.drawingUrl = ''; render({ keepScroll: true }); scheduleDraft(); },
    dpColor(c) { DP.color = c; DP.eraser = false; document.querySelectorAll('.dp-color').forEach((b) => b.classList.toggle('on', b.dataset.arg === c)); document.getElementById('dp-eraser').classList.remove('primary'); },
    dpSize(s) { DP.size = +s; document.querySelectorAll('.dp-size').forEach((b) => b.classList.toggle('on', b.dataset.arg === s)); },
    dpEraser() { DP.eraser = !DP.eraser; document.getElementById('dp-eraser').classList.toggle('primary', DP.eraser); },
    dpUndo() { const cv = document.getElementById('dp'); const h = DP.history.pop(); if (h) cv.getContext('2d').putImageData(h, 0, 0); },
    dpClear() {
      const cv = document.getElementById('dp'); const g = cv.getContext('2d');
      DP.history.push(g.getImageData(0, 0, cv.width, cv.height));
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    },
    dpComic() {
      const cv = document.getElementById('dp'); const g = cv.getContext('2d');
      DP.history.push(g.getImageData(0, 0, cv.width, cv.height));
      g.strokeStyle = '#2b2a27'; g.lineWidth = 5;
      const m = 24; const w = (cv.width - m * 3) / 2; const h = (cv.height - m * 3) / 2;
      [[m, m], [m * 2 + w, m], [m, m * 2 + h], [m * 2 + w, m * 2 + h]].forEach((p, i) => {
        g.strokeRect(p[0], p[1], w, h);
        g.fillStyle = '#2b2a27'; g.font = 'bold 30px sans-serif'; g.fillText(String(i + 1), p[0] + 12, p[1] + 38);
      });
    },
    async dpDone() {
      const cv = document.getElementById('dp');
      const data = cv.toDataURL('image/jpeg', 0.85);
      try {
        const url = await run('그림을 붙이는 중…', () => call('uploadImage', S.token, data, 'drawing'));
        S.editor.drawingUrl = url;
        closeModal();
        render({ keepScroll: true });
        scheduleDraft();
      } catch (e) { /* 알림 */ }
    },
    async saveRecord() { await saveEditor(false); },
    async saveAndSend() { await saveEditor(true); },

    /* 도서관 */
    libSort(s) { go('library', { sort: s }, { keepScroll: true }); },
    async libReload() { try { await loadLibrary(); render({ keepScroll: true }); } catch (e) { /* 알림 */ } },
    openLibBook(id) { go('libbook', { bookId: id }); },

    /* 선생님 방 */
    tTab(tab) { go('teacher', { tab: tab }); },
    async tReload() { try { await loadTeacher(); render({ keepScroll: true }); } catch (e) { /* 알림 */ } },
    tStudentRecords(num) { go('teacher', { tab: 'records', student: num }); },
    async tResetPw(num) {
      const s = S.teacher.students.find((x) => x.num === num);
      const pw = await promptBox(s.name + ' 학생의 새 비밀번호', { type: 'text', inputmode: 'numeric', max: 4, placeholder: '숫자 4자리', help: '학생에게 새 비밀번호를 알려 주세요.' });
      if (pw === null) return;
      if (!/^\d{4}$/.test(pw.trim())) { toast('숫자 4자리로 적어 주세요.'); return; }
      try { await run('바꾸는 중…', () => call('resetPassword', S.token, num, pw.trim())); toast(s.name + ' 학생 비밀번호를 바꿨어요.'); } catch (e) { /* 알림 */ }
    },
    async tToggleApproval() {
      try {
        S.settings = S.teacher.settings = await run('바꾸는 중…', () => call('updateSettings', S.token, { approval: !S.teacher.settings.approval }));
        render({ keepScroll: true });
        toast('도서관 승인 사용: ' + (S.settings.approval ? '켜짐' : '꺼짐'));
      } catch (e) { /* 알림 */ }
    },
    async tApprove(id) {
      try { const r = await run('승인하는 중…', () => call('reviewRecord', S.token, id, true, '')); afterRecordChange(r); toast('승인했어요. 도서관에 공개됐어요.'); } catch (e) { /* 알림 */ }
    },
    async tReject(id) {
      const memo = await promptBox('돌려보내며 남길 메모', { multiline: true, max: 300, placeholder: '예) 줄거리를 조금 더 자세히 써 볼까요?', ok: '돌려보내기' });
      if (memo === null) return;
      try { const r = await run('돌려보내는 중…', () => call('reviewRecord', S.token, id, false, memo)); afterRecordChange(r); toast('돌려보냈어요.'); } catch (e) { /* 알림 */ }
    },
    tViewRecord(id) {
      const r = S.teacher.records.find((x) => x.id === id);
      if (!r) return;
      openModal('<h2>' + esc(r.studentName) + ' · ' + esc(bookOf(r.bookId).title) + '</h2>' + recordPage(r, { teacher: true }) +
        (r.status === ST.RETURNED && r.memo ? '<p class="rec-status returned">메모: ' + esc(r.memo) + '</p>' : ''), 'wide');
    },
    tFilter(el) { const p = Object.assign({}, S.params); p[el.dataset.field] = el.value; go('teacher', p, { keepScroll: true }); },
    async tEditBook(id) {
      const b = bookOf(id);
      openModal('<h2>책 정보 고치기</h2><div class="stack"><div><label class="field" for="bk-title">제목</label><input id="bk-title" type="text" maxlength="120" value="' + esc(b.title) + '"></div>' +
        '<div><label class="field" for="bk-author">지은이</label><input id="bk-author" type="text" maxlength="100" value="' + esc(b.author || '') + '"></div>' +
        '<div><label class="field" for="bk-cover">표지 주소</label><input id="bk-cover" type="text" value="' + esc(b.cover || '') + '" placeholder="https://…"></div></div>' +
        '<div class="row end" style="margin-top:14px"><button class="btn" data-act="closeModal">그만두기</button><button class="btn primary" data-act="tSaveBook" data-arg="' + esc(id) + '">저장</button></div>');
    },
    async tSaveBook(id) {
      const f = { title: document.getElementById('bk-title').value, author: document.getElementById('bk-author').value, cover: document.getElementById('bk-cover').value };
      try {
        const b = await run('저장하는 중…', () => call('updateBook', S.token, id, f));
        upsert(S.books, b); upsert(S.teacher.books, b);
        closeModal(); render({ keepScroll: true }); toast('책 정보를 고쳤어요.');
      } catch (e) { /* 알림 */ }
    },
    tMergeBook(id) {
      const b = bookOf(id);
      const others = S.teacher.books.filter((x) => x.id !== id).sort((x, y) => x.title.localeCompare(y.title, 'ko'));
      openModal('<h2>책 합치기</h2><p>「' + esc(b.title) + '」의 기록 ' + (b.count || 0) + '개를 아래 책으로 옮기고, 이 책은 지워요.</p>' +
        '<select id="merge-to">' + others.map((x) => '<option value="' + esc(x.id) + '"' + (norm(x.title).indexOf(norm(b.title).slice(0, 2)) >= 0 ? ' selected' : '') + '>' + esc(x.title) + ' (기록 ' + x.count + ')</option>').join('') + '</select>' +
        '<div class="row end" style="margin-top:14px"><button class="btn" data-act="closeModal">그만두기</button><button class="btn primary" data-act="tDoMerge" data-arg="' + esc(id) + '">합치기</button></div>');
    },
    async tDoMerge(id) {
      const to = document.getElementById('merge-to').value;
      try {
        const r = await run('합치는 중…', () => call('mergeBooks', S.token, id, to));
        closeModal();
        S.books = S.books.filter((b) => b.id !== id);
        S.records.forEach((x) => { if (x.bookId === id) x.bookId = to; });
        await loadTeacher(true);
        render({ keepScroll: true });
        toast('기록 ' + r.moved + '개를 「' + r.book.title + '」로 합쳤어요.');
      } catch (e) { /* 알림 */ }
    },
    async tDeleteBook(id) {
      if (!(await confirmBox('기록이 없는 이 책을 지울까요?', '지우기', true))) return;
      try {
        await run('지우는 중…', () => call('deleteBook', S.token, id));
        S.books = S.books.filter((b) => b.id !== id);
        S.teacher.books = S.teacher.books.filter((b) => b.id !== id);
        render({ keepScroll: true });
      } catch (e) { /* 알림 */ }
    },
    tMakeType(t) { S.makeType = t; render({ keepScroll: true }); },
    async tMakeOne() { const n = document.getElementById('mk-student').value; await makeBooks([['student', n, {}, nameOfStudent(n)]]); },
    async tMakeAll() {
      const list = S.teacher.students.filter((s) => s.count);
      if (!(await confirmBox(list.length + '명의 책을 차례로 만들까요? 한 명에 몇 초씩 걸려요.', '만들기'))) return;
      await makeBooks(list.map((s) => ['student', s.num, {}, s.name]));
    },
    async tMakeClass() { await makeBooks([['class', '', {}, '우리반 독서 문집']]); },
    async tMakeBook() {
      const id = document.getElementById('mk-book').value;
      await makeBooks([['book', id, { includeAll: document.getElementById('mk-all').checked }, bookOf(id).title]]);
    },
    async tSaveSettings() {
      const patch = { className: document.getElementById('set-class').value, bookTitle: document.getElementById('set-title').value, intro: document.getElementById('set-intro').value };
      try {
        S.settings = S.teacher.settings = await run('저장하는 중…', () => call('updateSettings', S.token, patch));
        render({ keepScroll: true }); toast('저장했어요.');
      } catch (e) { /* 알림 */ }
    },
    async tChangePw() {
      const o = document.getElementById('pw-old').value; const n = document.getElementById('pw-new').value;
      try {
        const r = await run('바꾸는 중…', () => call('changeTeacherPassword', S.token, o, n));
        S.token = r.token; saveToken(r.token);
        render({ keepScroll: true }); toast('선생님 비밀번호를 바꿨어요.');
      } catch (e) { /* 알림 */ }
    },
  };

  /* 입력 칸 동작 */
  const INPUT = {
    edTitle(el) {
      const e = S.editor;
      e.title = el.value;
      if (e.bookId && norm(bookOf(e.bookId).title) !== norm(e.title)) { e.bookId = ''; e.cover = ''; e.author = ''; }
      S.suggestHidden = false;
      renderSuggest();
      refreshBookPick();
      scheduleDraft();
    },
    edField(el) { S.editor[el.dataset.field] = el.value; scheduleDraft(); },
    edContent(el) { S.editor.contents[el.dataset.num] = el.value; autosize(el); scheduleDraft(); },
  };
  const CHANGE = {
    tFilter: A.tFilter,
    async coverPhoto(el) {
      const f = el.files && el.files[0];
      if (!f) return;
      try {
        const url = await run('표지 사진을 올리는 중…', async () => call('uploadImage', S.token, await resizeImage(f, 700, 0.85), 'cover'));
        await applyCover(url, '');
      } catch (e) { /* 알림 */ }
    },
    async drawingPhoto(el) {
      const f = el.files && el.files[0];
      if (!f) return;
      try {
        const url = await run('그림 사진을 올리는 중…', async () => call('uploadImage', S.token, await resizeImage(f, 1400, 0.82), 'drawing'));
        S.editor.drawingUrl = url;
        render({ keepScroll: true });
        scheduleDraft();
      } catch (e) { /* 알림 */ }
    },
  };

  /* ───────── 흐름 ───────── */
  async function studentLogin() {
    const p = S.pin;
    p.busy = true;
    try {
      const r = await api('studentLogin', p.num, p.digits);
      await afterLogin(r.token);
    } catch (e) {
      p.busy = false;
      p.digits = '';
      p.msg = e.message;
      const m = document.querySelector('.modal');
      if (m) {
        m.innerHTML = '<button class="modal-x" data-act="closeModal" aria-label="닫기">✕</button>' + pinHtml();
        const d = document.getElementById('pin-dots');
        d.classList.add('shake');
      }
    }
  }

  async function afterLogin(token) {
    const data = await run('책장을 여는 중…', () => call('getBootstrap', token));
    S.token = token;
    saveToken(token);
    applyBootstrap(data);
    closeModal();
    if (isTeacher()) {
      go('teacher', { tab: 'overview' });
      try { await loadTeacher(); render(); } catch (e) { /* 알림 */ }
    } else go('shelf');
  }

  function applyBootstrap(d) {
    S.me = d.me; S.settings = d.settings; S.activities = d.activities; S.books = d.books; S.records = d.records;
    S.library = null; S.teacher = null;
  }

  function afterRecordChange(r) {
    if (r.studentNum === S.me.num) upsert(S.records, r);
    if (S.teacher) {
      const old = S.teacher.records.find((x) => x.id === r.id);
      upsert(S.teacher.records, Object.assign({}, r, { studentName: old ? old.studentName : r.studentName }));
    }
    if (S.library) {
      S.library.forEach((g) => { g.records = g.records.filter((x) => x.id !== r.id || r.status === ST.PUBLIC); });
      S.library = S.library.filter((g) => g.records.length);
    }
    closeModal();
    render({ keepScroll: true });
  }

  async function saveEditor(send) {
    const e = S.editor;
    if (!e.title.trim()) { toast('책 제목을 적어 주세요.'); document.getElementById('ed-title').focus(); return; }
    if (!e.acts.length) { toast('오늘 할 활동을 하나 이상 골라 주세요.'); return; }
    if (e.acts.indexOf(ACT_RECOMMEND) >= 0 && !e.rating) { toast('별점을 골라 주세요.'); return; }
    const empty = e.acts.filter((n) => !(e.contents[n] || '').trim() && !(n === ACT_DRAWING && e.drawingUrl));
    if (empty.length && !(await confirmBox('아직 비어 있는 칸이 있어요. 그래도 저장할까요?', '저장하기'))) return;
    const input = {
      id: e.id, title: e.title.trim(), bookId: e.bookId, author: e.author, cover: e.cover, part: e.part, finished: e.finished,
      activities: e.acts, contents: e.contents, rating: e.rating, drawingUrl: e.drawingUrl, sendToLibrary: !!send,
    };
    let res;
    try { res = await run(send ? '저장하고 보내는 중…' : '저장하는 중…', () => call('saveRecord', S.token, input)); } catch (err) { return; }
    clearTimeout(draftTimer);
    LS.del(draftKey(e));
    upsert(S.books, res.book);
    const editingOther = e.ownerNum !== S.me.num;
    stamp();
    if (editingOther) {
      if (S.teacher) {
        upsert(S.teacher.records, Object.assign({}, res.record, { studentName: e.ownerName }));
        upsert(S.teacher.books, res.book);
      }
      S.library = null;
      toast('고쳤어요.');
      const r = e.returnTo;
      S.editor = null;
      setTimeout(() => go(r.view === 'libbook' ? 'library' : r.view, r.params), 700);
      if (r.view === 'libbook') loadLibrary(true).then(() => S.view === 'library' && render()).catch(() => {});
      return;
    }
    upsert(S.records, res.record);
    S.library = null;
    const st = res.record.status;
    toast(send ? (st === ST.PENDING ? '저장했어요! 선생님이 확인하면 도서관에 올라가요.' : '저장하고 우리반 도서관에 올렸어요! 🌳')
      : (st === ST.PENDING && e.status === ST.PUBLIC ? '저장했어요. 선생님이 다시 확인한 뒤 공개돼요.' : '저장했어요!'));
    S.editor = null;
    setTimeout(() => go('book', { bookId: res.record.bookId }), 700);
  }

  async function makeBooks(jobs) {
    const box = () => document.getElementById('mk-results');
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      try {
        const r = await run('책을 엮는 중… (' + (i + 1) + '/' + jobs.length + ') ' + j[3], () => call('makeBook', S.token, j[0], j[1], Object.assign({}, j[2], {
          images: { logoDoc: absUrl(img('logoDoc')), bookBg: absUrl(img('bookBg')) },
        })));
        S.makeResults.unshift(r);
      } catch (e) {
        if (e.silent) return;
        S.makeResults.unshift({ name: j[3], error: e.message });
      }
      const b = box();
      if (b) { b.hidden = false; b.querySelector('ul').innerHTML = makeResultsHtml(); }
    }
    toast('책 만들기를 마쳤어요. 아래 링크에서 확인하세요.');
  }
  function nameOfStudent(n) { const s = S.teacher.students.find((x) => x.num === n); return s ? s.name : n; }

  /* ───────── 화면 목록 ───────── */
  const VIEWS = {
    login: viewLogin, shelf: viewShelf, book: viewBook, editor: viewEditor,
    library: viewLibrary, libbook: viewLibBook, preview: viewPreview, teacher: viewTeacher,
    error: () => '<div class="boot"><div style="font-size:3rem">🍂</div><p style="max-width:480px">' + esc(S.params.message) + '</p><button class="btn" onclick="location.reload()">다시 열기</button></div>',
  };
  const MOUNT = {
    editor() {
      document.querySelectorAll('textarea.lined').forEach(autosize);
    },
    book() {
      const p = document.getElementById('pages');
      const now = document.getElementById('pg-now');
      if (!p || !now) return;
      p.addEventListener('scroll', () => { now.textContent = String(Math.round(p.scrollLeft / p.clientWidth) + 1); }, { passive: true });
    },
  };

  /* ───────── 이벤트 연결 ───────── */
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const fn = A[el.dataset.act];
    if (!fn) return;
    if (el.tagName === 'A') return;
    if (el.dataset.act !== 'backdrop') ev.preventDefault();
    else if (ev.target !== el) return;
    Promise.resolve(fn(el.dataset.arg !== undefined ? el.dataset.arg : el, el.dataset.arg !== undefined ? el : ev)).catch(() => {});
  });
  document.addEventListener('input', (ev) => {
    const el = ev.target.closest('[data-input]');
    if (el && INPUT[el.dataset.input]) INPUT[el.dataset.input](el, ev);
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target.closest('[data-change]');
    if (el && CHANGE[el.dataset.change]) CHANGE[el.dataset.change](el, ev);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && document.getElementById('modal-root').innerHTML) { closeModal(); return; }
    if (ev.key !== 'Enter' || ev.isComposing) return;
    const el = ev.target.closest('[data-enter]');
    if (el && A[el.dataset.enter]) { ev.preventDefault(); A[el.dataset.enter](el); }
  });
  document.addEventListener('focusout', (ev) => {
    const el = ev.target.closest('[data-blur]');
    if (el && el.dataset.blur === 'hideSuggest') setTimeout(() => { S.suggestHidden = true; renderSuggest(); }, 250);
  });
  // 비밀번호 패드는 키보드 숫자로도
  document.addEventListener('keydown', (ev) => {
    if (!S.pin || !document.getElementById('pin-dots')) return;
    if (/^\d$/.test(ev.key)) A.pinKey(ev.key);
    else if (ev.key === 'Backspace') A.pinKey('←');
  });

  window.App = {
    coverError(imgEl) {
      const wrap = imgEl.parentNode;
      if (wrap) wrap.outerHTML = defaultCover(imgEl.dataset.title, imgEl.dataset.id);
    },
  };

  /* ───────── 시작 ───────── */
  async function boot() {
    try {
      S.info = await api('getPublicInfo');
    } catch (e) {
      go('error', { message: e.message === 'NOT_CONFIGURED'
        ? '아직 서버와 연결되지 않았어요. 선생님: 깃허브 저장소의 web/config.js에 Apps Script 웹 앱 주소를 넣어 주세요.'
        : e.message });
      return;
    }
    const tok = loadToken();
    if (tok) {
      try {
        const data = await api('getBootstrap', tok);
        S.token = tok;
        applyBootstrap(data);
        if (isTeacher()) { go('teacher', { tab: 'overview' }); await loadTeacher(true); render(); }
        else go('shelf');
        return;
      } catch (e) { saveToken(''); }
    }
    go('login');
  }
  boot();
})();
