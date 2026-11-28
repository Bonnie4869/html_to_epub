/* Local HTML → EPUB engine. No network, dependencies, or execution of imported scripts. */
(function (root) {
  'use strict';
  const xml = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const cleanText = value => String(value || '').replace(/\s+/g, ' ').trim();
  const allowed = new Set('p div section span h1 h2 h3 h4 h5 h6 br hr em strong b i u s del sub sup blockquote pre code ul ol li dl dt dd table caption thead tbody tfoot tr th td a'.split(' '));
  const dropped = new Set('script style iframe object embed form input button textarea select link meta base svg math noscript template'.split(' '));
  const classes = new Set('message tags byline userstuff toc-heading heading title meta group endnote-link notes book-title'.split(' '));
  function parse(html, filename = '未命名') {
    if (!cleanText(html)) throw new Error('文件为空，请选择包含正文的 HTML。');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let omittedImages = 0;
    function serialize(node) {
      if (node.nodeType === 3) return xml(node.nodeValue);
      if (node.nodeType !== 1) return '';
      const tag = node.localName.toLowerCase();
      if (dropped.has(tag)) return '';
      if (tag === 'img') {
        omittedImages++;
        return node.getAttribute('alt') ? `<span>［图片：${xml(node.getAttribute('alt'))}］</span>` : '';
      }
      const children = Array.from(node.childNodes).map(serialize).join('');
      if (!allowed.has(tag)) return children;
      if (tag === 'br' || tag === 'hr') return `<${tag} />`;
      let attributes = '';
      const id = node.getAttribute('id');
      if (id && /^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(id)) attributes += ` id="${xml(id)}"`;
      const keepClasses = Array.from(node.classList).filter(c => classes.has(c));
      if (keepClasses.length) attributes += ` class="${keepClasses.join(' ')}"`;
      if (tag === 'a') {
        const href = (node.getAttribute('href') || '').trim();
        if (/^(https?:\/\/|mailto:)/i.test(href) || href.startsWith('#')) attributes += ` href="${xml(href)}"`;
        else return `<span${attributes}>${children}</span>`;
      }
      return `<${tag}${attributes}>${children}</${tag}>`;
    }
    const title = cleanText(doc.querySelector('#preface .meta h1, h1')?.textContent) || cleanText(doc.title) || filename.replace(/\.html?$/i, '');
    const author = cleanText(doc.querySelector('#preface [rel="author"], [rel="author"], .byline a')?.textContent) || cleanText(doc.querySelector('meta[name="author"]')?.content);
    const chapters = [];
    const ao3 = doc.querySelector('#chapters');
    let frontMatter = null;
    const bibliography = {};
    if (ao3) {
      const preface = doc.querySelector('#preface');
      const workMeta = preface?.querySelector('.meta');
      if (preface) {
        // Preserve the AO3 download's information page separately from its
        // title, author, summary, and work notes, as in the supplied reference.
        const information = preface.cloneNode(true);
        information.querySelectorAll('.toc-heading').forEach(n => n.remove());
        const infoMeta = information.querySelector('.meta');
        if (infoMeta) Array.from(infoMeta.children).forEach(n => { if (!n.matches('dl.tags')) n.remove(); });
        const details = workMeta?.cloneNode(true);
        details?.querySelectorAll('dl.tags, h1, .byline, .toc-heading').forEach(n => n.remove());
        const afterword = doc.querySelector('#afterword')?.cloneNode(true);
        afterword?.querySelectorAll('.toc-heading').forEach(n => n.remove());
        frontMatter = {
          information: cleanText(information.textContent) ? serialize(information) : '',
          details: details ? serialize(details) : '',
          byline: preface.querySelector('.byline') ? serialize(preface.querySelector('.byline')) : '',
          afterword: afterword && cleanText(afterword.textContent) ? serialize(afterword) : ''
        };
        bibliography.description = cleanText(workMeta?.querySelector('blockquote.userstuff')?.textContent);
        bibliography.publisher = 'Archive of Our Own';
        bibliography.source = Array.from(preface.querySelectorAll('.message a[href]')).map(a => a.getAttribute('href')).find(href => /^https?:\/\/archiveofourown\.org\/works\/\d+/i.test(href)) || '';
        bibliography.subjects = Array.from(new Set(['Fanworks', ...Array.from(preface.querySelectorAll('dl.tags a')).map(a => {
          // AO3's warning display label can differ from its canonical tag name.
          // Keep the label on the information page and the tag name in metadata.
          if (/^Archive Warning/.test(cleanText(a.closest('dd')?.previousElementSibling?.textContent))) {
            const tag = a.getAttribute('href')?.match(/\/tags\/([^?#]+)/)?.[1];
            if (tag) { try { return decodeURIComponent(tag); } catch (_) { /* use display label */ } }
          }
          return cleanText(a.textContent);
        }).filter(Boolean)]));
        bibliography.date = preface.querySelector('dl.tags')?.textContent.match(/Published:\s*(\d{4}-\d{2}-\d{2})/)?.[1] || '';
      }
      const groups = Array.from(ao3.querySelectorAll('.chapter'));
      // AO3 HTML downloads can put each chapter's heading, body, and endnotes
      // next to one another, without wrapping them in a .chapter element.
      const headingIn = node => node.nodeType === 1 && node.matches('.meta')
        ? Array.from(node.children).find(child => child.matches('h2.heading, h3.heading, h2.title, h3.title'))
        : null;
      const siblingHeadings = Array.from(ao3.children).filter(headingIn);
      function serializeMeta(node) {
        const copy = node.cloneNode(true);
        copy.querySelectorAll('h2.heading, h3.heading, h2.title, h3.title, .toc-heading').forEach(n => n.remove());
        // Preserve summaries, chapter notes, and their navigation links verbatim.
        return serialize(copy);
      }
      if (groups.length) {
        groups.forEach((group, i) => {
          const heading = cleanText(group.querySelector('h2.title, h3.title, h2, h3')?.textContent) || `第 ${i + 1} 章`;
          const copy = group.cloneNode(true);
          copy.querySelector('h2.title, h3.title, h2, h3')?.remove();
          chapters.push({ title: heading, content: serialize(copy) });
        });
      } else if (siblingHeadings.length) {
        let chapter = null;
        for (const node of ao3.childNodes) {
          const heading = headingIn(node);
          if (heading) {
            chapter = { title: cleanText(heading.textContent) || `第 ${chapters.length + 1} 章`, content: serializeMeta(node) };
            chapters.push(chapter);
          } else if (chapter) {
            chapter.content += node.nodeType === 1 && node.matches('.meta') ? serializeMeta(node) : serialize(node);
          }
        }
      } else {
        const copy = ao3.cloneNode(true);
        copy.querySelectorAll('.toc-heading').forEach(n => n.remove());
        chapters.push({ title, content: serialize(copy), hideHeading: true });
      }
    } else {
      const body = (doc.querySelector('article, main') || doc.body).cloneNode(true);
      body.querySelectorAll('script, style, nav, header, footer, form, .toc-heading').forEach(n => n.remove());
      // Split at top-level chapter headings; retain nested HTML intact.
      let section = { title: '正文', content: '' };
      for (const node of body.childNodes) {
        if (node.nodeType === 1 && /^h[12]$/.test(node.localName) && cleanText(node.textContent)) {
          if (section.content.replace(/<[^>]+>/g, '').trim()) chapters.push(section);
          section = { title: cleanText(node.textContent), content: '' };
        } else section.content += serialize(node);
      }
      if (section.content.replace(/<[^>]+>/g, '').trim()) chapters.push(section);
    }
    const text = chapters.map(c => c.content.replace(/<[^>]*>/g, '')).join('');
    if (!cleanText(text)) throw new Error('没有找到可转换的文字正文。');
    const language = /[\u3400-\u9fff]/.test(text) ? 'zh-CN' : (doc.documentElement.lang || 'en');
    const navigationTitles = [...(frontMatter?.information ? ['Preface'] : ['书名页']), ...chapters.map(c => c.title), ...(frontMatter?.afterword ? ['Afterword'] : [])];
    return { title, author, language, chapters, frontMatter, ...bibliography, navigationTitles, characters: Array.from(text).length, omittedImages };
  }

  const encoder = new TextEncoder();
  const bytes = text => encoder.encode(text);
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function crc32(data) {
    let crc = 0xffffffff;
    for (const b of data) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function concat(parts) {
    const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const part of parts) { result.set(part, offset); offset += part.length; }
    return result;
  }
  function zip(entries) {
    const files = [], directory = [];
    let offset = 0;
    for (const [name, text] of entries) {
      const data = typeof text === 'string' ? bytes(text) : text;
      const nameBytes = bytes(name), crc = crc32(data);
      const header = new Uint8Array(30), h = new DataView(header.buffer);
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true);
      h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nameBytes.length, true);
      files.push(header, nameBytes, data);
      const central = new Uint8Array(46), c = new DataView(central.buffer);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(8, 0x800, true); c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, nameBytes.length, true); c.setUint32(42, offset, true);
      directory.push(central, nameBytes);
      offset += header.length + nameBytes.length + data.length;
    }
    const centralBytes = concat(directory), end = new Uint8Array(22), e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true);
    e.setUint32(12, centralBytes.length, true); e.setUint32(16, offset, true);
    return concat([...files, centralBytes, end]);
  }
  function build(book, overrides = {}) {
    const title = cleanText(overrides.title ?? book.title);
    if (!title) throw new Error('请填写书名后再导出。');
    const author = cleanText(overrides.author ?? book.author);
    const language = book.language || 'zh-CN';
    const uid = `urn:uuid:${crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const n = Math.floor(Math.random() * 16); return (c === 'x' ? n : (n & 3) | 8).toString(16); })}`;
    const xhtml = (heading, content) => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${xml(language)}" lang="${xml(language)}"><head><title>${xml(heading)}</title><link rel="stylesheet" type="text/css" href="style.css" /></head><body>${content}</body></html>`;
    const front = book.frontMatter;
    const sections = [];
    if (front?.information) sections.push({ title: 'Preface', file: 'preface.xhtml', content: xhtml('Preface', front.information) });
    const byline = author === book.author && front?.byline ? front.byline : (author ? `<div class="byline">by ${xml(author)}</div>` : '');
    sections.push({ title: '书名页', file: 'title.xhtml', excludeToc: Boolean(front?.information), content: xhtml(title, `<section epub:type="titlepage"><h1 class="book-title">${xml(title)}</h1>${byline}${front?.details || ''}</section>`) });
    sections.push(...book.chapters.map((c, i) => {
      const heading = c.hideHeading && book.chapters.length === 1 ? title : c.title;
      return { title: heading, file: `chapter-${i + 1}.xhtml`, content: xhtml(heading, `<section epub:type="chapter">${c.hideHeading ? '' : `<h1>${xml(heading)}</h1>`}${c.content}</section>`) };
    }));
    if (front?.afterword) sections.push({ title: 'Afterword', file: 'afterword.xhtml', content: xhtml('Afterword', front.afterword) });
    // Chapter-end note IDs survive sanitization. Resolve fragment links to
    // the correct output document now that the section boundaries are known.
    const anchors = new Map();
    for (const section of sections) for (const match of section.content.matchAll(/\bid="([^"]+)"/g)) if (!anchors.has(match[1])) anchors.set(match[1], section.file);
    for (const section of sections) section.content = section.content.replace(/href="#([^"]+)"/g, (_, id) => anchors.has(id) ? `href="${anchors.get(id)}#${id}"` : '');
    const tocSections = sections.filter(s => !s.excludeToc);
    const nav = xhtml('目录', `<nav epub:type="toc" id="toc"><h1>目录</h1><ol>${tocSections.map(s => `<li><a href="${s.file}">${xml(s.title)}</a></li>`).join('')}</ol></nav>`);
    const ncx = `<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${xml(language)}"><head><meta name="dtb:uid" content="${uid}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${xml(title)}</text></docTitle><navMap>${tocSections.map((s, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${xml(s.title)}</text></navLabel><content src="${s.file}"/></navPoint>`).join('')}</navMap></ncx>`;
    const extraMetadata = ['description', 'publisher', 'source', 'date'].filter(key => book[key]).map(key => `<dc:${key}>${xml(book[key])}</dc:${key}>`).join('') + (book.subjects || []).map(subject => `<dc:subject>${xml(subject)}</dc:subject>`).join('');
    const opf = `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${xml(language)}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">${uid}</dc:identifier><dc:title>${xml(title)}</dc:title>${author ? `<dc:creator>${xml(author)}</dc:creator>` : ''}<dc:language>${xml(language)}</dc:language>${extraMetadata}<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>${sections.map((s, i) => `<item id="s${i}" href="${s.file}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine toc="ncx">${sections.map((_, i) => `<itemref idref="s${i}"/>`).join('')}</spine></package>`;
    return zip([
      ['mimetype', 'application/epub+zip'],
      ['META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
      ['EPUB/package.opf', opf], ['EPUB/nav.xhtml', nav], ['EPUB/toc.ncx', ncx],
      ['EPUB/style.css', '@page{margin-top:5pt;margin-bottom:5pt}body{margin:0 5pt;overflow-wrap:break-word}h1,h2,h3{line-height:1.2;page-break-after:avoid}p{margin:1em 0}.book-title{text-align:center;font-size:1.41667em;font-weight:bold;margin:.67em 0}.byline,.message{text-align:center}.tags{border:0;padding:0;margin:1em 0}dt{font-weight:bold}dd{margin:0 0 1em 1em}.userstuff{font-family:serif;margin:1em;padding:0}#chapters.userstuff,#chapters .userstuff{margin:0}.heading{text-align:center}.toc-heading{display:none}blockquote{margin:1em}pre{white-space:pre-wrap}table{max-width:100%;border-collapse:collapse}td,th{padding:.25em;border:1px solid #ccc}'],
      ...sections.map(s => [`EPUB/${s.file}`, s.content])
    ]);
  }
  function base64(data) {
    let binary = '';
    for (let i = 0; i < data.length; i += 8192) binary += String.fromCharCode(...data.subarray(i, i + 8192));
    return btoa(binary);
  }
  let currentBook;
  root.BookFold = { parse, build, base64, importHTML(html, filename) { currentBook = parse(html, filename); const { chapters, frontMatter, ...metadata } = currentBook; return { ...metadata, chapterTitles: chapters.map(c => c.title) }; }, exportBook(title, author) { if (!currentBook) throw new Error('请先导入 HTML。'); return base64(build(currentBook, { title, author })); } };
  if (typeof module !== 'undefined') module.exports = root.BookFold;
})(globalThis);
