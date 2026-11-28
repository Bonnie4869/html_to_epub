/* No uploads or remote conversion endpoints. Everything below runs on-device. */
'use strict';
const $ = id => document.getElementById(id);
let metadata = null;
let generated = null;
let downloadURL = null;
let parsing = false;

function showError(message) { $('error').textContent = message; $('error').hidden = false; }
function clearResult() {
  if (downloadURL) URL.revokeObjectURL(downloadURL);
  generated = null; downloadURL = null; $('result').hidden = true;
}
function updatePreview() {
  $('preview-title').textContent = $('book-title').value.trim() || '未命名的故事';
  $('preview-author').textContent = $('book-author').value.trim() || '私人藏书';
  $('generate').disabled = !$('book-title').value.trim();
  clearResult();
}
async function importFile(file) {
  if (!file || parsing) return;
  $('error').hidden = true;
  if (!/\.html?$/i.test(file.name)) { showError('请选择 .html 或 .htm 文件。'); return; }
  if (file.size > 20 * 1024 * 1024) { showError('文件超过 20 MB，请选择较小的 HTML。'); return; }
  parsing = true;
  const oldLabel = $('file-label').textContent;
  $('file-label').textContent = '正在读取文件…';
  $('html-file').disabled = true;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const parsed = BookFoldLocal.importFile(BookFold.base64(data), file.name);
    metadata = parsed;
    $('file-label').textContent = file.name;
    $('file-hint').textContent = '已导入 · 轻点可更换文件';
    $('book-title').value = parsed.title;
    $('book-author').value = parsed.author;
    $('book-stats').textContent = `${parsed.chapterTitles.length} 章 · 约 ${parsed.characters.toLocaleString()} 字符`;
    $('image-warning').hidden = !parsed.omittedImages;
    $('image-warning').textContent = `有 ${parsed.omittedImages} 张图片。本版转换文字，图片仅保留已有替代文字。`;
    $('toc-list').replaceChildren();
    for (const heading of parsed.navigationTitles || ['书名页', ...parsed.chapterTitles]) {
      const li = document.createElement('li'); li.textContent = heading; $('toc-list').append(li);
    }
    $('toc').hidden = false; $('book-form').hidden = false;
    updatePreview();
  } catch (error) { $('file-label').textContent = oldLabel; showError(error.message || '无法读取文件，请先下载到「我的 iPhone」再试。'); }
  finally { parsing = false; $('html-file').disabled = false; $('html-file').value = ''; }
}
$('html-file').addEventListener('change', event => importFile(event.target.files[0]));
for (const id of ['book-title', 'book-author']) $(id).addEventListener('input', updatePreview);
const dropzone = $('dropzone');
dropzone.addEventListener('dragover', event => { event.preventDefault(); dropzone.classList.add('dragover'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', event => { event.preventDefault(); dropzone.classList.remove('dragover'); importFile(event.dataTransfer.files[0]); });
$('book-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!metadata || !$('book-title').value.trim()) return;
  $('error').hidden = true; $('generate').disabled = true;
  $('generate').textContent = '正在生成…';
  try {
    // Give the processing label one paint before the local ZIP operation.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const title = $('book-title').value.trim(), author = $('book-author').value.trim();
    const encoded = BookFoldLocal.exportBook(title, author);
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const name = Array.from(title.replace(/[\/\\:\u0000-\u001f]/g, '_')).slice(0, 80).join('') + '.epub';
    clearResult();
    generated = new File([bytes], name, { type: 'application/epub+zip' });
    downloadURL = URL.createObjectURL(generated);
    $('download').href = downloadURL; $('download').download = name;
    $('result-filename').textContent = name;
    $('share').hidden = !(navigator.canShare && navigator.canShare({ files: [generated] }));
    $('result').hidden = false;
    $('result').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (error) { showError(error.message || '生成失败，请重新导入文件后重试。'); }
  finally { $('generate').textContent = '生成 EPUB'; $('generate').disabled = false; }
});
$('share').addEventListener('click', async () => {
  if (!generated) return;
  try { await navigator.share({ files: [generated] }); }
  catch (error) { if (error.name !== 'AbortError') showError('无法打开分享面板，请使用「下载 EPUB」保存。'); }
});

function offlineStatus(title, description, state = 'preparing') {
  $('offline-title').textContent = title; $('offline-description').textContent = description;
  document.querySelector('.offline-card').dataset.state = state;
  $('retry-offline').hidden = state !== 'error';
}
function withTimeout(promise, ms = 20000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('离线准备超时')), ms); })]).finally(() => clearTimeout(timer));
}
async function prepareOffline() {
  offlineStatus('正在准备离线使用…', '首次请保持联网，程序会自动保存到手机。');
  try {
    if (!window.isSecureContext || !('serviceWorker' in navigator)) throw new Error('需要 HTTPS 和支持离线网页的 Safari。');
    await navigator.serviceWorker.register('./sw.js', { scope: './' });
    await withTimeout(navigator.serviceWorker.ready);
    if (!navigator.serviceWorker.controller) await withTimeout(new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })));
    const ready = await withTimeout(new Promise(resolve => {
      const channel = new MessageChannel();
      channel.port1.onmessage = event => { channel.port1.close(); resolve(event.data.ready); };
      navigator.serviceWorker.controller.postMessage({ type: 'CHECK_OFFLINE' }, [channel.port2]);
    }));
    if (!ready) throw new Error('部分程序文件尚未保存，请保持联网后重试。');
    offlineStatus('已可离线使用', '添加到主屏幕后，可开飞行模式试用。文件始终在本机转换。', 'ready');
    // A denied persistence request does not prevent offline use; the browser still manages storage.
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (error) {
    offlineStatus('离线准备尚未完成', navigator.onLine ? '请保持联网并点重试；首次请用 Safari 打开 HTTPS 网址。' : '请先联网完成一次准备，之后即可断网使用。', 'error');
  }
}
$('retry-offline').addEventListener('click', prepareOffline);
window.addEventListener('online', () => { if (document.querySelector('.offline-card').dataset.state !== 'ready') prepareOffline(); });
prepareOffline();
