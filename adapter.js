/* Runs inside the offline WebView, alongside the shared EPUB engine. */
(function () {
  'use strict';
  function decodeFile(encoded) {
    const raw = atob(encoded);
    const data = Uint8Array.from(raw, c => c.charCodeAt(0));
    if (!data.length) throw new Error('文件为空，请重新选择 HTML。');
    if (data.length > 20 * 1024 * 1024) throw new Error('当前版本支持 20 MB 以内的 HTML。');
    let encoding;
    if (data[0] === 0xff && data[1] === 0xfe) encoding = 'utf-16le';
    else if (data[0] === 0xfe && data[1] === 0xff) encoding = 'utf-16be';
    else if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) encoding = 'utf-8';
    else {
      const head = Array.from(data.subarray(0, 4096), b => String.fromCharCode(b)).join('');
      const declared = head.match(/<meta\b[^>]*\bcharset\s*=\s*["']?\s*([\w.-]+)/i) || head.match(/<\?xml\b[^>]*\bencoding\s*=\s*["']([\w.-]+)/i);
      if (declared) encoding = declared[1];
    }
    if (encoding) {
      try { return new TextDecoder(encoding, { fatal: true }).decode(data); }
      catch (_) { throw new Error(`无法按 ${encoding} 解码，请将 HTML 保存为 UTF-8 后再试。`); }
    }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(data); }
    catch (_) {
      try { return new TextDecoder('gb18030', { fatal: true }).decode(data); }
      catch (_) { throw new Error('无法识别文字编码，请将 HTML 保存为 UTF-8 后再试。'); }
    }
  }
  globalThis.BookFoldLocal = {
    importFile(encoded, filename) {
      return BookFold.importHTML(decodeFile(encoded), filename);
    },
    exportBook(title, author) { return BookFold.exportBook(title, author); }
  };
})();
