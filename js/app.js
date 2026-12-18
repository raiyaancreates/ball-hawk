import { FW, MID, ZONES, FORMATIONS, FRONTS, COVERAGES, ROUTE_TREE, OL_POS, MAN_LABELS, LIBRARY, TEMPLATES, libById, routeFor, applyCoverage, newPlay, clone, uid } from './data.js';
import { View, drawField, drawPlay, drawPlayer, drawRoute, drawZone, zoneAt, text } from './field.js';
import { simulate, odds, rng, successOf, setCompletionModel } from './sim.js';
import { KEY_STORE, BUCKETS, bucketName, downBucket, bucketsOf, fbsTeams, scoutTeam, loadCache, saveCache } from './scout.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = v => Math.round(v * 100) + '%';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const EMBED = document.documentElement.classList.contains('embed');
const STORE = 'gridironlab.v1';
const snap = v => Math.round(v * 2) / 2;
function flash(id, text, ok) { const m = $(id); if (!m) return; m.textContent = text; m.className = 'msg' + (ok ? ' ok' : ''); m.hidden = !text; }
function observe(cv, view, draw) { new ResizeObserver(() => { if (!cv.offsetParent) return; view.resize(); draw(); }).observe(cv); }

// ===================== playbooks =====================
let books = [], bookId = null;
function mkBook(name, temps) { return { id: uid('b'), name, plays: temps.flatMap(t => TEMPLATES[t].plays()) }; }
// a player can't line up past the line of scrimmage: offense at -1 or deeper, defense at 1 or deeper
function onSide(p) {
  for (const q of p.players || []) {
    const y = p.side === 'O' ? Math.min(q.y, -1) : Math.max(q.y, 1), dy = y - q.y;
    if (!dy) continue;
    q.y = y;
    if (q.route?.pts) q.route.pts = q.route.pts.map(([x, ry]) => [x, +(ry + dy).toFixed(1)]);
  }
  return p;
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(STORE)); if (s?.books?.length) { books = s.books; bookId = s.bookId; books.forEach(b => b.plays.forEach(onSide)); } } catch (e) {}
  if (!books.length) { const b = mkBook('My playbook', ['Air Raid', '4-2-5 defense']); books = [b]; bookId = b.id; }
}
function save() { if (EMBED) return; try { localStorage.setItem(STORE, JSON.stringify({ books, bookId })); } catch (e) { flash('bookMsg', 'Could not save in this browser: ' + e.message); } }
const book = () => books.find(b => b.id === bookId) || books[0];
const playMeta = p => p.side === 'O' ? `${p.formation} · ${p.kind === 'rpo' ? 'RPO' : p.kind}` : `${p.front} · ${p.coverage || ''}`;

// ===================== tabs =====================
let tab = 'book';
function show(t) {
  tab = t;
  for (const b of document.querySelectorAll('[role=tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === t));
  for (const p of document.querySelectorAll('.pane')) p.hidden = p.id !== 'tab-' + t;
  if (t === 'lab') { fillLabSelects(); renderGpPick(); requestAnimationFrame(() => { LV.resize(); drawLab(); }); }
  if (t === 'sit') { fillOpp(); renderSit(); requestAnimationFrame(() => { SV.resize(); drawSit(); }); }
  if (t === 'book') requestAnimationFrame(() => { EV.resize(); drawEd(); });
  if (t === 'lib') requestAnimationFrame(drawCards);
  if (t === 'scout') renderScout();
}
for (const b of document.querySelectorAll('[role=tab]')) b.addEventListener('click', () => show(b.dataset.tab));

// ===================== editor =====================
const EV = new View($('ed'), -11, 26);
const E = { playId: null, sel: null, tool: 'move', draft: null, hover: null, drag: null, undo: [], redo: [] };
const cur = () => book().plays.find(p => p.id === E.playId);
function commit(before) { if (before) { E.undo.push(before); if (E.undo.length > 60) E.undo.shift(); E.redo = []; } save(); renderList(); renderInsp(); drawEd(); }
const snapshot = () => JSON.stringify(cur());
function restore(json) { const b = book(), i = b.plays.findIndex(p => p.id === E.playId); if (i < 0) return; b.plays[i] = JSON.parse(json); E.sel = null; E.draft = null; save(); renderList(); renderInsp(); drawEd(); }
$('undo').addEventListener('click', () => { if (!E.undo.length) return; E.redo.push(snapshot()); restore(E.undo.pop()); });
$('redo').addEventListener('click', () => { if (!E.redo.length) return; E.undo.push(snapshot()); restore(E.redo.pop()); });

function renderBooks() {
  $('bookSel').innerHTML = books.map(b => `<option value="${esc(b.id)}"${b.id === bookId ? ' selected' : ''}>${esc(b.name)} (${b.plays.length})</option>`).join('');
  $('bookDel').disabled = books.length < 2;
}
function renderList() {
  const b = book(), rows = side => b.plays.filter(p => p.side === side).map(p => `<button class="pl${p.id === E.playId ? ' on' : ''}" data-id="${esc(p.id)}">${esc(p.name)}<small>${esc(playMeta(p))}</small></button>`).join('');
  const o = rows('O'), d = rows('D');
  $('playList').innerHTML = `<div class="gh">Offense</div>${o || '<p class="empty">No offensive plays yet.</p>'}<div class="gh">Defense</div>${d || '<p class="empty">No defensive calls yet.</p>'}`;
  renderBooks();
}
function selectPlay(id) {
  E.playId = id; E.sel = null; E.draft = null; E.undo = []; E.redo = [];
  renderList(); renderInsp(); drawEd();
}
$('playList').addEventListener('click', e => { const b = e.target.closest('.pl'); if (b) selectPlay(b.dataset.id); });
$('bookSel').addEventListener('change', e => { bookId = e.target.value; save(); const p = book().plays[0]; selectPlay(p ? p.id : null); });
$('addO').addEventListener('click', () => { const p = newPlay('O'); book().plays.push(p); save(); selectPlay(p.id); });
$('addD').addEventListener('click', () => { const p = newPlay('D'); book().plays.push(p); save(); selectPlay(p.id); });

// new playbook from a template
$('bookNew').addEventListener('click', () => {
  const names = Object.keys(TEMPLATES);
  const pick = prompt('Start from which template?\n\n' + names.map((n, i) => `${i + 1}. ${n}: ${TEMPLATES[n].about}`).join('\n') + '\n\nType a number (you can combine, e.g. 1,5):', '1,5');
  if (pick == null) return;
  const temps = [...new Set(pick.split(/[,\s]+/).map(s => names[parseInt(s, 10) - 1]).filter(Boolean))];
  if (!temps.length) return flash('bookMsg', 'No template with that number.');
  const name = prompt('Name the playbook:', temps.join(' + '));
  if (name == null) return;
  const b = mkBook(name.trim() || 'Playbook', temps);
  books.push(b); bookId = b.id; save(); selectPlay(b.plays[0]?.id || null);
  flash('bookMsg', `Created "${b.name}" with ${b.plays.length} plays.`, true);
});
$('bookRen').addEventListener('click', () => { const n = prompt('Rename the playbook:', book().name); if (n && n.trim()) { book().name = n.trim(); save(); renderBooks(); } });
$('bookDel').addEventListener('click', () => {
  if (books.length < 2 || !confirm(`Delete "${book().name}" and its ${book().plays.length} plays? This cannot be undone.`)) return;
  books = books.filter(b => b.id !== bookId); bookId = books[0].id; save(); selectPlay(book().plays[0]?.id || null);
});
$('bookExp').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ format: 'gridiron-lab-playbook', version: 1, ...book() }, null, 1)], { type: 'application/json' }));
  a.download = book().name.replace(/[^\w-]+/g, '-').toLowerCase() + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
});
$('bookImp').addEventListener('click', () => $('bookFile').click());
$('bookFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (j.format !== 'gridiron-lab-playbook' || !Array.isArray(j.plays)) throw new Error('this is not a Gridiron Lab playbook file');
    const ok = j.plays.filter(p => (p.side === 'O' || p.side === 'D') && Array.isArray(p.players) && p.players.every(q => Number.isFinite(q.x) && Number.isFinite(q.y)));
    const b = { id: uid('b'), name: String(j.name || 'Imported playbook'), plays: ok.map(p => onSide({ ...p, id: uid(p.side === 'O' ? 'o' : 'd') })) };
    books.push(b); bookId = b.id; save(); selectPlay(b.plays[0]?.id || null);
    flash('bookMsg', `Imported "${b.name}" with ${b.plays.length} plays.`, true);
  } catch (err) { flash('bookMsg', 'Could not import: ' + err.message); }
});

// formation / front / flip
$('formSel').innerHTML = Object.keys(FORMATIONS).map(f => `<option>${f}</option>`).join('');
$('frontSel').innerHTML = Object.keys(FRONTS).map(f => `<option>${f}</option>`).join('');
$('pCov').innerHTML = Object.keys(COVERAGES).map(f => `<option>${f}</option>`).join('');
$('formSel').addEventListener('change', e => {
  const p = cur(); if (!p) return;
  const b = snapshot(), n = newPlay('O', e.target.value);
  p.formation = n.formation; p.players = n.players; p.reads = []; p.carrier = null; E.sel = null;
  commit(b);
});
$('frontSel').addEventListener('change', e => {
  const p = cur(); if (!p) return;
  const b = snapshot(), n = newPlay('D', e.target.value);
  p.front = n.front; p.players = n.players; applyCoverage(p, COVERAGES[p.coverage] ? p.coverage : 'Cover 3 Sky'); E.sel = null;
  commit(b);
});
$('pCov').addEventListener('change', e => { const p = cur(); if (!p) return; const b = snapshot(); applyCoverage(p, e.target.value); commit(b); });
const SWAP = { L: 'R', R: 'L' };
const swapKey = k => k.replace(/^(deep|flat|cf|curl|hook)([LR])/, (m, a, s) => a + SWAP[s]).replace(/^([LR])(\d)$/, (m, s, n) => SWAP[s] + n).replace(/^q([1-4])$/, (m, n) => 'q' + (5 - n));
$('flip').addEventListener('click', () => {
  const p = cur(); if (!p) return;
  const b = snapshot();
  for (const q of p.players) {
    q.x = +(FW - q.x).toFixed(1);
    if (q.route) q.route.pts = q.route.pts.map(([x, y]) => [+(FW - x).toFixed(1), y]);
    if (q.as?.t === 'zone') q.as.z = swapKey(q.as.z);
    if (q.as?.t === 'man') q.as.m = swapKey(q.as.m);
  }
  commit(b);
});

// tools
function setTool(t) { E.tool = t; E.draft = null; $('toolMove').setAttribute('aria-pressed', String(t === 'move')); $('toolDraw').setAttribute('aria-pressed', String(t === 'draw')); hint(); drawEd(); }
$('toolMove').addEventListener('click', () => setTool('move'));
$('toolDraw').addEventListener('click', () => setTool('draw'));
function hint() {
  const p = cur();
  let h = '';
  if (!p) h = 'Pick a play on the left, or add one.';
  else if (p.side === 'D') h = 'Drag defenders to align them. Select one to set its assignment on the right; Coverage preset sets everyone at once.';
  else if (E.tool === 'draw') h = E.draft ? 'Click to add points. Double-click or press Enter to finish, Esc to cancel.' : 'Click a player, then click on the field to draw his route.';
  else h = 'Drag players to move them (routes move with them). Select one to pick a route from the route tree, or switch to Draw route.';
  $('edHint').textContent = h;
}
function hit(fx, fy) {
  const p = cur(); if (!p) return null;
  let best = null, bd = 1.4;
  for (const q of p.players) { const d = Math.hypot(q.x - fx, q.y - fy); if (d < bd) { bd = d; best = q; } }
  return best;
}
const cvEd = $('ed');
cvEd.addEventListener('pointerdown', e => {
  const p = cur(); if (!p) return;
  const r = cvEd.getBoundingClientRect(), fx = EV.fx(e.clientX - r.left), fy = EV.fy(e.clientY - r.top), h = hit(fx, fy);
  if (E.tool === 'draw' && p.side === 'O') {
    const sel = p.players.find(q => q.id === E.sel);
    if (!E.draft) {
      if (h) { E.sel = h.id; E.draft = []; renderInsp(); hint(); drawEd(); return; }
      if (!sel) return;
      E.draft = [];
    }
    if (!E.draft.length && h && h.id === E.sel) return;
    // clicking the same spot twice (as a double-click to finish does) adds no new point
    const pt = [clamp(snap(fx), 0.5, FW - 0.5), snap(fy)], last = E.draft.at(-1);
    if (!last || Math.hypot(pt[0] - last[0], pt[1] - last[1]) > 0.3) E.draft.push(pt);
    hint(); drawEd();
    return;
  }
  E.sel = h ? h.id : null;
  if (h) { E.drag = { id: h.id, x: h.x, y: h.y, before: snapshot(), moved: false }; cvEd.setPointerCapture(e.pointerId); }
  renderInsp(); drawEd();
});
cvEd.addEventListener('pointermove', e => {
  const r = cvEd.getBoundingClientRect(), fx = EV.fx(e.clientX - r.left), fy = EV.fy(e.clientY - r.top);
  if (E.draft) { E.hover = [snap(fx), snap(fy)]; drawEd(); return; }
  if (!E.drag) return;
  const q = cur().players.find(o => o.id === E.drag.id);
  // offense stays behind the line of scrimmage (on the line at most), defense stays on its own side
  const [ylo, yhi] = cur().side === 'O' ? [-14, -1] : [1, 24];
  const nx = clamp(snap(fx), 0.5, FW - 0.5), ny = clamp(snap(fy), ylo, yhi), dx = nx - q.x, dy = ny - q.y;
  if (!dx && !dy) return;
  q.x = nx; q.y = ny; E.drag.moved = true;
  if (q.route) q.route.pts = q.route.pts.map(([x, y]) => [+(x + dx).toFixed(1), +(y + dy).toFixed(1)]);
  drawEd();
});
cvEd.addEventListener('pointerup', () => { if (E.drag) { const d = E.drag; E.drag = null; if (d.moved) commit(d.before); } });
function finishDraft() {
  const p = cur(), q = p?.players.find(o => o.id === E.sel);
  if (q && E.draft?.length) { const b = snapshot(); q.route = { name: 'custom', pts: E.draft, end: q.route?.end && q.route.end !== 'block' ? q.route.end : (OL_POS.has(q.pos) ? 'block' : 'arrow') }; E.draft = null; E.hover = null; commit(b); }
  else { E.draft = null; drawEd(); }
  hint();
}
cvEd.addEventListener('dblclick', e => { if (E.draft) finishDraft(); });
function drawEd() {
  if (!EV.W) return;
  const p = cur();
  if (!p) { drawField(EV); return; }
  drawPlay(EV, p, { sel: E.sel });
  if (p.side === 'D' && E.sel) { const q = p.players.find(o => o.id === E.sel); if (q?.as?.t === 'zone') drawZone(EV, zoneAt(q.as.z), { fill: 0.3, stroke: 1 }); }
  if (E.draft) {
    const q = p.players.find(o => o.id === E.sel);
    if (q) drawRoute(EV, q, { pts: [...E.draft, ...(E.hover ? [E.hover] : [])], end: 'arrow' }, { color: '#4cb8ff', dashed: true, w: 2.5 });
  }
}
observe(cvEd, EV, drawEd);

// inspector
const routeNames = Object.keys(ROUTE_TREE);
function renderInsp() {
  const p = cur();
  $('insp').hidden = !p;
  $('formWrap').hidden = !p || p.side !== 'O'; $('frontWrap').hidden = !p || p.side !== 'D';
  $('toolDraw').disabled = !p || p.side !== 'O';
  if (!p) { hint(); return; }
  if (p.side === 'D' && E.tool === 'draw') E.tool = 'move';
  $('toolMove').setAttribute('aria-pressed', String(E.tool === 'move')); $('toolDraw').setAttribute('aria-pressed', String(E.tool === 'draw'));
  $('pName').value = p.name; $('pNotes').value = p.notes || '';
  $('kindWrap').hidden = p.side !== 'O'; $('covWrap').hidden = p.side !== 'D'; $('readsWrap').hidden = p.side !== 'O' || p.kind === 'run';
  if (p.side === 'O') { $('pKind').value = p.kind; $('formSel').value = p.formation; } else { $('frontSel').value = p.front; $('pCov').value = COVERAGES[p.coverage] ? p.coverage : ''; }
  const q = p.players.find(o => o.id === E.sel);
  let h = '';
  if (!q) h = '<p class="mute small">Click a player on the field.</p>';
  else if (p.side === 'O') {
    const rn = q.route?.name, isTree = ROUTE_TREE[rn];
    h = `<label><span class="lab">Label</span><input id="qLab" value="${esc(q.pos)}" maxlength="4"></label>
      <label><span class="lab">Route</span><select id="qRoute"><option value="">None</option>${routeNames.map(n => `<option${n === rn ? ' selected' : ''}>${n}</option>`).join('')}${q.route && !isTree ? `<option selected value="__keep">${esc(rn || 'custom')}</option>` : ''}</select></label>
      <label><span class="lab">Route ends in</span><select id="qEnd"><option value="arrow">Arrow: keeps running</option><option value="none">Stop: sits down</option><option value="block">Block</option></select></label>
      <div class="row tight"><button id="qMirror">Mirror route</button><button id="qDraw">Draw custom</button><button id="qClear">Clear</button></div>
      ${p.kind !== 'pass' ? `<label class="chk"><input type="checkbox" id="qCarry"${p.carrier === q.id ? ' checked' : ''}> Ball carrier</label>` : ''}`;
  } else {
    const a = q.as || { t: 'rush' }, v = a.t === 'zone' ? 'z:' + a.z : a.t === 'man' ? 'm:' + a.m : a.t;
    h = `<label><span class="lab">Label</span><input id="qLab" value="${esc(q.pos)}" maxlength="4"></label>
      <label><span class="lab">Assignment</span><select id="qAs"><option value="rush">Rush the passer</option><option value="spy">Spy the QB</option>
      <optgroup label="Zone">${Object.entries(ZONES).map(([k, z]) => `<option value="z:${k}">${z.name}</option>`).join('')}</optgroup>
      <optgroup label="Man">${Object.entries(MAN_LABELS).map(([k, n]) => `<option value="m:${k}">${n}</option>`).join('')}</optgroup></select></label>`;
    setTimeout(() => { if ($('qAs')) $('qAs').value = v; });
  }
  $('selBox').innerHTML = h;
  if (q && p.side === 'O' && $('qEnd')) $('qEnd').value = q.route?.end || 'arrow';
  // reads
  const elig = p.players.filter(o => !OL_POS.has(o.pos) && o.pos !== 'QB' && o.route && o.route.end !== 'block');
  p.reads = (p.reads || []).filter(id => elig.some(o => o.id === id));
  $('reads').innerHTML = p.reads.map((id, i) => { const o = p.players.find(x => x.id === id); return `<li><span>${esc(o.pos)} · ${esc(o.route?.name || '')}</span><button data-r="up" data-i="${i}" aria-label="Move up">↑</button><button data-r="dn" data-i="${i}" aria-label="Move down">↓</button><button data-r="rm" data-i="${i}" aria-label="Remove">✕</button></li>`; }).join('') || '<li class="mute small">No reads set: the QB scans every receiver in order. Players with no route stay in to block.</li>';
  $('addRead').innerHTML = '<option value="">Add a read…</option>' + elig.filter(o => !p.reads.includes(o.id)).map(o => `<option value="${esc(o.id)}">${esc(o.pos)} · ${esc(o.route?.name || '')}</option>`).join('');
  hint();
}
$('pName').addEventListener('change', e => { const p = cur(); if (!p) return; const b = snapshot(); p.name = e.target.value.trim() || 'Untitled'; commit(b); });
$('pNotes').addEventListener('change', e => { const p = cur(); if (!p) return; p.notes = e.target.value; save(); });
$('pKind').addEventListener('change', e => { const p = cur(); if (!p) return; const b = snapshot(); p.kind = e.target.value; if (p.kind !== 'pass' && !p.carrier) p.carrier = p.players.find(o => o.pos === 'RB' || o.pos === 'FB')?.id || null; commit(b); });
$('selBox').addEventListener('change', e => {
  const p = cur(), q = p?.players.find(o => o.id === E.sel); if (!q) return;
  const b = snapshot(), t = e.target;
  if (t.id === 'qLab') q.pos = t.value.trim().toUpperCase().slice(0, 4) || q.pos;
  if (t.id === 'qRoute' && t.value !== '__keep') q.route = t.value ? routeFor(q, t.value) : undefined;
  if (t.id === 'qEnd' && q.route) q.route.end = t.value;
  if (t.id === 'qCarry') p.carrier = t.checked ? q.id : null;
  if (t.id === 'qAs') { const v = t.value; q.as = v === 'rush' ? { t: 'rush' } : v === 'spy' ? { t: 'spy' } : v.startsWith('z:') ? { t: 'zone', z: v.slice(2) } : { t: 'man', m: v.slice(2) }; p.coverage = 'Custom'; }
  commit(b);
});
$('selBox').addEventListener('click', e => {
  const p = cur(), q = p?.players.find(o => o.id === E.sel); if (!q) return;
  if (e.target.id === 'qMirror' && q.route) { const b = snapshot(); q.route.pts = q.route.pts.map(([x, y]) => [+clamp(2 * q.x - x, 0.5, FW - 0.5).toFixed(1), y]); commit(b); }
  if (e.target.id === 'qClear' && q.route) { const b = snapshot(); q.route = undefined; commit(b); }
  if (e.target.id === 'qDraw') { setTool('draw'); E.draft = []; hint(); }
});
$('reads').addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  const p = cur(), i = +t.dataset.i, r = p.reads, b = snapshot();
  if (t.dataset.r === 'rm') r.splice(i, 1);
  if (t.dataset.r === 'up' && i > 0) [r[i - 1], r[i]] = [r[i], r[i - 1]];
  if (t.dataset.r === 'dn' && i < r.length - 1) [r[i + 1], r[i]] = [r[i], r[i + 1]];
  commit(b);
});
$('addRead').addEventListener('change', e => { const p = cur(); if (!p || !e.target.value) return; const b = snapshot(); p.reads.push(e.target.value); commit(b); });
$('dup').addEventListener('click', () => { const p = cur(); if (!p) return; const c = clone(p); c.id = uid(p.side === 'O' ? 'o' : 'd'); c.name = p.name + ' (copy)'; const pl = book().plays; pl.splice(pl.indexOf(p) + 1, 0, c); save(); selectPlay(c.id); });
$('del').addEventListener('click', () => {
  const p = cur(); if (!p || !confirm(`Delete "${p.name}"?`)) return;
  const pl = book().plays, i = pl.indexOf(p); pl.splice(i, 1); save(); selectPlay(pl[Math.min(i, pl.length - 1)]?.id || null);
});
$('toLab').addEventListener('click', () => { const p = cur(); if (!p) return; if (p.side === 'O') L.o = 'b:' + p.id; else L.d = 'b:' + p.id; L.seed = 1; show('lab'); runRep(); });
addEventListener('keydown', e => {
  if (e.target.closest?.('input,select,textarea')) return;
  if (tab === 'book') {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); $(e.shiftKey ? 'redo' : 'undo').click(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); $('redo').click(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter' && E.draft) { finishDraft(); e.preventDefault(); }
    else if (e.key === 'Escape') { if (E.draft) { E.draft = null; hint(); drawEd(); } else { E.sel = null; renderInsp(); drawEd(); } }
    else if (e.key.toLowerCase() === 'm') setTool('move');
    else if (e.key.toLowerCase() === 'r' && cur()?.side === 'O') setTool('draw');
    else if ((e.key === 'Delete' || e.key === 'Backspace') && E.sel) { const q = cur()?.players.find(o => o.id === E.sel); if (q?.route) { const b = snapshot(); q.route = undefined; commit(b); e.preventDefault(); } }
  } else if (tab === 'lab' && e.key === ' ') { e.preventDefault(); $('lPlay').click(); }
});

// ===================== library =====================
let libSide = 'all', libSel = null;
const fams = [...new Set(LIBRARY.map(p => p.info.family))];
$('libFam').innerHTML = '<option value="">All families</option>' + fams.map(f => `<option>${esc(f)}</option>`).join('');
const cardViews = [];
function renderCards() {
  const q = $('libQ').value.trim().toLowerCase(), fam = $('libFam').value;
  const list = LIBRARY.filter(p => (libSide === 'all' || p.side === libSide) && (!fam || p.info.family === fam) && (!q || [p.name, p.info.family, p.info.known, p.info.about, ...(p.tags || [])].join(' ').toLowerCase().includes(q)));
  $('cards').innerHTML = list.map(p => `<button class="card" data-id="${p.id}"><canvas></canvas><div><b>${esc(p.name)}</b><small>${esc(p.info.known)}</small><span class="tag${p.side === 'D' ? ' d' : ''}">${p.side === 'O' ? 'Offense' : 'Defense'} · ${esc(p.info.family)}</span></div></button>`).join('') || '<p class="empty">Nothing matches.</p>';
  cardViews.length = 0;
  for (const c of $('cards').querySelectorAll('.card')) cardViews.push([new View(c.querySelector('canvas'), -9, 22), libById(c.dataset.id)]);
  drawCards();
}
function drawCards() { for (const [v, p] of cardViews) { v.resize(); drawPlay(v, p, { noBall: false }); } }
new ResizeObserver(() => { if (tab === 'lib') drawCards(); }).observe($('cards'));
for (const b of document.querySelectorAll('[data-side]')) b.addEventListener('click', () => { libSide = b.dataset.side; for (const x of document.querySelectorAll('[data-side]')) x.setAttribute('aria-pressed', String(x === b)); renderCards(); });
$('libFam').addEventListener('change', renderCards);
$('libQ').addEventListener('input', renderCards);
const LDV = new View($('ldCv'), -10, 26);
function drawLd() { if (libSel && LDV.W) drawPlay(LDV, libSel); }
observe($('ldCv'), LDV, drawLd);
$('cards').addEventListener('click', e => {
  const c = e.target.closest('.card'); if (!c) return;
  libSel = libById(c.dataset.id);
  $('libDetail').hidden = false; flash('ldMsg', '');
  $('ldFam').textContent = (libSel.side === 'O' ? 'Offense · ' : 'Defense · ') + libSel.info.family;
  $('ldName').textContent = libSel.name; $('ldAbout').textContent = libSel.info.about;
  $('ldKnown').textContent = libSel.info.known; $('ldBeats').textContent = libSel.info.beats; $('ldWeak').textContent = libSel.info.weak;
  requestAnimationFrame(() => { LDV.resize(); drawLd(); });
  $('libDetail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
$('ldClose').addEventListener('click', () => { $('libDetail').hidden = true; });
$('ldAdd').addEventListener('click', () => {
  if (!libSel) return;
  const p = clone(libSel); delete p.lib; delete p.info; p.id = uid(p.side === 'O' ? 'o' : 'd'); p.from = libSel.id;
  book().plays.push(p); save(); renderList();
  flash('ldMsg', `Added "${p.name}" to ${book().name}. Edit it in the Playbook tab.`, true);
});
$('ldLab').addEventListener('click', () => { if (!libSel) return; if (libSel.side === 'O') L.o = 'l:' + libSel.id; else L.d = 'l:' + libSel.id; L.seed = 1; show('lab'); runRep(); });

// ===================== situation (shared) =====================
const SIT = { poss: 'O', down: 1, dist: 10, side: 'own', yard: 25, q: 1, clock: '15:00', score: 0, opp: '' };
const ytgOf = () => SIT.side === 'own' ? 100 - SIT.yard : SIT.yard;
const sitObj = () => { const ytg = ytgOf(); return { down: SIT.down, dist: Math.min(SIT.dist, ytg), ytg }; };
const ord = n => n + (['th', 'st', 'nd', 'rd'][n] || 'th');
const sitText = () => { const s = sitObj(); return `${ord(s.down)} & ${s.dist >= s.ytg ? 'goal' : s.dist} · ${SIT.side === 'own' ? 'own' : 'opp'} ${SIT.yard}`; };

// ===================== lab =====================
const LV = new View($('labCv'), -11, 24);
const L = { o: null, d: 'l:lib-c3', seed: 1, sim: null, t: 0, playing: false, speed: 1, O: null, D: null };
const getPlay = v => v?.startsWith('b:') ? books.flatMap(b => b.plays).find(p => p.id === v.slice(2)) : v?.startsWith('l:') ? libById(v.slice(2)) : null;
function fillLabSelects() {
  const opts = side => {
    const mine = book().plays.filter(p => p.side === side), lib = LIBRARY.filter(p => p.side === side);
    return (mine.length ? `<optgroup label="${esc(book().name)}">${mine.map(p => `<option value="b:${esc(p.id)}">${esc(p.name)}</option>`).join('')}</optgroup>` : '') +
      `<optgroup label="Scheme library">${lib.map(p => `<option value="l:${p.id}">${esc(p.name)}</option>`).join('')}</optgroup>`;
  };
  $('labO').innerHTML = opts('O'); $('labD').innerHTML = opts('D');
  if (!getPlay(L.o)) L.o = $('labO').options[0]?.value;
  if (!getPlay(L.d)) L.d = 'l:lib-c3';
  $('labO').value = L.o; $('labD').value = L.d;
  $('labSit').textContent = EMBED ? '' : sitText();
  if (!L.sim || L.O !== getPlay(L.o) || L.D !== getPlay(L.d)) runRep();
}
$('labO').addEventListener('change', e => { L.o = e.target.value; L.seed = 1; runRep(); clearOdds(); });
$('labD').addEventListener('change', e => { L.d = e.target.value; L.seed = 1; runRep(); clearOdds(); });
function clearOdds() { $('oddsBox').innerHTML = '<p class="mute">Runs the matchup 500 times with random speeds, reactions, blocking and throws.</p>'; }
function runRep() {
  L.O = getPlay(L.o); L.D = getPlay(L.d);
  if (!L.O || !L.D) return;
  L.sim = simulate(L.O, L.D, { seed: L.seed, record: true, sit: sitObj() });
  if (L.multi) buildMulti();
  L.t = 0; L.playing = !matchMedia('(prefers-reduced-motion: reduce)').matches || EMBED;
  if (EMBED) $('labSit').textContent = `${L.O.name} vs ${L.D.name}`;
  renderRep(); drawLab();
}
function renderRep() {
  const r = L.sim; if (!r) return;
  const s = sitObj();
  $('repBox').innerHTML = `<p><b>${esc(r.text)}</b></p>
    <p class="small ${r.success ? '' : 'mute'}">${r.success ? '✔ Successful play' : '✘ Not a successful play'} on ${esc(sitText())}${r.td ? ' · touchdown' : ''}</p>
    ${r.decision ? `<p class="small">RPO read: ${esc(r.decision)}</p>` : ''}
    ${r.kind === 'pass' && r.target ? `<p class="small mute">Read ${r.readNo || '–'} · thrown at ${r.throwT}s · ${r.sepAtThrow} yd of separation at the throw, ${r.sepAtCatch ?? '–'} yd at the catch point</p>` : ''}
    <ul class="events">${r.events.map(e => `<li><i>${e.t.toFixed(2)}s</i>${esc(e.text)}</li>`).join('')}</ul>`;
}
// one field: a rep r of offense O against defense D at time t, drawn into view V
function drawRep(V, r, O, D, t) {
  if (!V.W || !r) return;
  const s = sitObj(), F = r.frames, i = clamp(Math.floor(t / 0.05), 0, F.length - 1), f = F[i];
  let land = null;
  if (f.ball) { let j = i; while (j + 1 < F.length && F[j + 1].ball) j++; land = F[j].ball; }
  // camera: keep the ball, where it's headed and the ball carrier in view, looking about a second ahead
  let lo = -11, hi = 24;
  for (let j = i; j < Math.min(F.length, i + 22); j++) {
    const g = F[j], q = g.ball ? g.ball : g.hold >= 0 ? g.o[g.hold] : null;
    if (q) { hi = Math.max(hi, q[1] + 9); lo = Math.min(lo, q[1] - 5); }
  }
  if (land) hi = Math.max(hi, land[1] + 9);
  if (L.whole) { V.fill = false; V.yMin = s.ytg - 110; V.yMax = s.ytg + 10; } // goal line to goal line, end zones included
  else { // the field fills the width; show the backfield unless the play has gone past what fits, then pan with it
    V.fill = true;
    const span = V.span;
    V.yMax = Math.min(Math.max(lo + span, hi), s.ytg + 10); V.yMin = V.yMax - span;
  }
  V.fit();
  drawField(V, { first: s.dist < s.ytg ? s.dist : null, ytg: s.ytg });
  const c = V.c;
  // zones the defense is playing
  D.players.forEach(p => { if (p.as?.t === 'zone') drawZone(V, zoneAt(p.as.z, (O.players.find(q => q.pos === 'C')?.x ?? MID) - MID), { fill: 0.03, stroke: 0.14 }); });
  // drawn routes, faint
  for (const p of O.players) if (p.route && !OL_POS.has(p.pos)) drawRoute(V, p, p.route, { alpha: 0.22 });
  // the ball carrier's path only
  const bc = f.hold >= 0 ? f.hold : -1;
  if (bc >= 0) {
    let j0 = 0; while (j0 < i && F[j0].hold !== bc) j0++;
    c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,.35)'; c.beginPath();
    for (let j = j0; j <= i; j += 2) { const q = F[j].o[bc]; j > j0 ? c.lineTo(V.X(q[0]), V.Y(q[1])) : c.moveTo(V.X(q[0]), V.Y(q[1])); }
    c.stroke();
  }
  const tackled = r.tackler != null && f.t >= r.tackleT;
  f.d.forEach(([x, y], k) => drawPlayer(V, x, y, D.players[k].pos, 'D', { alpha: f.down?.[k] ? 0.4 : 1, ring: tackled && k === r.tackler ? '#ffd54a' : null }));
  f.o.forEach(([x, y], k) => {
    let ring = null;
    if (f.sep && f.phase === 'snap') { const e = r.elig.indexOf(k); if (e >= 0) { const sp = f.sep[e]; ring = sp >= 2.5 ? '#3ecf8e' : sp >= 1.2 ? '#f5b84a' : '#ff6b6b'; } }
    drawPlayer(V, x, y, O.players[k].pos, 'O', { ring, ball: f.hold === k && !f.ball });
  });
  if (tackled) {
    const [x, y] = f.o[bc >= 0 ? bc : 0];
    c.font = '800 12px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'bottom'; c.fillStyle = '#ffd54a';
    c.textBaseline = 'middle'; text(V, 'TACKLE', V.X(x), V.Y(y) - Math.max(7, V.k * 0.85) - 12);
  }
  if (land) { // where the ball will come down
    c.strokeStyle = '#ffd54a'; c.lineWidth = 2; c.setLineDash([4, 4]);
    const lx = V.X(land[0]), ly = V.Y(land[1]), rr = Math.max(8, V.k * 1.1);
    c.beginPath(); c.arc(lx, ly, rr, 0, 7); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.moveTo(lx - rr * 0.5, ly); c.lineTo(lx + rr * 0.5, ly); c.moveTo(lx, ly - rr * 0.5); c.lineTo(lx, ly + rr * 0.5); c.stroke();
  }
  if (f.ball) {
    const [x, y, h] = f.ball, sz = Math.max(5, V.k * 0.45) * (1 + h * 0.6);
    c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(V.X(x), V.Y(y), sz * 0.7, sz * 0.35, 0, 0, 7); c.fill();
    c.fillStyle = '#9a5a2e'; c.strokeStyle = '#fff'; c.lineWidth = 1; c.beginPath(); c.ellipse(V.X(x), V.Y(y) - h * 18, sz, sz * 0.6, -0.5, 0, 7); c.fill(); c.stroke();
  }
  return i >= F.length - 1;
}
// the length of what's on screen: one rep, or the longest of the side-by-side reps
const labT = () => L.multi ? Math.max(...L.multi.map(m => m.sim.frames.length)) * 0.05 : L.sim ? L.sim.frames.length * 0.05 : 0;
function drawLab() {
  if (!L.sim) return;
  if (L.multi) {
    for (const m of L.multi) {
      const end = drawRep(m.V, m.sim, L.O, m.D, L.t);
      m.res.textContent = end ? m.sim.text : ''; m.res.className = 'mres ' + (end ? (m.sim.success ? 'good' : 'bad') : '');
    }
  } else {
    const end = drawRep(LV, L.sim, L.O, L.D, L.t);
    $('banner').hidden = !end; $('banner').textContent = L.sim.text; $('banner').className = 'banner ' + (L.sim.success ? 'good' : 'bad');
  }
  $('lScr').value = Math.round(L.t / labT() * 1000); $('lTc').textContent = L.t.toFixed(2) + ' s';
  $('lPlay').textContent = L.playing ? '❚❚' : '▶'; $('lPlay').setAttribute('aria-label', L.playing ? 'Pause' : 'Play');
}
observe($('labCv'), LV, drawLab);
let last = performance.now(), embedWait = 0, embedIdx = 0;
const DEMOS = [['lib-mesh', 'lib-c1'], ['lib-smash', 'lib-c2'], ['lib-4verts', 'lib-c3'], ['lib-bubble', 'lib-c0'], ['lib-snag', 'lib-c4'], ['lib-ycross', 'lib-c3'], ['lib-counter', 'lib-c2']];
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (tab === 'lab' && L.sim && L.playing) {
    const T = labT();
    L.t += dt * L.speed;
    if (L.t >= T) { L.t = T; L.playing = false; if (EMBED) embedWait = 1.6; }
    drawLab();
  } else if (EMBED && embedWait > 0) {
    embedWait -= dt;
    if (embedWait <= 0) { embedIdx = (embedIdx + 1) % DEMOS.length; L.o = 'l:' + DEMOS[embedIdx][0]; L.d = 'l:' + DEMOS[embedIdx][1]; L.seed = embedIdx + 1; runRep(); }
  }
  requestAnimationFrame(loop);
}
$('lPlay').addEventListener('click', () => { if (!L.sim) return; if (L.t >= labT() - 0.01) L.t = 0; L.playing = !L.playing; last = performance.now(); drawLab(); });
$('lRestart').addEventListener('click', () => { L.t = 0; L.playing = true; last = performance.now(); drawLab(); });
$('lNew').addEventListener('click', () => { L.seed++; runRep(); });
$('lScr').addEventListener('input', e => { if (!L.sim) return; L.playing = false; L.t = +e.target.value / 1000 * labT(); drawLab(); });
$('lSpd').addEventListener('change', e => { L.speed = +e.target.value; });
$('lWhole').addEventListener('click', e => {
  L.whole = !L.whole; e.currentTarget.setAttribute('aria-pressed', String(L.whole));
  LV.rot = L.whole; LV.resize(); // the single field turns on its side; the tall side-by-side cells keep it upright
  drawLab();
});

function oddsHtml(o, O) {
  const tiles = [['Success rate', pct(o.succ / o.n)], ['Yards / play', o.avg.toFixed(1)]];
  if (o.att) tiles.push(['Completion', pct(o.comp / o.att)]);
  tiles.push(['Explosive', pct(o.expl / o.n)]);
  if (o.att) tiles.push(['Sack', pct(o.sack / o.n)], ['Interception', pct(o.int / o.n)]);
  if (o.td) tiles.push(['Touchdown', pct(o.td / o.n)]);
  if (O.kind === 'rpo') tiles.push(['Handed off', pct(o.decisions.run / o.n)]);
  return `<div class="tiles">${tiles.map(([k, v]) => `<div class="tile"><b>${v}</b><span>${k}</span></div>`).join('')}</div>
    <canvas class="hist" id="hist" aria-label="Yards gained distribution"></canvas>
`;
}
function drawHist(yards) {
  const cv = $('hist'); if (!cv) return;
  const v = { cv, c: cv.getContext('2d') }, b = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = b.width * dpr; cv.height = b.height * dpr; v.c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const bins = [], lo = -6, w = 3;
  for (let x = lo; x < 30; x += w) bins.push({ x, n: 0 });
  bins.push({ x: 30, n: 0, last: true });
  for (const y of yards) { const k = y >= 30 ? bins.length - 1 : clamp(Math.floor((y - lo) / w), 0, bins.length - 2); bins[k].n++; }
  const max = Math.max(...bins.map(b => b.n)), bw = b.width / bins.length, c = v.c;
  c.font = '10px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  bins.forEach((bn, i) => {
    const h = bn.n / max * (b.height - 22);
    c.fillStyle = bn.x < 0 ? '#ff6b6b' : '#4cb8ff'; c.fillRect(i * bw + 2, b.height - 14 - h, bw - 4, h);
    if (i % 2 === 0 || bn.last) { c.fillStyle = '#8e98a4'; c.fillText(bn.last ? '30+' : bn.x, i * bw + bw / 2, b.height - 3); }
  });
}
$('oddsB').addEventListener('click', () => {
  if (!L.O || !L.D) return;
  $('oddsBox').innerHTML = '<p class="mute">Running 500 reps…</p>';
  setTimeout(() => { const o = odds(L.O, L.D, 500, sitObj()); $('oddsBox').innerHTML = oddsHtml(o, L.O); requestAnimationFrame(() => drawHist(o.yards)); }, 20);
});
const heat = (v, good) => { const g = good ? v : 1 - v, h = Math.round(clamp(g, 0, 1) * 120); return `background:hsl(${h} 55% 22%);color:hsl(${h} 70% 78%)`; };

// ===================== side by side =====================
// The same snap (same seed, same offense) against 2 to 4 defenses at once, on one clock.
L.multiKeys = null;
function multiPicker() {
  const pool = gpPool('D'), keys = new Set(pool.map(x => x[0]));
  if (!L.multiKeys) L.multiKeys = [L.d, ...['lib-c3', 'lib-c0', 'lib-c4'].map(id => { const mine = book().plays.find(q => q.from === id); return mine ? 'b:' + mine.id : 'l:' + id; })].filter((k, i, a) => keys.has(k) && a.indexOf(k) === i).slice(0, 3);
  L.multiKeys = L.multiKeys.filter(k => keys.has(k));
  $('lMultiPick').innerHTML = `<span class="lab">Defenses (2 to 4)</span>` + pool.map(([k, p]) => `<label class="chk"><input type="checkbox" data-mk="${esc(k)}" ${L.multiKeys.includes(k) ? 'checked' : ''}> ${esc(p.name)}</label>`).join('');
}
function buildMulti() {
  const grid = $('labGrid'), keys = L.multiKeys.filter(k => getPlay(k));
  grid.style.setProperty('--cols', keys.length === 4 ? 2 : keys.length);
  grid.className = 'labgrid n' + keys.length;
  const old = L.multi || [];
  L.multi = keys.map((k, n) => {
    let m = old[n];
    if (!m) {
      const cell = document.createElement('div'); cell.className = 'mcell';
      cell.innerHTML = '<div class="mhead"><b></b><span class="mres"></span></div><div class="cvwrap"><canvas></canvas></div>';
      grid.appendChild(cell);
      m = { cell, V: new View(cell.querySelector('canvas'), -11, 24), res: cell.querySelector('.mres') };
      observe(cell.querySelector('canvas'), m.V, drawLab);
    }
    m.D = getPlay(k); m.k = k;
    m.cell.querySelector('.mhead b').textContent = m.D.name;
    m.sim = simulate(L.O, m.D, { seed: L.seed, record: true, sit: sitObj() });
    return m;
  });
  for (const m of old.slice(keys.length)) m.cell.remove();
  // the list on the right: how each defense fared on this snap
  $('repBox').innerHTML = `<p><b>${esc(L.O.name)}</b>, same snap against each defense:</p><ul class="events">${L.multi.map(m => `<li><i>${m.sim.success ? '✔' : '✘'}</i>${esc(m.D.name)}: ${esc(m.sim.text)}</li>`).join('')}</ul>`;
}
function setMulti(on) {
  $('lMulti').setAttribute('aria-pressed', String(on));
  $('lMultiPick').hidden = !on; $('labGrid').hidden = !on; $('labCv').parentElement.hidden = on;
  $('labD').disabled = on;
  if (on) { multiPicker(); L.multi = L.multi || []; buildMulti(); L.t = 0; L.playing = true; last = performance.now(); }
  else { for (const m of L.multi || []) m.cell.remove(); L.multi = null; renderRep(); requestAnimationFrame(() => { LV.resize(); drawLab(); }); }
  drawLab();
}
$('lMulti').addEventListener('click', () => setMulti(!L.multi));
$('lMultiPick').addEventListener('change', e => {
  const k = e.target.dataset.mk; if (!k) return;
  if (e.target.checked) { if (L.multiKeys.length >= 4) { e.target.checked = false; return; } L.multiKeys.push(k); }
  else { if (L.multiKeys.length <= 2) { e.target.checked = true; return; } L.multiKeys = L.multiKeys.filter(x => x !== k); }
  buildMulti(); L.t = 0; L.playing = true; last = performance.now(); drawLab();
});

// ===================== game-plan card =====================
// Compare 2 to 4 calls against the play (or defense) on the field, on what coaches ask about.
const GP = { mode: 'D', picks: { D: null, O: null }, last: null };
const GP_DEFAULT = { D: ['lib-c3', 'lib-c0', 'lib-c7'], O: ['lib-mesh', 'lib-smash', 'lib-4verts'] };
function gpPool(side) {
  const mine = book().plays.filter(p => p.side === side).map(p => ['b:' + p.id, p]);
  return [...mine, ...LIBRARY.filter(p => p.side === side && !book().plays.some(q => q.from === p.id)).map(p => ['l:' + p.id, p])];
}
function renderGpPick() {
  const side = GP.mode, pool = gpPool(side), keys = new Set(pool.map(x => x[0]));
  if (!GP.picks[side]) {
    const cur = side === 'D' ? L.d : L.o;
    // a library call the playbook already holds is offered as the playbook's copy
    const keyOf = k => { if (keys.has(k)) return k; const id = k?.slice(2), mine = book().plays.find(q => q.from === id); return mine ? 'b:' + mine.id : null; };
    GP.picks[side] = [cur, ...GP_DEFAULT[side].map(id => 'l:' + id)].map(keyOf).filter((k, i, a) => k && a.indexOf(k) === i).slice(0, 3);
  }
  GP.picks[side] = GP.picks[side].filter(k => keys.has(k));
  const fixed = side === 'D' ? getPlay(L.o) : getPlay(L.d);
  $('gpHelp').textContent = side === 'D'
    ? `Pick 2 to 4 defensive calls to compare against ${fixed?.name || 'the play on the field'} on ${sitText()}.`
    : `Pick 2 to 4 plays to compare against ${fixed?.name || 'the defense on the field'} on ${sitText()}.`;
  $('gpPick').innerHTML = pool.map(([k, p]) => `<label class="chk"><input type="checkbox" data-gk="${esc(k)}" ${GP.picks[side].includes(k) ? 'checked' : ''}> ${esc(p.name)}${k.startsWith('b:') ? ' <span class="mute small">(yours)</span>' : ''}</label>`).join('');
}
$('gpPick').addEventListener('change', e => {
  const k = e.target.dataset.gk; if (!k) return;
  const a = GP.picks[GP.mode];
  if (e.target.checked) { if (a.length >= 4) { e.target.checked = false; return; } a.push(k); }
  else GP.picks[GP.mode] = a.filter(x => x !== k);
});
for (const b of document.querySelectorAll('[data-gpm]')) b.addEventListener('click', () => {
  GP.mode = b.dataset.gpm;
  for (const x of document.querySelectorAll('[data-gpm]')) x.setAttribute('aria-pressed', String(x === b));
  $('gpBox').innerHTML = ''; renderGpPick();
});
$('gpB').addEventListener('click', async () => {
  const side = GP.mode, picks = GP.picks[side].map(k => [k, getPlay(k)]).filter(x => x[1]);
  if (picks.length < 2) { $('gpBox').innerHTML = '<p class="mute">Pick at least two calls to compare.</p>'; return; }
  const fixedK = side === 'D' ? L.o : L.d, fixed = getPlay(fixedK), s = sitObj(), N = 500;
  if (!fixed) return;
  const cols = [];
  for (const [k, p] of picks) {
    $('gpBox').innerHTML = `<p class="mute">Simulating ${esc(p.name)} (${cols.length + 1} of ${picks.length}), ${N} reps…</p>`;
    await new Promise(r => setTimeout(r, 0));
    const O = side === 'D' ? fixed : p, D = side === 'D' ? p : fixed, o = odds(O, D, N, s, 21);
    // the reps a coach should watch: the biggest gains against a defense, the worst plays for an offense
    const reps = o.reps.slice().sort((a, b) => side === 'D' ? b.yards - a.yards : a.yards - b.yards).slice(0, 3);
    cols.push({ k, p, o, reps });
  }
  GP.last = { side, fixedK, cols, s };
  renderGp();
});
function renderGp() {
  const { side, fixedK, cols } = GP.last, fixed = getPlay(fixedK), def = side === 'D';
  // [label, value, good-for-offense?, format, note]
  const M = [
    ['Success rate', c => c.o.succ / c.o.n, true, pct],
    ['Explosive (20+ yd)', c => c.o.big / c.o.n, true, pct],
    ['Pressure', c => c.o.press / c.o.n, false, pct],
    ['Sack', c => c.o.sack / c.o.n, false, pct],
    ['Interception', c => c.o.int / c.o.n, false, pct],
    ['Bust', c => c.o.bust / c.o.n, true, pct],
    ['Yards / play', c => c.o.avg, true, v => v.toFixed(1)],
    ['Top 10% of reps gain (yd)', c => c.o.p90, true, v => String(v)]
  ];
  const head = cols.map(c => `<th class="n">${esc(c.p.name)}</th>`).join('');
  // pass-only rows mean nothing when no call in the comparison throws the ball
  const throws = cols.some(c => c.o.att);
  const rows = M.filter(([lab]) => throws || !['Pressure', 'Sack', 'Interception'].includes(lab)).map(([lab, f, offGood, fmt]) => {
    const v = cols.map(f), wantHigh = def ? !offGood : offGood;
    const best = wantHigh ? Math.max(...v) : Math.min(...v), spread = Math.max(...v) - Math.min(...v);
    return `<tr><td>${lab}</td>${v.map(x => `<td class="n"><span class="heat ${spread > 0.0001 && x === best ? 'win' : ''}" style="${heat(spread ? (x - Math.min(...v)) / spread : 0.5, wantHigh)}">${fmt(x)}</span></td>`).join('')}</tr>`;
  }).join('');
  const reps = `<tr><td>${def ? 'Biggest gains allowed' : 'Worst reps'}<br><span class="small mute">click to watch the moment</span></td>${cols.map((c, i) => `<td class="n"><div class="reps">${c.reps.map((r, j) => `<button data-gc="${i}" data-gr="${j}">${r.outcome === 'sack' ? 'Sack' : r.outcome === 'int' ? 'INT' : r.outcome === 'incomplete' ? 'Inc.' : (r.yards > 0 ? '+' : '') + r.yards + ' yd'}${r.bust ? ' · bust' : ''}</button>`).join('')}</div></td>`).join('')}</tr>`;
  const order = cols.map(c => ({ c, s: c.o.succ / c.o.n })).sort((a, b) => def ? a.s - b.s : b.s - a.s);
  const lead = order[0], next = order[1];
  $('gpBox').innerHTML = `<div class="gpcard"><table><thead><tr><th>vs ${esc(fixed.name)}</th>${head}</tr></thead><tbody>${rows}${reps}</tbody></table></div>
    <p class="small"><b>${esc(lead.c.p.name)}</b> ${def ? 'holds' : 'beats'} ${esc(fixed.name)} best on ${esc(sitText())}: ${pct(lead.s)} success ${def ? 'allowed' : ''} against ${pct(next.s)} for ${esc(next.c.p.name)}.</p>
    <p class="note">${GP.last.cols[0].o.n} reps per call. Pressure counts hurried throws, forced hot throws and sacks. Bust: a 10+ yard catch with no defender within 4 yards, or a 15+ yard run. ${def ? 'Outlined: the best number for the defense.' : 'Outlined: the best number for the offense.'}</p>`;
}
$('gpBox').addEventListener('click', e => {
  const b = e.target.closest('button[data-gc]'); if (!b) return;
  const { side, fixedK, cols } = GP.last, c = cols[+b.dataset.gc], r = c.reps[+b.dataset.gr];
  if (side === 'D') { L.o = fixedK; L.d = c.k; } else { L.o = c.k; L.d = fixedK; }
  $('labO').value = L.o; $('labD').value = L.d;
  L.seed = r.seed; runRep(); clearOdds();
  L.t = r.keyT; L.playing = false; drawLab();
  $('labCv').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
});

// ===================== game situation =====================
const SV = new View($('sitCv'), 0, 1);
function drawSit() {
  const cv = $('sitCv'); if (!SV.W) return;
  const c = SV.c, W = SV.W, H = SV.H, k = W / 120, X = yd => (yd + 10) * k; // own goal line at 0, opponent's at 100
  c.fillStyle = '#1b5432'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#16304a'; c.fillRect(0, 0, 10 * k, H); c.fillStyle = '#4a1b1e'; c.fillRect(110 * k, 0, 10 * k, H);
  c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1;
  c.font = `700 ${clamp(H * 0.2, 9, 16)}px Inter, system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = 'rgba(255,255,255,.6)';
  for (let y = 0; y <= 100; y += 10) { c.beginPath(); c.moveTo(X(y), 0); c.lineTo(X(y), H); c.stroke(); if (y > 0 && y < 100) c.fillText(y <= 50 ? y : 100 - y, X(y), H * 0.78); }
  c.fillStyle = 'rgba(255,255,255,.75)'; c.fillText(SIT.poss === 'O' ? 'US' : 'THEM', X(-5), H / 2); c.fillText(SIT.poss === 'O' ? 'THEM' : 'US', X(105), H / 2);
  const s = sitObj(), los = 100 - s.ytg;
  c.fillStyle = 'rgba(76,184,255,.25)'; c.fillRect(X(los), 0, s.dist * k, H);
  c.strokeStyle = '#4cb8ff'; c.lineWidth = 3; c.beginPath(); c.moveTo(X(los), 0); c.lineTo(X(los), H); c.stroke();
  if (s.dist < s.ytg) { c.strokeStyle = '#f5d33a'; c.beginPath(); c.moveTo(X(los + s.dist), 0); c.lineTo(X(los + s.dist), H); c.stroke(); }
  c.fillStyle = '#9a5a2e'; c.beginPath(); c.ellipse(X(los), H * 0.32, 7, 4.5, 0, 0, 7); c.fill();
}
observe($('sitCv'), SV, drawSit);
function readSit() {
  SIT.down = +$('sDown').value; SIT.side = $('sSide').value; SIT.yard = clamp(+$('sYard').value || 25, 1, 50); SIT.q = +$('sQ').value;
  SIT.dist = clamp(+$('sDist').value || 10, 1, 99); SIT.clock = /^\d{1,2}:\d{2}$/.test($('sClock').value) ? $('sClock').value : '15:00'; SIT.score = +$('sScore').value || 0; SIT.opp = $('sOpp').value;
  if (SIT.side === 'own' && SIT.yard === 50) SIT.side = 'opp';
}
for (const id of ['sDown', 'sDist', 'sSide', 'sYard', 'sQ', 'sClock', 'sScore', 'sOpp']) $(id).addEventListener('change', () => { readSit(); renderSit(); drawSit(); $('recBox').innerHTML = '<p class="mute">Situation changed. Rank calls again.</p>'; });
for (const b of document.querySelectorAll('[data-poss]')) b.addEventListener('click', () => { SIT.poss = b.dataset.poss; for (const x of document.querySelectorAll('[data-poss]')) x.setAttribute('aria-pressed', String(x === b)); renderSit(); drawSit(); $('recBox').innerHTML = '<p class="mute">Rank calls to simulate.</p>'; });
const secsLeft = () => { const [m, s] = SIT.clock.split(':').map(Number); return m * 60 + s; };
const twoMin = () => (SIT.q === 2 || SIT.q === 4) && secsLeft() <= 120;
// The defensive mix we expect when we have the ball. Weights are assumptions you can change, shaped by down, distance and field.
function defMix() {
  const s = sitObj(), w = { 'lib-c3': 22, 'lib-c2': 10, 'lib-tampa2': 6, 'lib-c4': 16, 'lib-c7': 10, 'lib-c1': 12, 'lib-c0': 4, 'lib-2man': 6, 'lib-firezone': 8, 'lib-drop8': 6 };
  const mul = (k, m) => { w[k] *= m; };
  if (s.down >= 3 && s.dist >= 7) { mul('lib-2man', 2.2); mul('lib-c2', 1.5); mul('lib-drop8', 1.8); mul('lib-c0', 0.6); mul('lib-c3', 0.8); }
  if (s.down >= 3 && s.dist <= 3) { mul('lib-c0', 2.2); mul('lib-c1', 1.6); mul('lib-firezone', 1.5); mul('lib-c2', 0.6); mul('lib-drop8', 0.4); }
  if (s.ytg <= 20) { mul('lib-c1', 1.5); mul('lib-c0', 1.5); mul('lib-c4', 0.7); mul('lib-drop8', 0.5); }
  if (twoMin() && SIT.score > 0 && SIT.poss === 'O') { mul('lib-c0', 1.6); mul('lib-c1', 1.4); }
  if (twoMin() && SIT.score < 0 && SIT.poss === 'O') { mul('lib-c2', 1.6); mul('lib-c4', 1.4); mul('lib-drop8', 1.6); mul('lib-c0', 0.5); }
  return Object.entries(w).map(([id, v]) => ({ id, w: v }));
}
function passRateAssumed() {
  const s = sitObj();
  let p = s.down === 1 ? 0.48 : s.down === 2 ? (s.dist <= 3 ? 0.4 : s.dist <= 6 ? 0.55 : 0.68) : s.down >= 3 ? (s.dist <= 3 ? 0.45 : s.dist <= 6 ? 0.75 : 0.88) : 0.5;
  if (s.ytg <= 5) p -= 0.08;
  if (twoMin() && SIT.score > 0) p = Math.min(0.95, p + 0.25); // they trail when we lead
  return clamp(p, 0.05, 0.95);
}
const scoutData = () => SIT.opp ? loadCache()[SIT.opp] : null;
let mixState = null;
function renderSit() {
  readSit();
  const s = sitObj(), sd = scoutData();
  const notes = [];
  if (s.ytg <= 35) notes.push(`Field-goal range: about a ${s.ytg + 17}-yard try`);
  if (s.down === 4) notes.push('Fourth down: a failed play turns the ball over');
  if (twoMin()) notes.push('Two-minute situation');
  if (s.dist >= s.ytg) notes.push('Goal to go');
  $('sitRead').innerHTML = `<b>${esc(sitText())}</b> · Q${SIT.q} ${esc(SIT.clock)} · ${SIT.score === 0 ? 'tied' : SIT.score > 0 ? 'up ' + SIT.score : 'down ' + -SIT.score}${notes.length ? `<p class="small mute">${notes.map(esc).join(' · ')}</p>` : ''}${sd ? scoutLine(sd, s) : ''}`;
  if (SIT.poss === 'O') {
    $('mixTitle').textContent = 'Defenses we expect'; $('recTitle').textContent = 'Best calls from your playbook';
    mixState = { kind: 'D', rows: defMix().map(r => ({ ...r, on: true })) };
  } else {
    $('mixTitle').textContent = 'Their offense'; $('recTitle').textContent = 'Best defensive calls from your playbook';
    const b = sd?.off?.[downBucket(s.down, s.dist)];
    const pr = b && b.n >= 8 ? b.pass / b.n : passRateAssumed();
    mixState = { kind: 'O', pass: pr, from: b && b.n >= 8 ? `${sd.team} ${sd.year}: ${b.n} plays` : 'assumed', pool: LIBRARY.filter(p => p.side === 'O').map(p => ({ id: p.id, on: true })) };
  }
  renderMix();
}
function scoutLine(sd, s) {
  const bk = downBucket(s.down, s.dist), o = sd.off[bk], d = sd.def[bk], f = a => a && a.n ? `${pct(a.pass / a.n)} pass, ${(a.yds / a.n).toFixed(1)} yd/play, ${pct(a.succ / a.n)} success (${a.n} plays)` : 'no plays';
  return `<p class="scoutline"><b>${esc(sd.team)} ${sd.year}</b> on ${esc(bucketName(bk))}: on offense ${f(o)}; on defense they faced ${f(d)}.</p>`;
}
function renderMix() {
  const m = mixState;
  if (m.kind === 'D') {
    const tot = m.rows.filter(r => r.on).reduce((a, r) => a + r.w, 0) || 1;
    $('mixBox').innerHTML = m.rows.map((r, i) => `<div class="mixrow"><input type="checkbox" data-i="${i}" ${r.on ? 'checked' : ''} aria-label="Include ${esc(libById(r.id).name)}"><span>${esc(libById(r.id).name)}</span><input type="range" min="0" max="60" value="${Math.round(r.w)}" data-w="${i}" aria-label="Weight"><span class="small mute">${r.on ? pct(r.w / tot) : 'off'}</span></div>`).join('') +
      '<p class="note">Assumed coverage mix for this down, distance and field position. Drag to match your opponent.</p>';
  } else {
    $('mixBox').innerHTML = `<div class="mixrow"><span></span><span>Pass rate</span><input type="range" min="0" max="100" value="${Math.round(m.pass * 100)}" id="mixPass" aria-label="Pass rate"><span class="small mute">${pct(m.pass)}</span></div>
      <p class="note">Pass rate ${m.from === 'assumed' ? 'is an assumption for this down and distance; scout the opponent for real numbers' : 'from ' + esc(m.from)}. Their plays are drawn from the scheme library:</p>
      ${m.pool.map((r, i) => `<label class="chk"><input type="checkbox" data-p="${i}" ${r.on ? 'checked' : ''}> ${esc(libById(r.id).name)} <span class="small mute">${libById(r.id).kind}</span></label>`).join('')}`;
  }
}
$('mixBox').addEventListener('input', e => {
  const m = mixState, t = e.target;
  if (t.dataset.w != null) m.rows[+t.dataset.w].w = +t.value;
  if (t.dataset.i != null) m.rows[+t.dataset.i].on = t.checked;
  if (t.id === 'mixPass') m.pass = +t.value / 100;
  if (t.dataset.p != null) m.pool[+t.dataset.p].on = t.checked;
  renderMix();
  const f = document.querySelector(t.dataset.w != null ? `[data-w="${t.dataset.w}"]` : t.id ? '#' + t.id : 'x'); if (f && t.type === 'range') f.focus();
});
$('recB').addEventListener('click', async () => {
  const s = sitObj(), m = mixState, N = 90;
  let mine, opp;
  if (m.kind === 'D') {
    mine = book().plays.filter(p => p.side === 'O'); if (!mine.length) mine = LIBRARY.filter(p => p.side === 'O');
    const tot = m.rows.filter(r => r.on).reduce((a, r) => a + r.w, 0);
    opp = m.rows.filter(r => r.on && r.w > 0).map(r => ({ p: libById(r.id), w: r.w / tot }));
  } else {
    mine = book().plays.filter(p => p.side === 'D'); if (!mine.length) mine = LIBRARY.filter(p => p.side === 'D');
    const pool = m.pool.filter(r => r.on).map(r => libById(r.id)), passes = pool.filter(p => p.kind === 'pass'), runs = pool.filter(p => p.kind !== 'pass');
    opp = [...passes.map(p => ({ p, w: (runs.length ? m.pass : 1) / passes.length })), ...runs.map(p => ({ p, w: (passes.length ? 1 - m.pass : 1) / runs.length }))];
  }
  if (!opp.length) { $('recBox').innerHTML = '<p class="mute">Turn on at least one opposing call.</p>'; return; }
  const rows = [];
  for (const me of mine) {
    $('recBox').innerHTML = `<p class="mute">Simulating ${esc(me.name)} (${rows.length + 1} of ${mine.length})…</p>`;
    await new Promise(r => setTimeout(r, 0));
    const acc = { s: 0, y: 0, conv: 0, risk: 0, expl: 0, sack: 0, int: 0 }; let worst = null;
    for (const { p, w } of opp) {
      const O = m.kind === 'D' ? me : p, D = m.kind === 'D' ? p : me;
      const o = odds(O, D, N, s, 5);
      const sr = o.succ / o.n;
      acc.s += w * sr; acc.y += w * o.avg; acc.conv += w * o.yards.filter(y => y >= s.dist).length / o.n;
      acc.risk += w * (o.sack + o.int) / o.n; acc.expl += w * o.expl / o.n; acc.sack += w * o.sack / o.n; acc.int += w * o.int / o.n;
      if (!worst || (m.kind === 'D' ? sr < worst.s : sr > worst.s)) worst = { s: sr, name: p.name, key: 'l:' + p.id };
    }
    rows.push({ me, ...acc, worst });
  }
  const off = m.kind === 'D';
  rows.sort((a, b) => off ? b.s - a.s : a.s - b.s);
  $('recBox').innerHTML = `<table><thead><tr><th>${off ? 'Play' : 'Call'}</th><th class="n">${off ? 'Success' : 'Success allowed'}</th><th class="n">${off ? 'Yds' : 'Yds allowed'}</th><th class="n">${s.down >= 3 ? 'Converts' : 'Gains ' + s.dist + '+'}</th><th class="n">${off ? 'Sack+INT' : 'Sack / INT'}</th><th>${off ? 'Worst vs' : 'Hurt by'}</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr class="${i === 0 ? 'best' : ''}" data-me="${esc(r.me.id)}" data-lib="${r.me.lib ? 1 : ''}" data-vs="${esc(r.worst.key)}" style="cursor:pointer"><td>${esc(r.me.name)}</td><td class="n"><span class="heat" style="${heat(r.s, off)}">${pct(r.s)}</span></td><td class="n">${r.y.toFixed(1)}</td><td class="n">${pct(r.conv)}</td><td class="n">${off ? pct(r.risk) : pct(r.sack) + ' / ' + pct(r.int)}</td><td class="small">${esc(r.worst.name)}</td></tr>`).join('')}</tbody></table>
    <p class="note">${N} reps per pairing, weighted by the mix on the left. Click a row to watch it against the call that troubles it most.</p>`;
});
$('recBox').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-me]'); if (!tr) return;
  const me = (tr.dataset.lib ? 'l:' : 'b:') + tr.dataset.me;
  if (SIT.poss === 'O') { L.o = me; L.d = tr.dataset.vs; } else { L.d = me; L.o = tr.dataset.vs; }
  L.seed = 1; show('lab'); runRep(); clearOdds();
});
function fillOpp() {
  const c = loadCache(), cur = $('sOpp').value;
  $('sOpp').innerHTML = '<option value="">No scouting data</option>' + Object.keys(c).sort().map(k => `<option value="${esc(k)}">${esc(c[k].team)} ${c[k].year}</option>`).join('');
  $('sOpp').value = c[cur] ? cur : '';
}

// ===================== scouting =====================
let cSide = 'off', cView = null, abort = null;
const nowY = new Date().getFullYear(), defY = new Date().getMonth() >= 7 ? nowY : nowY - 1;
$('cYear').innerHTML = Array.from({ length: defY - 2013 }, (_, i) => defY - i).map(y => `<option>${y}</option>`).join('');
try { $('cKey').value = localStorage.getItem(KEY_STORE) || ''; } catch (e) {}
$('cKey').addEventListener('change', () => { try { const k = $('cKey').value.trim(); if (k) localStorage.setItem(KEY_STORE, k); else localStorage.removeItem(KEY_STORE); } catch (e) {} });
$('cForget').addEventListener('click', () => { $('cKey').value = ''; try { localStorage.removeItem(KEY_STORE); } catch (e) {} flash('cMsg', 'Removed the key from this browser.', true); });
const key = () => $('cKey').value.trim();
// built-in data: every FBS team, built weekly by the site's GitHub Action (no key in the browser)
const BUILT = { index: null, seasons: {} };
async function loadBuilt() {
  try {
    const r = await fetch('data/scout/index.json', { cache: 'no-cache' });
    if (!r.ok) throw 0;
    BUILT.index = await r.json();
    if (!BUILT.index.seasons?.length) throw 0;
    $('bYear').innerHTML = BUILT.index.seasons.map(s => `<option>${s.year}</option>`).join('');
    await builtTeams();
  } catch (e) {
    $('bWrap').hidden = true; $('ownKey').open = true;
    $('bNote').textContent = 'Built-in team data is not available right now. Use your own key below.';
  }
}
async function builtSeason(y) {
  if (!BUILT.seasons[y]) { const r = await fetch(`data/scout/${y}.json`); if (!r.ok) throw new Error('Could not load ' + y + ' data.'); BUILT.seasons[y] = await r.json(); }
  return BUILT.seasons[y];
}
async function builtTeams() {
  const y = $('bYear').value, d = await builtSeason(y), cur = $('bTeam').value;
  const names = Object.keys(d.teams).sort((a, b) => a.localeCompare(b));
  $('bTeam').innerHTML = names.map(n => `<option>${esc(n)}</option>`).join('');
  if (names.includes(cur)) $('bTeam').value = cur;
  $('bNote').textContent = `${names.length} FBS teams in ${y}, from CollegeFootballData.com play-by-play, updated ${d.fetched.slice(0, 10)}.`;
}
$('bYear').addEventListener('change', () => builtTeams().catch(e => flash('cMsg', e.message)));
$('bLoad').addEventListener('click', async () => {
  try {
    const y = +$('bYear').value, team = $('bTeam').value, d = (await builtSeason(y)).teams[team];
    if (!d) return;
    const c = loadCache(), k = `${team}|${y}`;
    c[k] = d;
    const keys = Object.keys(c); while (keys.length > 24) delete c[keys.shift()];
    saveCache(c);
    cView = k; renderScout();
    flash('cMsg', `${team} ${y}: ${d.games} games, ${d.plays} offensive snaps. Pick ${team} as the opponent in Game situation to use it.`, true);
  } catch (e) { flash('cMsg', e.message); }
});
loadBuilt();
$('cTeamsB').addEventListener('click', async () => {
  if (!key()) return flash('cMsg', 'Paste your CollegeFootballData API key first.');
  flash('cMsg', 'Loading FBS teams…', true);
  try { const t = await fbsTeams($('cYear').value, key()); $('cTeams').innerHTML = t.map(n => `<option value="${esc(n)}">`).join(''); flash('cMsg', `${t.length} FBS teams loaded. Start typing a team name.`, true); }
  catch (e) { flash('cMsg', e.message); }
});
$('cLoad').addEventListener('click', async () => {
  const team = $('cTeam').value.trim(), year = +$('cYear').value;
  if (!key()) return flash('cMsg', 'Paste your CollegeFootballData API key first.');
  if (!team) return flash('cMsg', 'Pick a team.');
  abort?.abort(); abort = new AbortController();
  $('cProg').hidden = false; $('cProg').firstElementChild.style.width = '0';
  flash('cMsg', `Scouting ${team} ${year}: reading every week of play-by-play…`, true);
  $('cLoad').disabled = true;
  try {
    const d = await scoutTeam(team, year, key(), f => { $('cProg').firstElementChild.style.width = Math.round(f * 100) + '%'; }, abort.signal);
    const c = loadCache(), k = `${team}|${year}`;
    c[k] = d;
    const keys = Object.keys(c); while (keys.length > 24) delete c[keys.shift()];
    if (!saveCache(c)) flash('cMsg', 'Scouted, but this browser is out of space to keep it.');
    else flash('cMsg', `${team} ${year}: ${d.games} games, ${d.plays} offensive snaps.`, true);
    cView = k; renderScout();
  } catch (e) { if (e.name !== 'AbortError') flash('cMsg', e.message); }
  finally { $('cLoad').disabled = false; $('cProg').hidden = true; }
});
for (const b of document.querySelectorAll('[data-cside]')) b.addEventListener('click', () => { cSide = b.dataset.cside; for (const x of document.querySelectorAll('[data-cside]')) x.setAttribute('aria-pressed', String(x === b)); renderScout(); });
$('cSaved').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const c = loadCache();
  if (b.dataset.rm) { delete c[b.dataset.rm]; saveCache(c); if (cView === b.dataset.rm) cView = null; }
  if (b.dataset.view) cView = b.dataset.view;
  renderScout();
});
function renderScout() {
  const c = loadCache(), keys = Object.keys(c).sort();
  if (!c[cView]) cView = keys[0] || null;
  $('cSaved').innerHTML = keys.map(k => `<div class="saved"><span>${esc(c[k].team)} ${c[k].year} <span class="mute small">${c[k].games} games</span></span><span><button data-view="${esc(k)}">View</button> <button data-rm="${esc(k)}" aria-label="Remove ${esc(c[k].team)} ${c[k].year}">Remove</button></span></div>`).join('') || '<p class="mute small">None yet.</p>';
  const d = c[cView];
  if (!d) { $('cTitle').textContent = 'Tendencies'; return; }
  $('cTitle').textContent = `${d.team} ${d.year} · ${cSide === 'off' ? 'on offense' : 'on defense (what opponents did)'}`;
  const A = d[cSide];
  $('cOut').innerHTML = `<table><thead><tr><th>Situation</th><th class="n">Plays</th><th>Pass / run</th><th class="n">Pass yd</th><th class="n">Run yd</th><th class="n">Success</th><th class="n">Explosive</th></tr></thead><tbody>
    ${BUCKETS.map(([k, n]) => { const a = A[k]; if (!a?.n) return ''; const p = a.pass / a.n; return `<tr><td>${esc(n)}</td><td class="n">${a.n}</td><td><div class="split" title="${pct(p)} pass, ${pct(1 - p)} run"><i class="p" style="width:${p * 100}%"></i><i class="r" style="width:${(1 - p) * 100}%"></i></div><span class="small mute">${pct(p)} pass</span></td><td class="n">${a.pass ? (a.passYds / a.pass).toFixed(1) : '–'}</td><td class="n">${a.run ? (a.runYds / a.run).toFixed(1) : '–'}</td><td class="n"><span class="heat" style="${heat((a.succ / a.n - 0.3) / 0.25, cSide === 'off')}">${pct(a.succ / a.n)}</span></td><td class="n">${pct(a.expl / a.n)}</td></tr>`; }).join('')}</tbody></table>
    <p class="note">Sacks count as passes. Success: 40% of the distance on 1st down, 60% on 2nd, all of it on 3rd and 4th. Explosive: 15+ yard passes and 10+ yard runs. Data from CollegeFootballData.com, fetched ${esc(d.fetched.slice(0, 10))}. Use it in Game situation by picking ${esc(d.team)} as the opponent.</p>`;
}

// ===================== start =====================
load();
renderBooks();
selectPlay(book().plays[0]?.id || null);
renderCards();
L.o = 'b:' + (book().plays.find(p => p.side === 'O')?.id || ''); if (!getPlay(L.o)) L.o = 'l:lib-mesh';
if (EMBED) { L.o = 'l:' + DEMOS[0][0]; L.d = 'l:' + DEMOS[0][1]; show('lab'); }
else show(location.hash === '#lab' ? 'lab' : location.hash === '#library' ? 'lib' : 'book');
requestAnimationFrame(loop);

// catch odds fitted to NFL play-by-play (tools/train); the hand-tuned rule is the fallback
fetch('data/model/completion.json' + new URL(import.meta.url).search).then(r => r.ok ? r.json() : null).then(m => {
  if (!m) return;
  setCompletionModel(m); if (L.O && L.D) runRep();
}).catch(() => {});

// ===================== first-visit tour =====================
// A short walkthrough: each step opens a section and outlines the part it talks about.
const TOUR_KEY = 'gridironlab.toured';
const TOUR = [
  { title: 'Welcome to Gridiron Lab', body: 'Design football plays, borrow famous college schemes, and test them in a simulator before game day. This tour takes about a minute.' },
  { tab: 'book', sel: '#ed', title: 'Draw your plays', body: 'Pick a play on the left. Drag players to set the formation (offense stays behind the blue line of scrimmage, defense in front of it). Select a player to give him a route from the route tree, or switch to Draw route and click out your own.' },
  { tab: 'book', sel: '#insp', title: 'Set up the play', body: 'Name it, mark it as a pass, run or RPO, and put the quarterback\u2019s reads in order. When it\u2019s ready, Simulate in Lab tests it against a defense.' },
  { tab: 'lib', sel: '#cards', title: 'Borrow from the greats', body: 'The Scheme library holds well-known college concepts and coverages. Open one to see how it works, then add it to your playbook or send it straight to the Lab.' },
  { tab: 'lab', sel: '#labCv', title: 'Watch it play out', body: 'Pick an offense and a defense and watch one snap: blockers engage, the quarterback works his reads, the dashed yellow ring shows where the ball will land, and the play ends on a tackle. New rep replays it with different reactions, Whole field shows end zone to end zone, Side by side runs the same snap against several defenses at once, and Run 500 reps gives the odds.' },
  { tab: 'lab', sel: '.gp', title: 'Make a game plan', body: 'The game-plan card runs 2 to 4 calls side by side, 500 reps each: success rate, big plays, pressure, sacks and interceptions. Click any of the worst reps to watch exactly how it went wrong.' },
  { tab: 'sit', sel: '#tab-sit', title: 'Plan for the moment', body: 'Set the down, distance, field position and what you expect the other side to call. Rank calls finds which plays in your playbook work best right then.' },
  { tab: 'scout', sel: '#tab-scout .box', title: 'Scout an opponent', body: 'Load a real college team\u2019s tendencies from play-by-play data: how often they run or pass by down and distance, and how well it works. Use it to set up the Game situation.' },
  { title: 'You\u2019re set', body: 'Start with the Lab if you just want to see it go. You can reopen this tour any time from ? Guide at the top.' }
];
let tourI = -1;
function tourPlace() {
  if (tourI < 0) return;
  const st = TOUR[tourI], dim = $('tourDim'), card = $('tourCard');
  const el = st.sel && document.querySelector(st.sel);
  const r = el && el.getClientRects().length ? el.getBoundingClientRect() : null;
  if (r) {
    const pad = 6, top = Math.max(4, r.top - pad), bot = Math.min(innerHeight - 4, r.bottom + pad);
    Object.assign(dim.style, { left: r.left - pad + 'px', top: top + 'px', width: r.width + pad * 2 + 'px', height: Math.max(0, bot - top) + 'px' });
    dim.classList.remove('none');
  } else { dim.removeAttribute('style'); dim.classList.add('none'); }
  // put the card where it covers least of the outlined part
  const cw = card.offsetWidth, ch = card.offsetHeight, m = 12;
  let left = (innerWidth - cw) / 2, top = (innerHeight - ch) / 2;
  if (r) {
    if (innerWidth - r.right > cw + 2 * m) { left = r.right + m; top = clamp(r.top, m, innerHeight - ch - m); }
    else if (r.left > cw + 2 * m) { left = r.left - cw - m; top = clamp(r.top, m, innerHeight - ch - m); }
    else { left = clamp(r.left + r.width / 2 - cw / 2, m, innerWidth - cw - m); top = innerHeight - r.bottom > ch + 2 * m ? r.bottom + m : innerHeight - ch - m; }
  }
  card.style.left = left + 'px'; card.style.top = top + 'px';
}
function tourGo(i) {
  if (i < 0 || i >= TOUR.length) { tourEnd(); return; }
  tourI = i; const st = TOUR[i];
  if (st.tab) show(st.tab);
  $('tourN').textContent = `${i + 1} of ${TOUR.length}`;
  $('tourT').textContent = st.title; $('tourP').textContent = st.body;
  $('tourBack').hidden = i === 0; $('tourSkip').hidden = i === TOUR.length - 1;
  $('tourNext').textContent = i === 0 ? 'Show me' : i === TOUR.length - 1 ? 'Done' : 'Next';
  $('tourDim').hidden = false; $('tourCard').hidden = false;
  const el = st.sel && document.querySelector(st.sel);
  if (el) el.scrollIntoView({ block: 'nearest' });
  requestAnimationFrame(tourPlace);
  $('tourNext').focus();
}
function tourEnd() {
  tourI = -1; $('tourDim').hidden = true; $('tourCard').hidden = true;
  try { localStorage.setItem(TOUR_KEY, '1'); } catch (e) {}
}
$('tourNext').addEventListener('click', () => tourGo(tourI + 1));
$('tourBack').addEventListener('click', () => tourGo(tourI - 1));
$('tourSkip').addEventListener('click', tourEnd);
$('guideB').addEventListener('click', () => tourGo(0));
addEventListener('resize', tourPlace);
addEventListener('scroll', tourPlace, true);
addEventListener('keydown', e => { if (tourI >= 0 && e.key === 'Escape') tourEnd(); });
let seen = false;
try { seen = !!localStorage.getItem(TOUR_KEY); } catch (e) {}
if (!EMBED && !seen) setTimeout(() => tourGo(0), 400);
