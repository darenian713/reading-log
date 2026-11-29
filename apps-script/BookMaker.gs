/**
 * 4단계: 독서 기록을 책으로 엮기 (구글 문서 → PDF)
 *
 * makeBook(token, type, target, opts)
 *   type 'student' : 한 학생의 1년 기록        (target = 학생 번호)
 *   type 'class'   : 우리반 독서 문집(공개 기록) (target 없음)
 *   type 'book'    : 한 권의 책, 우리반의 생각  (target = 책ID, opts.includeAll=true면 비공개 기록도)
 *
 * 만든 문서와 PDF는 드라이브 '나의 독서기록장/책 만들기' 폴더에 저장됩니다.
 * 책 제목은 '제목 1' 스타일이라, 구글 문서에서 [삽입 → 목차]를 누르면 쪽수가 있는 차례도 만들 수 있어요.
 */

const BOOK_FONT = { TITLE: 'Nanum Myeongjo', HEAD: 'Gowun Batang', BODY: 'Gowun Dodum', PEN: 'Nanum Pen Script' };
const BOOK_COLOR = { FOREST: '#2f5d3a', WOOD: '#8b5a2b', LAMP: '#d9771f', INK: '#2b2b2b', MUTED: '#7a7264', PAPER: '#fbf6e9' };

function makeBook(token, type, target, opts) {
  teacher_(token);
  opts = opts || {};
  const ctx = bookContext_();
  // 시트에 이미지 주소가 없으면 화면(깃허브 페이지)이 알려 준 그림 주소를 씀
  const fromSite = opts.images || {};
  ['logoDoc', 'bookBg'].forEach(function (k) {
    if (!ctx.st.images[k] && safeUrl_(fromSite[k])) ctx.st.images[k] = safeUrl_(fromSite[k]);
  });
  const spec = bookSpec_(ctx, type, target, opts);
  if (!spec.records.length) throw new Error(spec.emptyMessage);

  const doc = DocumentApp.create(spec.fileName);
  const body = doc.getBody();
  body.setMarginTop(56).setMarginBottom(56).setMarginLeft(64).setMarginRight(64);

  writeCoverPage_(body, ctx, spec);
  body.appendPageBreak();
  writeIntro_(body, ctx, spec);
  writeStats_(body, ctx, spec);
  body.appendPageBreak();
  const tocAt = writeTocHeading_(body);
  const entries = writeContent_(doc, body, ctx, spec);
  writeToc_(body, tocAt, entries);
  body.appendPageBreak();
  writeBackCover_(body, ctx, spec);

  // 새 문서 맨 위에 처음부터 있던 빈 문단 지우기
  try {
    const first = body.getChild(0);
    if (first.getType() === DocumentApp.ElementType.PARAGRAPH && !first.asParagraph().getText()) first.removeFromParent();
  } catch (e) { /* 그대로 두어도 괜찮음 */ }

  const docUrl = doc.getUrl();
  const docId = doc.getId();
  doc.saveAndClose();

  const folder = folder_('FOLDER_BOOKS');
  const file = DriveApp.getFileById(docId);
  try { file.moveTo(folder); } catch (e) { /* 내 드라이브에 남음 */ }
  const pdf = folder.createFile(file.getAs('application/pdf')).setName(spec.fileName + '.pdf');
  return { name: spec.fileName, docUrl: docUrl, pdfUrl: pdf.getUrl(), records: spec.records.length, books: entries.length };
}

/* ───────── 데이터 준비 ───────── */

function bookContext_() {
  const cfg = loadSettings_();
  const students = loadStudents_();
  const books = {};
  loadBooks_().books.forEach(function (b) { books[b.id] = b; });
  const acts = {};
  cfg.activities.forEach(function (a) { acts[a.num] = a; });
  return {
    st: clientSettings_(cfg.settings),
    acts: acts,
    names: nameMap_(students),
    students: students,
    books: books,
    records: loadRecords_().records.filter(function (r) { return books[r.bookId]; }),
  };
}

function bookSpec_(ctx, type, target, opts) {
  const st = ctx.st;
  const year = st.year ? st.year + ' ' : '';
  const isPublic = function (r) { return r.status === STATUS.PUBLIC; };
  if (type === 'student') {
    const num = String(target || '');
    const name = ctx.names[num];
    if (!name) throw new Error('학생을 찾을 수 없어요.');
    return {
      type: type, studentNum: num, studentName: name, showNames: false,
      title: st.bookTitle || APP_TITLE,
      subtitle: (st.className ? st.className + ' ' : '') + name,
      fileName: year + name + ' - ' + (st.bookTitle || APP_TITLE),
      records: ctx.records.filter(function (r) { return r.studentNum === num; }),
      emptyMessage: name + ' 학생의 기록이 아직 없어요.',
    };
  }
  if (type === 'class') {
    return {
      type: type, showNames: true,
      title: (st.className || '우리 반') + ' 독서 문집',
      subtitle: '우리반 도서관에 모인 생각들',
      fileName: year + (st.className || '우리 반') + ' 독서 문집',
      records: ctx.records.filter(isPublic),
      emptyMessage: '우리반 도서관에 공개된 기록이 아직 없어요.',
    };
  }
  if (type === 'book') {
    const book = ctx.books[target];
    if (!book) throw new Error('책을 찾을 수 없어요.');
    return {
      type: type, bookId: book.id, showNames: true,
      title: '한 권의 책, 우리반의 생각',
      subtitle: '「' + book.title + '」',
      fileName: year + (st.className ? st.className + ' ' : '') + '「' + book.title + '」 생각 모음',
      records: ctx.records.filter(function (r) { return r.bookId === book.id && (opts.includeAll || isPublic(r)); }),
      emptyMessage: opts.includeAll ? '이 책의 기록이 아직 없어요.' : '이 책에 공개된 기록이 아직 없어요. (비공개 기록도 넣으려면 체크해 주세요)',
    };
  }
  throw new Error('어떤 책을 만들지 골라 주세요.');
}

function groupByBook_(ctx, spec) {
  const groups = {};
  spec.records.forEach(function (r) { (groups[r.bookId] = groups[r.bookId] || []).push(r); });
  const list = Object.keys(groups).map(function (bid) {
    const recs = groups[bid].sort(function (a, b) {
      return a.date === b.date ? (a.studentNum < b.studentNum ? -1 : 1) : (a.date < b.date ? -1 : 1);
    });
    return { book: ctx.books[bid], records: recs, first: recs[0].date };
  });
  if (spec.type === 'student') list.sort(function (a, b) { return a.first < b.first ? -1 : 1; });
  else list.sort(function (a, b) { return a.book.title.localeCompare(b.book.title, 'ko'); });
  return list;
}

function period_(records) {
  const dates = records.map(function (r) { return r.date; }).filter(String).sort();
  if (!dates.length) return '';
  const f = function (d) { return d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1. $2. $3.'); };
  return dates[0] === dates[dates.length - 1] ? f(dates[0]) : f(dates[0]) + ' ~ ' + f(dates[dates.length - 1]);
}

/* ───────── 문단 도우미 ───────── */

function para_(body, text, o) {
  o = o || {};
  const p = body.appendParagraph(text || '');
  styleParagraph_(p, text, o);
  return p;
}

function styleParagraph_(p, text, o) {
  p.setHeading(o.heading || DocumentApp.ParagraphHeading.NORMAL);
  p.setAlignment(o.align || DocumentApp.HorizontalAlignment.LEFT);
  p.setSpacingBefore(o.before === undefined ? 0 : o.before);
  p.setSpacingAfter(o.after === undefined ? 6 : o.after);
  p.setLineSpacing(o.line || 1.4);
  if (text) {
    const t = p.editAsText();
    t.setFontFamily(o.font || BOOK_FONT.BODY);
    t.setFontSize(o.size || 11);
    t.setBold(!!o.bold);
    t.setItalic(!!o.italic);
    t.setForegroundColor(o.color || BOOK_COLOR.INK);
  }
  return p;
}

function center_() { return DocumentApp.HorizontalAlignment.CENTER; }

function imageBlob_(url) {
  if (!url) return null;
  try {
    const m = /googleusercontent\.com\/d\/([\w-]{20,})/.exec(url) || /drive\.google\.com\/.*(?:\/d\/|[?&]id=)([\w-]{20,})/.exec(url);
    if (m) return DriveApp.getFileById(m[1]).getBlob();
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
    if (res.getResponseCode() === 200) return res.getBlob();
  } catch (e) { /* 이미지 없이 계속 */ }
  return null;
}

function appendImage_(body, url, maxW, maxH) {
  const blob = imageBlob_(url);
  if (!blob) return null;
  try {
    const img = body.appendImage(blob);
    const w = img.getWidth();
    const h = img.getHeight();
    const k = Math.min(1, maxW / w, maxH / h);
    img.setWidth(Math.round(w * k)).setHeight(Math.round(h * k));
    const p = img.getParent().asParagraph();
    p.setAlignment(center_()).setSpacingAfter(8);
    return img;
  } catch (e) {
    return null;
  }
}

/* ───────── 책의 각 부분 ───────── */

function writeCoverPage_(body, ctx, spec) {
  if (!(ctx.st.images.logoDoc && appendImage_(body, ctx.st.images.logoDoc, 240, 70))) para_(body, ' ', { after: 30 });
  para_(body, ' ', { after: 30 });
  para_(body, (ctx.st.year ? ctx.st.year + ' ' : '') + (ctx.st.className || ''), { font: BOOK_FONT.PEN, size: 20, color: BOOK_COLOR.LAMP, align: center_(), after: 10 });
  para_(body, spec.title, { font: BOOK_FONT.TITLE, size: 32, bold: true, color: BOOK_COLOR.FOREST, align: center_(), after: 14, line: 1.2 });
  para_(body, spec.subtitle, { font: BOOK_FONT.HEAD, size: 18, color: BOOK_COLOR.WOOD, align: center_(), after: 6 });
  para_(body, period_(spec.records), { font: BOOK_FONT.BODY, size: 11, color: BOOK_COLOR.MUTED, align: center_(), after: 28 });

  let img = ctx.st.images.bookBg ? appendImage_(body, ctx.st.images.bookBg, 400, 440) : null;
  if (!img && spec.type === 'book') img = appendImage_(body, ctx.books[spec.bookId].cover, 200, 300);
  if (!img) para_(body, '🍃 📖 🍃', { size: 40, align: center_(), before: 40 });
}

function writeIntro_(body, ctx, spec) {
  para_(body, '여는 글', { heading: DocumentApp.ParagraphHeading.HEADING2, font: BOOK_FONT.HEAD, size: 18, bold: true, color: BOOK_COLOR.FOREST, after: 12 });
  String(ctx.st.intro || '').split(/\n+/).forEach(function (line) {
    if (line.trim()) para_(body, line.trim(), { size: 12, line: 1.8, after: 6 });
  });
  para_(body, '— 선생님이', { font: BOOK_FONT.PEN, size: 18, color: BOOK_COLOR.WOOD, align: DocumentApp.HorizontalAlignment.RIGHT, before: 6, after: 30 });
}

function writeStats_(body, ctx, spec) {
  const recs = spec.records;
  const books = {};
  const finished = {};
  const people = {};
  const actCount = {};
  recs.forEach(function (r) {
    books[r.bookId] = true;
    if (r.finished) finished[r.bookId] = true;
    people[r.studentNum] = true;
    r.activities.forEach(function (n) { actCount[n] = (actCount[n] || 0) + 1; });
  });
  const top = Object.keys(actCount).sort(function (a, b) { return actCount[b] - actCount[a]; }).slice(0, 3)
    .map(function (n) { return (ctx.acts[n] ? ctx.acts[n].name : n + '번 활동') + ' ' + actCount[n] + '번'; });

  para_(body, spec.type === 'student' ? '나의 독서 통계' : '우리의 독서 통계', { heading: DocumentApp.ParagraphHeading.HEADING2, font: BOOK_FONT.HEAD, size: 18, bold: true, color: BOOK_COLOR.FOREST, after: 12 });
  const rows = [
    ['읽은 책', Object.keys(books).length + '권 (끝까지 읽은 책 ' + Object.keys(finished).length + '권)'],
    ['남긴 기록', recs.length + '개'],
    ['기록한 기간', period_(recs)],
    ['많이 한 활동', top.join(' · ') || '-'],
  ];
  if (spec.type !== 'student') rows.splice(2, 0, ['함께한 친구', Object.keys(people).length + '명']);
  const table = body.appendTable(rows);
  table.setBorderColor('#d8cdb5');
  for (let i = 0; i < table.getNumRows(); i++) {
    const row = table.getRow(i);
    const k = row.getCell(0);
    k.setBackgroundColor('#eef3ea').setWidth(120);
    k.editAsText().setFontFamily(BOOK_FONT.HEAD).setBold(true).setFontSize(11).setForegroundColor(BOOK_COLOR.FOREST);
    row.getCell(1).editAsText().setFontFamily(BOOK_FONT.BODY).setFontSize(11);
  }
}

function writeTocHeading_(body) {
  const p = para_(body, '차례', { heading: DocumentApp.ParagraphHeading.HEADING2, font: BOOK_FONT.HEAD, size: 18, bold: true, color: BOOK_COLOR.FOREST, after: 14 });
  return body.getChildIndex(p) + 1;
}

function writeToc_(body, at, entries) {
  entries.forEach(function (e, i) {
    const text = (i + 1) + '.  ' + e.title + '   (기록 ' + e.count + '개)';
    const p = body.insertParagraph(at + i, text);
    styleParagraph_(p, text, { font: BOOK_FONT.HEAD, size: 13, after: 8, color: BOOK_COLOR.INK });
    if (e.bookmarkId) p.setLinkUrl('#bookmark=' + e.bookmarkId);
  });
}

function writeContent_(doc, body, ctx, spec) {
  const groups = groupByBook_(ctx, spec);
  const entries = [];
  groups.forEach(function (g, gi) {
    const head = para_(body, g.book.title, { heading: DocumentApp.ParagraphHeading.HEADING1, font: BOOK_FONT.HEAD, size: 22, bold: true, color: BOOK_COLOR.FOREST, align: center_(), after: 4 });
    let bookmarkId = '';
    try { bookmarkId = doc.addBookmark(doc.newPosition(head, 0)).getId(); } catch (e) { /* 링크 없이 */ }
    entries.push({ title: g.book.title, count: g.records.length, bookmarkId: bookmarkId });
    if (g.book.author) para_(body, g.book.author, { size: 11, color: BOOK_COLOR.MUTED, align: center_(), after: 8 });
    appendImage_(body, g.book.cover, 100, 150);
    para_(body, '', { after: 6 });

    g.records.forEach(function (r, ri) { writeRecord_(body, ctx, spec, r, ri === g.records.length - 1); });
    if (gi < groups.length - 1) body.appendPageBreak();
  });
  return entries;
}

function writeRecord_(body, ctx, spec, r, isLast) {
  let meta = r.date.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1년 $2월 $3일');
  if (spec.showNames) meta += '  ·  ' + (ctx.names[r.studentNum] || r.studentNum);
  para_(body, meta, { font: BOOK_FONT.PEN, size: 17, color: BOOK_COLOR.LAMP, before: 10, after: 2 });
  if (r.part || r.finished) {
    para_(body, '읽은 부분: ' + (r.part || '') + (r.finished ? '  ✔ 다 읽음' : ''), { size: 10, color: BOOK_COLOR.MUTED, after: 6 });
  }
  r.activities.forEach(function (n) {
    const act = ctx.acts[n];
    para_(body, '● ' + (act ? act.name : n + '번 활동'), { font: BOOK_FONT.HEAD, size: 12, bold: true, color: BOOK_COLOR.FOREST, before: 6, after: 3 });
    if (n === ACT_RECOMMEND && r.rating) {
      para_(body, '★★★★★'.slice(0, r.rating) + '☆☆☆☆☆'.slice(0, 5 - r.rating), { size: 14, color: BOOK_COLOR.LAMP, after: 3 });
    }
    if (n === ACT_DRAWING && r.drawingUrl) appendImage_(body, r.drawingUrl, 360, 300);
    String((r.contents || {})[n] || '').split(/\n/).forEach(function (line) {
      if (line.trim()) para_(body, line, { size: 11.5, line: 1.7, after: 2 });
    });
  });
  if (!isLast) para_(body, '·  ·  ·', { color: BOOK_COLOR.MUTED, align: center_(), before: 8, after: 4 });
}

function writeBackCover_(body, ctx, spec) {
  para_(body, '다음에 읽고 싶은 책', { heading: DocumentApp.ParagraphHeading.HEADING2, font: BOOK_FONT.HEAD, size: 18, bold: true, color: BOOK_COLOR.FOREST, align: center_(), before: 20, after: 16 });

  const recs = suggestBooks_(ctx, spec);
  if (recs.length) {
    para_(body, spec.type === 'student' ? '친구들이 추천한 책 중에서' : '우리 반이 추천하는 책', { font: BOOK_FONT.PEN, size: 18, color: BOOK_COLOR.LAMP, align: center_(), after: 8 });
    recs.forEach(function (x) {
      para_(body, '「' + x.title + '」' + (x.author ? ' — ' + x.author : '') + (x.avg ? '   ★' + x.avg : ''), { font: BOOK_FONT.HEAD, size: 12, align: center_(), after: 4 });
    });
    para_(body, '', { after: 16 });
  }
  para_(body, '내가 적어 보는 다음 책', { font: BOOK_FONT.PEN, size: 18, color: BOOK_COLOR.LAMP, align: center_(), after: 8 });
  for (let i = 0; i < 5; i++) para_(body, '______________________________________', { color: '#c9bfa8', align: center_(), after: 14 });
}

/** 다음 책 추천: 공개 기록 중 별점이 높은 책 (개인 책이면 아직 안 읽은 책만) */
function suggestBooks_(ctx, spec) {
  const mine = {};
  if (spec.type === 'student') ctx.records.forEach(function (r) { if (r.studentNum === spec.studentNum) mine[r.bookId] = true; });
  const agg = {};
  ctx.records.forEach(function (r) {
    if (r.status !== STATUS.PUBLIC || mine[r.bookId] || r.bookId === spec.bookId) return;
    const a = agg[r.bookId] = agg[r.bookId] || { sum: 0, n: 0, recs: 0 };
    a.recs++;
    if (r.rating) { a.sum += r.rating; a.n++; }
  });
  return Object.keys(agg).map(function (bid) {
    const a = agg[bid];
    const b = ctx.books[bid];
    return { title: b.title, author: b.author, avg: a.n ? Math.round(a.sum / a.n * 10) / 10 : 0, score: (a.n ? a.sum / a.n : 3) + a.recs * 0.1 };
  }).sort(function (x, y) { return y.score - x.score; }).slice(0, 6);
}
