/**
 * 개발용 로컬 서버: 실제 apps-script/Code.gs·BookMaker.gs를 모의 구글 환경에서 실행하고(/api → doPost),
 * web/ 폴더를 깃허브 페이지처럼 그대로 보여 줍니다. config.js만 /api를 가리키도록 바꿔서 내보냅니다.
 *
 *   node dev/server.js            → http://localhost:8080
 *   (샘플 학생 비밀번호: 모두 1234, 선생님 비밀번호: teacher)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const vm = require('vm');
const { createShim } = require('./gas-shim');

const PORT = Number(process.env.PORT || 8080);
const BASE = 'http://localhost:' + PORT;
const SRC = path.join(__dirname, '..', 'apps-script');
const WEB = path.join(__dirname, '..', 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const SEED = process.env.SEED !== '0';

const shim = createShim({ baseUrl: BASE });
const ctx = vm.createContext(Object.assign({ console }, shim.globals));
vm.runInContext(fs.readFileSync(path.join(SRC, 'Code.gs'), 'utf8') + '\n' + fs.readFileSync(path.join(SRC, 'BookMaker.gs'), 'utf8'), ctx, { filename: 'gas.js' });
ctx.imageUrl_ = (id) => BASE + '/drive/' + id; // 드라이브 대신 이 서버가 그림을 보여 줌

/* ── 처음 설정 + 샘플 데이터 ── */
ctx.setup();
const P = shim.props;
P.set('TEACHER_PASSWORD', 'teacher');
const NAMES = ['김하늘', '이서준', '박지우', '최예린', '정도윤', '강하린', '조시우', '윤서아', '장민준', '임채원', '한지호', '오수아', '서건우', '신다은', '권유찬', '황보민', '안소율', '송이안', '전나윤'];
const ss = shim.spreadsheets.get(P.get('SPREADSHEET_ID'));
const stuSheet = ss.getSheetByName('학생');
NAMES.forEach((n, i) => { stuSheet.data[i + 1][1] = n; stuSheet.data[i + 1][2] = '1234'; });

if (SEED) {
  const tok = (n) => ctx.studentLogin(String(n), '1234').token;
  const teacherTok = ctx.teacherLogin('teacher').token;
  const save = (n, rec) => ctx.saveRecord(tok(n), rec);
  const r1 = save(1, { title: '어린 왕자', part: '1장~5장', activities: [1, 2], contents: { 1: '비행기가 사막에 떨어지고, 조종사는 이상한 아이를 만난다.\n아이는 양을 그려 달라고 한다.', 2: '상자 속의 양 그림 장면이 기억에 남는다. 보이지 않아도 상상할 수 있다는 게 멋졌다.' } });
  save(1, { title: '어린왕자', bookId: r1.book.id, part: '6장~12장', activities: [5], contents: { 5: '“네 장미꽃을 그토록 소중하게 만든 건 그 꽃을 위해 네가 보낸 시간이란다.”\n이 문장이 마음에 남았다.' } });
  save(1, { title: '마당을 나온 암탉', part: '끝까지', finished: true, activities: [9, 3], rating: 5, contents: { 9: '꿈을 포기하지 않는 이야기를 좋아하는 친구에게 추천해요.', 3: '잎싹아, 너는 정말 용감했어.' }, sendToLibrary: true });
  save(2, { title: '마당을 나온 암탉', part: '1~60쪽', activities: [6], contents: { 6: '내가 잎싹이라면 마당을 나갈 용기가 났을까?' }, sendToLibrary: true });
  save(3, { title: '샬롯의 거미줄', part: '끝까지', finished: true, activities: [9, 7], rating: 4, contents: { 9: '동물을 좋아하는 친구에게!', 7: '윌버는 샬롯의 아기들과 함께 오래오래 행복하게 지냈을 것 같다.' }, sendToLibrary: true });
  save(4, { title: '샬롯의 거미줄', part: '3장', activities: [4], contents: { 4: '거미는 어떻게 글자를 짤 수 있을까?' }, sendToLibrary: true });
  ctx.updateSettings(teacherTok, { approval: true, className: '4학년 2반' });
  save(5, { title: '나니아 연대기', part: '옷장 속으로', activities: [2], contents: { 2: '옷장 문을 열었더니 눈 내리는 숲이 나온 장면!' }, sendToLibrary: true }); // 승인 대기
  ctx.updateSettings(teacherTok, { approval: false });
}

function coverSvg(i, t) {
  const colors = ['#5b7fa6', '#a65b6f', '#6fa65b'];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="174"><rect width="120" height="174" fill="${colors[(i - 1) % 3]}"/><text x="60" y="90" font-size="14" text-anchor="middle" fill="#fff">${t.replace(/[<&]/g, '')}</text></svg>`;
}

http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  if (url.pathname === '/api') {
    if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(ctx.doGet().getContent()); return; }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const out = ctx.doPost({ postData: { contents: body } }).getContent(); // 실제 doPost 그대로
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(out);
    });
    return;
  }
  if (url.pathname.startsWith('/drive/')) {
    const f = shim.drive.get(url.pathname.slice(7));
    if (!f) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': f.type || 'application/octet-stream', 'Cache-Control': 'max-age=3600' });
    res.end(f.bytes);
    return;
  }
  if (url.pathname.startsWith('/mock-cover/')) {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    res.end(coverSvg(parseInt(url.pathname.slice(12), 10) || 1, url.searchParams.get('t') || ''));
    return;
  }
  if (url.pathname === '/_doc') { // 마지막으로 만든 책 내용 확인용
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(shim.docLog.join('\n'));
    return;
  }
  if (url.pathname === '/_sheet') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(Object.fromEntries(ss.sheets.map((s) => [s.name, s.data])), null, 1));
    return;
  }
  if (url.pathname === '/config.js') {
    res.writeHead(200, { 'Content-Type': TYPES['.js'] });
    res.end('window.APP_CONFIG = { apiUrl: ' + JSON.stringify(process.env.NO_API ? '' : '/api') + ' };');
    return;
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  const file = path.join(WEB, rel);
  if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log('나의 독서기록장 개발 서버: ' + BASE + '  (학생 비밀번호 1234, 선생님 teacher)'));
