'use strict';

// ---------- helpers ----------

const $ = (id) => document.getElementById(id);
const join = (a, b) => (a ? a + '/' + b : b);
const parentOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const baseName = (p) => p.slice(p.lastIndexOf('/') + 1);
const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
const fileURL = (p) => '/f/' + encodePath(p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function humanSize(n) {
  if (n < 1024) return n + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
  return (n >= 100 ? n.toFixed(0) : n.toFixed(1)) + ' ' + units[i];
}

function humanDate(ms) {
  const d = new Date(ms);
  const diff = (Date.now() - ms) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return Math.floor(diff / 60) + ' min ago';
  if (diff < 86400 && d.getDate() === new Date().getDate()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) + ' ' +
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function randomId() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

function svg(paths, size = 18) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', size);
  s.setAttribute('height', size);
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.innerHTML = paths; // constant icon markup only
  return s;
}

const ICONS = {
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  media: '<polygon points="5 3 19 12 5 21 5 3"/>',
  archive: '<path d="M21 8v13H3V8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  rename: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  move: '<polyline points="15 3 21 3 21 9"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
};

const EXT = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif'],
  video: ['mp4', 'webm', 'mov', 'm4v', 'ogv'],
  audio: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'],
  archive: ['zip', '7z', 'rar', 'gz', 'tgz', 'tar', 'xz', 'bz2', 'zst'],
  code: ['js', 'ts', 'py', 'go', 'rs', 'c', 'h', 'cpp', 'cs', 'java', 'rb', 'php', 'sh', 'ps1', 'bat', 'html', 'css', 'json', 'xml', 'yml', 'yaml', 'toml', 'sql'],
};
const extOf = (name) => (name.includes('.') ? name.split('.').pop().toLowerCase() : '');
const kindOf = (name) => {
  const ext = extOf(name);
  for (const [k, list] of Object.entries(EXT)) if (list.includes(ext)) return k;
  return ext === 'pdf' ? 'pdf' : 'file';
};

// ---------- API ----------

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  if (res.status === 401) { location.reload(); throw new Error('Signed out'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

// ---------- toasts ----------

function toast(msg, kind = 'info', ms = 3500) {
  const t = el('div', { class: 'toast ' + kind, role: 'status' }, msg);
  $('toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

function reportErrors(errors) {
  if (errors && errors.length) toast(errors.slice(0, 3).join('\n') + (errors.length > 3 ? `\n…and ${errors.length - 3} more` : ''), 'error', 6000);
}

// ---------- dialogs ----------

function openDialog(d) {
  return new Promise((resolve) => {
    d.returnValue = '';
    d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
    d.showModal();
  });
}

async function promptDialog(title, value = '', okText = 'OK') {
  $('promptTitle').textContent = title;
  $('promptOk').textContent = okText;
  const input = $('promptInput');
  input.value = value;
  const ok = openDialog($('dlgPrompt'));
  input.focus();
  const dot = value.lastIndexOf('.');
  input.setSelectionRange(0, dot > 0 ? dot : value.length);
  return (await ok) ? input.value.trim() : null;
}

async function confirmDialog(title, text, okText = 'Delete') {
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmOk').textContent = okText;
  return openDialog($('dlgConfirm'));
}

// ---------- state & listing ----------

const state = {
  path: '',
  entries: [],
  selected: new Set(),
  sort: JSON.parse(localStorage.getItem('slipstream.sort') || '{"key":"name","dir":1}'),
};

function pathFromHash() {
  const h = location.hash.replace(/^#\/?/, '');
  try { return h.split('/').filter(Boolean).map(decodeURIComponent).join('/'); } catch { return ''; }
}

function go(path) {
  location.hash = '#/' + encodePath(path);
}

let loadSeq = 0;
async function load() {
  const seq = ++loadSeq;
  const path = pathFromHash();
  if (path !== state.path) state.selected.clear();
  try {
    const data = await api('GET', '/api/list?path=' + encodeURIComponent(path));
    if (seq !== loadSeq) return;
    state.path = data.path;
    state.entries = data.entries;
    for (const p of [...state.selected]) if (!state.entries.some((e) => join(state.path, e.name) === p)) state.selected.delete(p);
    $('loadError').hidden = true;
  } catch (err) {
    if (seq !== loadSeq) return;
    state.path = path;
    state.entries = [];
    $('loadError').textContent = 'Couldn\'t open this folder: ' + err.message;
    $('loadError').hidden = false;
  }
  render();
}

let reloadTimer;
function reloadSoon() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(load, 250);
}

function sorted(entries) {
  const { key, dir } = state.sort;
  return [...entries].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    let r = 0;
    if (key === 'size') r = a.size - b.size;
    else if (key === 'mtime') r = a.mtime - b.mtime;
    if (r === 0) r = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    return r * dir;
  });
}

function render() {
  renderCrumbs();
  const tbody = $('rows');
  tbody.replaceChildren();
  for (const e of sorted(state.entries)) tbody.append(renderRow(e));
  $('empty').hidden = state.entries.length > 0 || !$('loadError').hidden;
  $('table').hidden = state.entries.length === 0;
  for (const b of document.querySelectorAll('th button[data-sort]')) {
    b.dataset.active = b.dataset.sort === state.sort.key ? (state.sort.dir > 0 ? 'asc' : 'desc') : '';
  }
  renderSelection();
}

function renderCrumbs() {
  const nav = $('crumbs');
  nav.replaceChildren();
  const parts = state.path ? state.path.split('/') : [];
  const crumb = (label, path, isLast) => {
    const a = el('a', { href: '#/' + encodePath(path), class: isLast ? 'current' : '' }, label);
    makeDropTarget(a, path);
    return a;
  };
  nav.append(crumb(window.shareName || 'Home', '', parts.length === 0));
  parts.forEach((part, i) => {
    nav.append(el('span', { class: 'sep' }, '/'));
    nav.append(crumb(part, parts.slice(0, i + 1).join('/'), i === parts.length - 1));
  });
  $('dropTarget').textContent = '/' + state.path;
}

function renderRow(e) {
  const path = join(state.path, e.name);
  const kind = e.dir ? 'folder' : kindOf(e.name);
  const icon = { folder: 'folder', image: 'image', video: 'media', audio: 'media', archive: 'archive', code: 'code' }[kind] || 'file';

  const check = el('input', { type: 'checkbox', 'aria-label': 'Select ' + e.name });
  check.checked = state.selected.has(path);
  check.addEventListener('change', () => {
    check.checked ? state.selected.add(path) : state.selected.delete(path);
    tr.classList.toggle('selected', check.checked);
    renderSelection();
  });

  const name = e.dir
    ? el('a', { href: '#/' + encodePath(path), class: 'name' }, e.name)
    : el('a', { href: fileURL(path), class: 'name', onclick: (ev) => { if (!ev.ctrlKey && !ev.metaKey) { ev.preventDefault(); preview(path, e); } } }, e.name);

  const actions = el('div', { class: 'row-actions' },
    iconButton(e.dir ? 'Download as zip' : 'Download', 'download', () => { location.href = fileURL(path); }),
    iconButton('Rename', 'rename', () => renameItem(path)),
    iconButton('Move', 'move', () => moveItems([path])),
    iconButton('Delete', 'trash', () => deleteItems([path])),
  );

  const tr = el('tr', { class: state.selected.has(path) ? 'selected' : '', draggable: 'true' },
    el('td', { class: 'c-check' }, check),
    el('td', { class: 'c-name' }, el('div', { class: 'name-cell' }, el('span', { class: 'icon ' + kind }, svg(ICONS[icon])), name)),
    el('td', { class: 'c-size' }, e.dir ? '—' : humanSize(e.size)),
    el('td', { class: 'c-date', title: new Date(e.mtime).toLocaleString() }, humanDate(e.mtime)),
    el('td', { class: 'c-act' }, actions),
  );
  tr.addEventListener('dragstart', (ev) => {
    const items = state.selected.has(path) ? [...state.selected] : [path];
    ev.dataTransfer.setData('application/x-slipstream', JSON.stringify(items));
    ev.dataTransfer.effectAllowed = 'move';
  });
  if (e.dir) makeDropTarget(tr, path);
  return tr;
}

function iconButton(title, icon, onClick) {
  return el('button', { class: 'icon', title, 'aria-label': title, onclick: onClick }, svg(ICONS[icon], 16));
}

function renderSelection() {
  const n = state.selected.size;
  $('selbar').hidden = n === 0;
  $('selCount').textContent = n === 1 ? '1 selected' : n + ' selected';
  const all = $('checkAll');
  all.checked = n > 0 && n === state.entries.length;
  all.indeterminate = n > 0 && n < state.entries.length;
}

// ---------- actions ----------

async function newFolder() {
  const name = await promptDialog('New folder', '', 'Create');
  if (!name) return;
  try {
    await api('POST', '/api/mkdir', { path: join(state.path, name) });
    await load();
  } catch (err) { toast(err.message, 'error'); }
}

async function renameItem(path) {
  const name = await promptDialog('Rename', baseName(path), 'Rename');
  if (!name || name === baseName(path)) return;
  try {
    await api('POST', '/api/rename', { path, name });
    state.selected.delete(path);
    await load();
  } catch (err) { toast(err.message, 'error'); }
}

async function deleteItems(paths) {
  const what = paths.length === 1 ? `"${baseName(paths[0])}"` : `${paths.length} items`;
  const hasFolder = paths.some((p) => state.entries.find((e) => join(state.path, e.name) === p)?.dir);
  if (!await confirmDialog('Delete ' + what + '?', hasFolder ? 'Folders are deleted with everything in them. This can\'t be undone.' : 'This can\'t be undone.')) return;
  try {
    const r = await api('POST', '/api/delete', { items: paths });
    paths.forEach((p) => state.selected.delete(p));
    reportErrors(r.errors);
    if (r.deleted) toast(`Deleted ${r.deleted === 1 ? what : r.deleted + ' items'}`, 'ok');
  } catch (err) { toast(err.message, 'error'); }
  await load();
}

async function moveTo(paths, dest) {
  try {
    const r = await api('POST', '/api/move', { items: paths, dest });
    paths.forEach((p) => state.selected.delete(p));
    reportErrors(r.errors);
    if (r.moved) toast(`Moved ${r.moved === 1 ? '1 item' : r.moved + ' items'} to /${dest}`, 'ok');
  } catch (err) { toast(err.message, 'error'); }
  await load();
}

async function moveItems(paths) {
  const list = $('moveList');
  const filter = $('moveFilter');
  const ok = $('moveOk');
  $('moveTitle').textContent = paths.length === 1 ? `Move "${baseName(paths[0])}" to` : `Move ${paths.length} items to`;
  list.replaceChildren(el('li', { class: 'muted' }, 'Loading…'));
  filter.value = '';
  ok.disabled = true;
  let chosen = null;
  let folders = [];

  const draw = () => {
    const q = filter.value.toLowerCase();
    list.replaceChildren();
    for (const f of folders) {
      if (q && !f.toLowerCase().includes(q)) continue;
      // Can't move a folder into itself or a folder inside it.
      const blocked = paths.some((p) => f === p || f.startsWith(p + '/'));
      const li = el('li', { class: (blocked ? 'disabled ' : '') + (f === chosen ? 'chosen' : '') },
        svg(ICONS.folder, 16), el('span', {}, '/' + f));
      if (!blocked) {
        li.addEventListener('click', () => { chosen = f; ok.disabled = false; draw(); });
        li.addEventListener('dblclick', () => { chosen = f; $('dlgMove').close('ok'); });
      }
      list.append(li);
    }
    if (!list.children.length) list.append(el('li', { class: 'muted' }, 'No matching folders'));
  };
  filter.oninput = draw;

  const result = openDialog($('dlgMove'));
  try {
    folders = (await api('GET', '/api/folders')).folders;
    draw();
  } catch (err) { list.replaceChildren(el('li', { class: 'muted' }, err.message)); }
  if (await result && chosen !== null) await moveTo(paths, chosen);
}

function downloadSelected() {
  const items = [...state.selected];
  if (items.length === 1) {
    location.href = fileURL(items[0]);
    return;
  }
  location.href = '/api/zip?' + items.map((p) => 'p=' + encodeURIComponent(p)).join('&');
}

// ---------- preview ----------

async function preview(path, entry) {
  const body = $('previewBody');
  const url = fileURL(path) + '?inline=1';
  $('previewName').textContent = entry.name;
  $('previewDownload').href = fileURL(path);
  body.replaceChildren();
  const kind = kindOf(entry.name);
  if (kind === 'image') body.append(el('img', { src: url, alt: entry.name }));
  else if (kind === 'video') body.append(el('video', { src: url, controls: true, autoplay: true }));
  else if (kind === 'audio') body.append(el('audio', { src: url, controls: true, autoplay: true }));
  else if (kind === 'pdf') body.append(el('iframe', { src: url, title: entry.name }));
  else if (entry.size <= 2 * 1024 * 1024) {
    const pre = el('pre', {}, 'Loading…');
    body.append(pre);
    fetch(url).then((r) => r.arrayBuffer()).then((buf) => {
      const bytes = new Uint8Array(buf);
      if (bytes.subarray(0, 8000).includes(0)) {
        body.replaceChildren(el('p', { class: 'muted' }, 'This looks like a binary file, so there\'s no preview. Use Download.'));
      } else {
        pre.textContent = new TextDecoder().decode(bytes) || '(empty file)';
      }
    }).catch(() => { pre.textContent = 'Couldn\'t load the file.'; });
  } else {
    body.append(el('p', { class: 'muted' }, `No preview for this file (${humanSize(entry.size)}). Use Download.`));
  }
  $('dlgPreview').showModal();
}

$('previewClose').addEventListener('click', () => $('dlgPreview').close());
$('dlgPreview').addEventListener('close', () => $('previewBody').replaceChildren());
$('dlgPreview').addEventListener('click', (e) => { if (e.target === $('dlgPreview')) $('dlgPreview').close(); });

// ---------- uploads ----------

const CHUNK = 8 * 1024 * 1024; // stays well under Cloudflare's 100 MB limit
const PARALLEL = 3;
const jobs = [];
let running = 0;
let hideTimer;

// items: [{file, rel}] or [{dir: rel}] relative to dest
async function upload(items, dest) {
  const dirs = items.filter((i) => i.dir);
  for (const d of dirs) {
    try { await api('POST', '/api/mkdir', { path: join(dest, d.dir) }); } catch (err) { toast(err.message, 'error'); }
  }
  if (dirs.length) reloadSoon();
  for (const { file, rel } of items.filter((i) => i.file)) {
    if (window.maxSize && file.size > window.maxSize) {
      toast(`${file.name} is larger than the ${humanSize(window.maxSize)} limit`, 'error', 6000);
      continue;
    }
    const job = { file, path: join(dest, rel), dest, id: randomId(), sent: 0, status: 'queued' };
    job.li = el('li', {},
      el('div', { class: 'up-name', title: job.path }, rel),
      el('div', { class: 'up-bar' }, el('i')),
      el('div', { class: 'up-status' }, 'Waiting'));
    $('uploadList').append(job.li);
    jobs.push(job);
  }
  $('uploads').hidden = false;
  clearTimeout(hideTimer);
  updateUploadPanel();
  pump();
}

function pump() {
  while (running < PARALLEL) {
    const job = jobs.find((j) => j.status === 'queued');
    if (!job) break;
    running++;
    job.status = 'running';
    runJob(job).finally(() => {
      running--;
      updateUploadPanel();
      pump();
    });
  }
}

function putChunk(job, offset, blob) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const q = new URLSearchParams({ id: job.id, path: job.path, offset, total: job.file.size });
    xhr.open('PUT', '/api/upload?' + q);
    xhr.upload.onprogress = (e) => { job.sent = offset + e.loaded; drawJob(job); };
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      resolve({ status: xhr.status, body });
    };
    xhr.onerror = () => reject(new Error('network error'));
    xhr.ontimeout = () => reject(new Error('timed out'));
    xhr.send(blob);
  });
}

async function runJob(job) {
  const size = job.file.size;
  let offset = 0;
  let attempt = 0;
  job.started = Date.now();
  while (true) {
    const end = Math.min(offset + CHUNK, size);
    try {
      const r = await putChunk(job, offset, job.file.slice(offset, end));
      if (r.status === 409 && typeof r.body.offset === 'number') { offset = r.body.offset; continue; }
      if (r.status === 401) { job.status = 'error'; job.error = 'Signed out'; break; }
      if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) {
        job.status = 'error'; job.error = r.body.error || 'HTTP ' + r.status; break;
      }
      if (r.status !== 200) throw new Error(r.body.error || 'HTTP ' + r.status);
      attempt = 0;
      if (r.body.done) {
        job.status = 'done';
        job.final = r.body.path;
        break;
      }
      offset = r.body.offset;
      job.sent = offset;
    } catch (err) {
      if (++attempt > 6) { job.status = 'error'; job.error = err.message; break; }
      job.retrying = `Connection lost, retrying (${attempt}/6)…`;
      drawJob(job);
      await sleep(Math.min(1000 * 2 ** (attempt - 1), 15000));
      job.retrying = null;
      // The next request answers 409 with the real offset if a chunk only partly arrived.
    }
  }
  job.sent = job.status === 'done' ? size : job.sent;
  drawJob(job);
  if (job.status === 'done' && (job.dest === state.path || job.path.startsWith(state.path))) reloadSoon();
  if (job.status === 'error') toast(`${baseName(job.path)}: ${job.error}`, 'error', 6000);
}

function drawJob(job) {
  const size = job.file.size || 1;
  const pct = Math.min(100, (job.sent / size) * 100);
  job.li.querySelector('i').style.width = (job.status === 'done' ? 100 : pct) + '%';
  job.li.className = job.status;
  let status;
  if (job.status === 'done') status = job.final && job.final !== job.path ? 'Saved as ' + baseName(job.final) : 'Done';
  else if (job.status === 'error') status = job.error;
  else if (job.retrying) status = job.retrying;
  else if (job.status === 'queued') status = 'Waiting';
  else {
    const secs = (Date.now() - job.started) / 1000;
    const rate = secs > 0.5 ? job.sent / secs : 0;
    status = `${humanSize(job.sent)} of ${humanSize(job.file.size)}` + (rate ? ` · ${humanSize(rate)}/s` : '');
  }
  job.li.querySelector('.up-status').textContent = status;
}

function updateUploadPanel() {
  const total = jobs.length;
  const done = jobs.filter((j) => j.status === 'done').length;
  const failed = jobs.filter((j) => j.status === 'error').length;
  const active = jobs.some((j) => j.status === 'queued' || j.status === 'running');
  $('uploadsTitle').textContent = active
    ? `Uploading ${done + failed + 1} of ${total}`
    : `${done} uploaded` + (failed ? `, ${failed} failed` : '');
  if (!active && !failed) {
    hideTimer = setTimeout(() => {
      $('uploads').hidden = true;
      jobs.length = 0;
      $('uploadList').replaceChildren();
    }, 4000);
  }
}

$('uploadsClose').addEventListener('click', () => {
  $('uploads').hidden = true;
  if (!jobs.some((j) => j.status === 'queued' || j.status === 'running')) {
    jobs.length = 0;
    $('uploadList').replaceChildren();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (jobs.some((j) => j.status === 'queued' || j.status === 'running')) e.preventDefault();
});

// ---------- picking, dropping, pasting ----------

$('btnUpload').addEventListener('click', () => $('pickFiles').click());
$('btnUploadFolder').addEventListener('click', () => $('pickFolder').click());
$('pickFiles').addEventListener('change', (e) => {
  upload([...e.target.files].map((file) => ({ file, rel: file.name })), state.path);
  e.target.value = '';
});
$('pickFolder').addEventListener('change', (e) => {
  upload([...e.target.files].map((file) => ({ file, rel: file.webkitRelativePath || file.name })), state.path);
  e.target.value = '';
});

async function itemsFromDrop(dt) {
  // Grab entries synchronously: the DataTransfer is emptied after the first await.
  const entries = [...dt.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...dt.files].map((file) => ({ file, rel: file.name }));
  const out = [];
  const walk = async (entry, prefix) => {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, rel: prefix + file.name });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const children = [];
      for (;;) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        children.push(...batch);
      }
      if (!children.length) out.push({ dir: prefix + entry.name });
      for (const c of children) await walk(c, prefix + entry.name + '/');
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

const isInternalDrag = (e) => e.dataTransfer?.types.includes('application/x-slipstream');
const isFileDrag = (e) => e.dataTransfer?.types.includes('Files') && !isInternalDrag(e);

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth++;
  $('dropOverlay').hidden = false;
});
window.addEventListener('dragleave', (e) => {
  if (!isFileDrag(e)) return;
  if (--dragDepth <= 0) { dragDepth = 0; $('dropOverlay').hidden = true; }
});
window.addEventListener('dragover', (e) => { if (isFileDrag(e)) e.preventDefault(); });
window.addEventListener('drop', async (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('dropOverlay').hidden = true;
  const dest = state.path;
  upload(await itemsFromDrop(e.dataTransfer), dest);
});

function makeDropTarget(node, folder) {
  node.addEventListener('dragover', (e) => {
    if (!isInternalDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    node.classList.add('drop-hover');
  });
  node.addEventListener('dragleave', () => node.classList.remove('drop-hover'));
  node.addEventListener('drop', (e) => {
    if (!isInternalDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    node.classList.remove('drop-hover');
    const items = JSON.parse(e.dataTransfer.getData('application/x-slipstream') || '[]')
      .filter((p) => p !== folder && parentOf(p) !== folder);
    if (items.length) moveTo(items, folder);
  });
}

document.addEventListener('paste', (e) => {
  const t = e.target;
  if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
  if (document.querySelector('dialog[open]')) return;
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) {
    e.preventDefault();
    upload(files.map((f, i) => {
      // Screenshots arrive as "image.png"; give them a useful name.
      const generic = /^image\.\w+$/i.test(f.name) || !f.name;
      const ext = extOf(f.name) || (f.type.split('/')[1] || 'bin');
      const name = generic ? `paste-${stamp()}${files.length > 1 ? '-' + (i + 1) : ''}.${ext}` : f.name;
      return { file: new File([f], name, { type: f.type }), rel: name };
    }), state.path);
    return;
  }
  const text = e.clipboardData?.getData('text/plain');
  if (text) {
    e.preventDefault();
    openPaste(text);
  }
});

async function openPaste(text = '') {
  $('pasteText').value = text;
  $('pasteName').value = `paste-${stamp()}.txt`;
  const ok = openDialog($('dlgPaste'));
  $('pasteText').focus();
  if (!await ok) return;
  const content = $('pasteText').value;
  const name = $('pasteName').value.trim() || `paste-${stamp()}.txt`;
  if (!content) return;
  upload([{ file: new File([content], name, { type: 'text/plain' }), rel: name }], state.path);
}

// ---------- command line help ----------

function showHelp() {
  const o = location.origin;
  const auth = window.authOn ? '-u :PASSWORD ' : '';
  const dir = state.path ? encodePath(state.path) + '/' : '';
  $('helpText').textContent = [
    '# Upload a file' + (state.path ? ' into this folder' : ''),
    `curl ${auth}-T report.pdf ${o}/f/${dir}`,
    '',
    '# Download a file',
    `curl ${auth}-OJ ${o}/f/${dir}report.pdf`,
    '',
    '# Download ' + (state.path ? 'this folder' : 'everything') + ' as a zip',
    `curl ${auth}-o files.zip ${o}/f/${state.path ? encodePath(state.path) : ''}`,
    '',
    '# Resume an interrupted download',
    `curl ${auth}-C - -O ${o}/f/${dir}big.iso`,
  ].join('\n');
  $('helpNote').textContent = window.authOn
    ? 'Replace PASSWORD with the password shown where slipstream is running (any user name works). Single requests through a Cloudflare tunnel are limited to 100 MB; the web page has no limit because it uploads in pieces.'
    : 'Single requests through a Cloudflare tunnel are limited to 100 MB; the web page has no limit because it uploads in pieces.';
  openDialog($('dlgHelp'));
}

// ---------- wiring ----------

$('btnNewFolder').addEventListener('click', newFolder);
$('btnPaste').addEventListener('click', () => openPaste());
$('btnHelp').addEventListener('click', showHelp);
$('btnLogout').addEventListener('click', async () => {
  await fetch('/logout', { method: 'POST' });
  location.reload();
});
$('selDownload').addEventListener('click', downloadSelected);
$('selMove').addEventListener('click', () => moveItems([...state.selected]));
$('selDelete').addEventListener('click', () => deleteItems([...state.selected]));
$('selClear').addEventListener('click', () => { state.selected.clear(); render(); });
$('checkAll').addEventListener('change', (e) => {
  state.selected.clear();
  if (e.target.checked) state.entries.forEach((en) => state.selected.add(join(state.path, en.name)));
  render();
});
for (const b of document.querySelectorAll('th button[data-sort]')) {
  b.addEventListener('click', () => {
    const key = b.dataset.sort;
    state.sort = state.sort.key === key ? { key, dir: -state.sort.dir } : { key, dir: key === 'name' ? 1 : -1 };
    localStorage.setItem('slipstream.sort', JSON.stringify(state.sort));
    render();
  });
}
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  const t = e.target;
  if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
  if (e.key === 'Escape' && state.selected.size) { state.selected.clear(); render(); }
  if (e.key === 'Delete' && state.selected.size) deleteItems([...state.selected]);
  if ((e.ctrlKey || e.metaKey) && e.key === 'a' && state.entries.length) {
    e.preventDefault();
    state.entries.forEach((en) => state.selected.add(join(state.path, en.name)));
    render();
  }
});
window.addEventListener('hashchange', load);
window.addEventListener('focus', () => { if (!document.querySelector('dialog[open]')) reloadSoon(); });

(async () => {
  try {
    const info = await api('GET', '/api/info');
    window.authOn = info.auth;
    window.maxSize = info.maxSize;
    window.shareName = info.folder;
    $('btnLogout').hidden = !info.auth;
    document.title = info.folder + ' · slipstream';
  } catch { /* the listing will show the error */ }
  load();
})();
