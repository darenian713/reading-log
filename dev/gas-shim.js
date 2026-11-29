/**
 * 개발용: Google Apps Script 서비스를 메모리에서 흉내 내는 작은 모의 환경.
 * 실제 Code.gs / BookMaker.gs를 고치지 않고 로컬(Node)에서 실행해 보려고 만든 것입니다.
 */
'use strict';
const crypto = require('crypto');

function createShim(opts) {
  opts = opts || {};
  const baseUrl = opts.baseUrl || 'http://localhost:8080';
  const drive = new Map(); // id -> {name, type, bytes, folder, kind}
  const docLog = [];

  /* ── Spreadsheet ── */
  class Range {
    constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = this.sheet.data[this.r - 1 + i] || [];
        const o = [];
        for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; o.push(v === undefined ? '' : v); }
        out.push(o);
      }
      return out;
    }
    setValues(vals) {
      if (vals.length !== this.nr || vals[0].length !== this.nc) throw new Error(`setValues 크기 불일치 ${vals.length}x${vals[0].length} vs ${this.nr}x${this.nc}`);
      vals.forEach((row, i) => {
        const rr = this.r - 1 + i;
        while (this.sheet.data.length <= rr) this.sheet.data.push([]);
        row.forEach((v, j) => { this.sheet.data[rr][this.c - 1 + j] = v; });
      });
      return this;
    }
    setValue(v) { return this.setValues([[v]]); }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
    setBackground() { return this; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.data = []; }
    getName() { return this.name; }
    lastRow() {
      for (let i = this.data.length - 1; i >= 0; i--) if ((this.data[i] || []).some((v) => v !== '' && v !== undefined)) return i + 1;
      return 0;
    }
    lastCol() { return Math.max(0, ...this.data.map((r) => { for (let j = r.length - 1; j >= 0; j--) if (r[j] !== '' && r[j] !== undefined) return j + 1; return 0; })); }
    getLastRow() { return this.lastRow(); }
    getMaxRows() { return 1000; }
    getDataRange() { return new Range(this, 1, 1, Math.max(1, this.lastRow()), Math.max(1, this.lastCol())); }
    getRange(r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); }
    deleteRow(r) { this.data.splice(r - 1, 1); }
    appendRow(row) { this.data[this.lastRow()] = row.slice(); }
    setFrozenRows() {} setColumnWidth() {}
  }
  class Spreadsheet {
    constructor(name) { this.name = name; this.id = 'ss_' + crypto.randomBytes(6).toString('hex'); this.sheets = [new Sheet('시트1')]; }
    getId() { return this.id; }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
    getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
    insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
    getSheets() { return this.sheets.slice(); }
    deleteSheet(s) { this.sheets = this.sheets.filter((x) => x !== s); }
  }
  const spreadsheets = new Map();
  const SpreadsheetApp = {
    create(name) { const s = new Spreadsheet(name); spreadsheets.set(s.id, s); return s; },
    openById(id) { const s = spreadsheets.get(id); if (!s) throw new Error('no spreadsheet ' + id); return s; },
    getActiveSpreadsheet() { return null; },
  };

  /* ── Properties / Cache / Lock ── */
  const props = new Map();
  const PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => { props.set(k, String(v)); } }) };
  const cache = new Map();
  const CacheService = {
    getScriptCache: () => ({
      get(k) { const e = cache.get(k); if (!e || e.exp < Date.now()) return null; return e.v; },
      put(k, v, sec) { cache.set(k, { v: String(v), exp: Date.now() + (sec || 600) * 1000 }); },
      remove(k) { cache.delete(k); },
    }),
  };
  const LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };

  /* ── Utilities ── */
  function formatDate(d, tz, fmt) {
    const parts = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
      .formatToParts(d).forEach((p) => { parts[p.type] = p.value; });
    if (parts.hour === '24') parts.hour = '00';
    return fmt.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day).replace('HH', parts.hour).replace('mm', parts.minute).replace('ss', parts.second);
  }
  const blob = (bytes, type, name) => ({ bytes, type, name, getBytes: () => bytes, getContentType: () => type, getName: () => name, setName(n) { this.name = n; return this; } });
  const Utilities = {
    formatDate,
    getUuid: () => crypto.randomUUID(),
    base64Decode: (s) => Buffer.from(s, 'base64'),
    newBlob: blob,
  };

  /* ── Drive ── */
  class DFile {
    constructor(id) { this.id = id; }
    get rec() { return drive.get(this.id); }
    getId() { return this.id; }
    getName() { return this.rec.name; }
    setName(n) { this.rec.name = n; return this; }
    getUrl() { return baseUrl + '/drive/' + this.id; }
    setSharing() { this.rec.shared = true; }
    getBlob() { return blob(this.rec.bytes, this.rec.type, this.rec.name); }
    getAs(type) { return blob(Buffer.from('%PDF-1.4 mock'), type, this.rec.name + '.pdf'); }
    moveTo(folder) { this.rec.folder = folder.id; }
  }
  class DFolder {
    constructor(id, name) { this.id = id; this.name = name; }
    getId() { return this.id; }
    getUrl() { return 'https://drive.google.com/drive/folders/' + this.id; }
    createFolder(n) { return newFolder(n); }
    createFile(b) {
      const id = 'f' + crypto.randomBytes(12).toString('hex');
      drive.set(id, { name: b.name || 'file', type: b.type, bytes: b.bytes, folder: this.id });
      return new DFile(id);
    }
    getFiles() {
      const list = [...drive.entries()].filter(([, v]) => v.folder === this.id).map(([k]) => new DFile(k));
      let i = 0;
      return { hasNext: () => i < list.length, next: () => list[i++] };
    }
  }
  const folders = new Map();
  function newFolder(n) { const f = new DFolder('d' + crypto.randomBytes(12).toString('hex'), n); folders.set(f.id, f); return f; }
  const DriveApp = {
    Access: { ANYONE_WITH_LINK: 'A', DOMAIN_WITH_LINK: 'D' }, Permission: { VIEW: 'V' },
    createFolder: newFolder,
    getFolderById(id) { const f = folders.get(id); if (!f) throw new Error('no folder'); return f; },
    getFileById(id) {
      if (drive.has(id)) return new DFile(id);
      if (docs.has(id)) return { getAs: () => blob(Buffer.from('%PDF mock'), 'application/pdf', docs.get(id) + '.pdf'), moveTo() {} };
      throw new Error('no file ' + id);
    },
  };

  /* ── UrlFetch (책 검색은 가짜 결과) ── */
  const UrlFetchApp = {
    fetch(url) {
      if (/googleapis\.com\/books/.test(url)) {
        const q = decodeURIComponent((/q=([^&]+)/.exec(url) || [])[1] || '');
        const items = [1, 2, 3].map((i) => ({ volumeInfo: { title: q + (i > 1 ? ' (' + i + '판)' : ''), authors: ['지은이 ' + i], publisher: '출판사', imageLinks: { thumbnail: baseUrl + '/mock-cover/' + i + '.svg?t=' + encodeURIComponent(q) } } }));
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ items }) };
      }
      return { getResponseCode: () => 200, getBlob: () => blob(Buffer.from('img'), 'image/png', 'x.png'), getContentText: () => '' };
    },
  };

  /* ── DocumentApp: 모든 호출을 받아 주는 가짜 문서 (본문 글만 기록) ── */
  const docs = new Map();
  function chain(special) {
    const fn = function () {};
    return new Proxy(fn, {
      get(t, p) {
        if (p === 'then') return undefined;
        if (special && p in special) return special[p];
        return (...args) => {
          if (/^(appendParagraph|insertParagraph)$/.test(p)) docLog.push(String(args[args.length - 1]));
          if (p === 'appendTable') docLog.push('[표] ' + args[0].map((r) => r.join(': ')).join(' | '));
          if (p === 'appendImage') docLog.push('[그림]');
          if (p === 'appendPageBreak') docLog.push('──── 쪽 넘김 ────');
          return chain(CHAIN_DEFAULTS);
        };
      },
    });
  }
  const CHAIN_DEFAULTS = {
    getChildIndex: () => docLog.length, getNumRows: () => 4, getWidth: () => 300, getHeight: () => 450, getText: () => '',
    getType: () => 'PARAGRAPH', getId: () => 'bm' + Math.random().toString(36).slice(2, 8),
  };
  const DocumentApp = {
    ParagraphHeading: { NORMAL: 'N', TITLE: 'T', HEADING1: 'H1', HEADING2: 'H2' },
    HorizontalAlignment: { LEFT: 'L', CENTER: 'C', RIGHT: 'R' },
    ElementType: { PARAGRAPH: 'PARAGRAPH' },
    create(name) {
      const id = 'doc' + crypto.randomBytes(8).toString('hex');
      docs.set(id, name);
      docLog.length = 0;
      docLog.push('# ' + name);
      return chain(Object.assign({}, CHAIN_DEFAULTS, { getId: () => id, getUrl: () => 'https://docs.google.com/document/d/' + id, saveAndClose: () => {} }));
    },
  };

  const ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput: (text) => ({ text, setMimeType() { return this; }, getContent() { return text; } }),
  };
  const Logger = { log: (...a) => console.log('[Logger]', ...a) };

  return {
    globals: { SpreadsheetApp, PropertiesService, CacheService, LockService, Utilities, DriveApp, UrlFetchApp, DocumentApp, ContentService, Logger },
    drive, docLog, spreadsheets, props,
  };
}

module.exports = { createShim };
