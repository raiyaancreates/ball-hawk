// Drawing: the field, players, routes, defensive assignments. Shared by the editor, the library and the lab.
import { FW, MID, HASH, ZONES, FORMATIONS, OL_POS } from './data.js';

export class View {
  constructor(cv, yMin = -10, yMax = 25) { this.cv = cv; this.c = cv.getContext('2d'); this.yMin = yMin; this.yMax = yMax; this.W = 0; this.H = 0; }
  resize() {
    const b = this.cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    this.cv.width = Math.max(1, Math.round(b.width * dpr)); this.cv.height = Math.max(1, Math.round(b.height * dpr));
    // rot: lay the field on its side, downfield to the right, like a TV broadcast. Everything still draws
    // in field-up coordinates; the canvas transform turns it.
    if (this.rot) { this.W = b.height; this.H = b.width; this.c.setTransform(0, dpr, -dpr, 0, b.width * dpr, 0); }
    else { this.W = b.width; this.H = b.height; this.c.setTransform(dpr, 0, 0, dpr, 0, 0); }
    this.fit();
  }
  fit() {
    const span = this.yMax - this.yMin;
    // fill: the field always spans the full width, and yMax is the top edge of what shows
    this.k = this.fill ? this.W / (FW + 2) : Math.min(this.W / (FW + 2), this.H / span);
    this.ox = (this.W - FW * this.k) / 2;
    this.oy = this.fill ? 0 : (this.H - span * this.k) / 2;
  }
  get span() { return this.H / (this.W / (FW + 2)); } // yards that show top to bottom when filling the width
  X(x) { return this.ox + x * this.k; }
  Y(y) { return this.oy + (this.yMax - y) * this.k; }
  fx(sx) { return (sx - this.ox) / this.k; }
  fy(sy) { return this.yMax - (sy - this.oy) / this.k; }
}

// text that reads upright even when the field is on its side
export function text(v, s, x, y) {
  if (!v.rot) { v.c.fillText(s, x, y); return; }
  const c = v.c; c.save(); c.translate(x, y); c.rotate(-Math.PI / 2); c.fillText(s, 0, 0); c.restore();
}
export function drawField(v, o = {}) {
  const c = v.c, k = v.k;
  c.fillStyle = '#0b0f0c'; c.fillRect(0, 0, v.W, v.H);
  const x0 = v.X(0), x1 = v.X(FW);
  const ylo = Math.floor(v.fy(v.H)) - 1, yhi = Math.ceil(v.fy(0)) + 1;
  // turf stripes every 5 yards from the line of scrimmage
  for (let y = Math.floor(ylo / 5) * 5; y < yhi; y += 5) {
    c.fillStyle = (Math.floor(y / 5) % 2 === 0) ? '#1c5633' : '#1a5030';
    c.fillRect(x0, v.Y(y + 5), x1 - x0, 5 * k + 1);
  }
  // end zones and goal lines (ytg: yards to the far goal line), and the dark beyond the end lines
  if (o.ytg != null) {
    const own = o.ytg - 100;
    c.fillStyle = 'rgba(76,184,255,.14)'; c.fillRect(x0, v.Y(o.ytg + 10), x1 - x0, 10 * k);
    c.fillStyle = 'rgba(229,72,77,.12)'; c.fillRect(x0, v.Y(own), x1 - x0, 10 * k);
    c.fillStyle = '#0b0f0c'; c.fillRect(0, 0, v.W, Math.max(0, v.Y(o.ytg + 10))); c.fillRect(0, v.Y(own - 10), v.W, v.H);
    c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = 3;
    for (const g of [o.ytg, own]) { c.beginPath(); c.moveTo(x0, v.Y(g)); c.lineTo(x1, v.Y(g)); c.stroke(); }
  }
  c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1;
  for (let y = ylo; y <= yhi; y++) {
    if (o.ytg != null && (y > o.ytg || y < o.ytg - 100)) continue;
    const sy = v.Y(y);
    if (y % 5 === 0) { c.globalAlpha = 0.8; c.beginPath(); c.moveTo(x0, sy); c.lineTo(x1, sy); c.stroke(); c.globalAlpha = 1; }
    else for (const hx of [0.6, HASH[0], HASH[1], FW - 0.6]) { c.beginPath(); c.moveTo(v.X(hx - 0.4), sy); c.lineTo(v.X(hx + 0.4), sy); c.stroke(); }
  }
  // yard numbers every 10, counted from the nearer goal line, as painted on a real field
  if (o.ytg != null) {
    const fs = Math.max(9, Math.round(k * 1.6));
    c.font = `800 ${fs}px Inter, 'Segoe UI', system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = 'rgba(255,255,255,.32)';
    for (let n = 10; n <= 90; n += 10) {
      const y = o.ytg - 100 + n; // n yards from our own goal line
      if (y < ylo - 2 || y > yhi + 2) continue;
      const lab = String(n <= 50 ? n : 100 - n);
      text(v, lab, v.X(9), v.Y(y)); text(v, lab, v.X(FW - 9), v.Y(y));
    }
  }
  c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x0, 0); c.lineTo(x0, v.H); c.moveTo(x1, 0); c.lineTo(x1, v.H); c.stroke();
  if (o.los !== false) { c.strokeStyle = '#4cb8ff'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x0, v.Y(0)); c.lineTo(x1, v.Y(0)); c.stroke(); }
  if (o.first && (o.ytg == null || o.first < o.ytg)) { c.strokeStyle = '#f5d33a'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x0, v.Y(o.first)); c.lineTo(x1, v.Y(o.first)); c.stroke(); }
}

function arrowHead(c, ax, ay, bx, by, s) {
  const an = Math.atan2(by - ay, bx - ax);
  c.beginPath(); c.moveTo(bx, by); c.lineTo(bx - s * Math.cos(an - 0.45), by - s * Math.sin(an - 0.45));
  c.moveTo(bx, by); c.lineTo(bx - s * Math.cos(an + 0.45), by - s * Math.sin(an + 0.45)); c.stroke();
}
export function drawRoute(v, from, route, o = {}) {
  if (!route?.pts?.length) return;
  const c = v.c, pts = [[from.x, from.y], ...route.pts].map(([x, y]) => [v.X(x), v.Y(y)]);
  c.save();
  c.globalAlpha = o.alpha ?? 0.9; c.strokeStyle = o.color || '#f4f6f2'; c.lineWidth = o.w || 2; c.lineJoin = 'round';
  if (route.dashed || o.dashed) c.setLineDash([6, 5]);
  c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke();
  c.setLineDash([]);
  const b = pts[pts.length - 1], a = pts[pts.length - 2], s = Math.max(5, v.k * 0.7);
  if (route.end === 'block') { const an = Math.atan2(b[1] - a[1], b[0] - a[0]); c.beginPath(); c.moveTo(b[0] - Math.sin(an) * s, b[1] + Math.cos(an) * s); c.lineTo(b[0] + Math.sin(an) * s, b[1] - Math.cos(an) * s); c.stroke(); }
  else if (route.end === 'arrow') arrowHead(c, a[0], a[1], b[0], b[1], s);
  else { c.fillStyle = c.strokeStyle; c.beginPath(); c.arc(b[0], b[1], 2.5, 0, 7); c.fill(); }
  c.restore();
}
export function drawPlayer(v, x, y, label, side, o = {}) {
  const c = v.c, r = Math.max(7, v.k * 0.85), sx = v.X(x), sy = v.Y(y);
  if (o.sel) { c.strokeStyle = '#4cb8ff'; c.lineWidth = 3; c.beginPath(); c.arc(sx, sy, r + 5, 0, 7); c.stroke(); }
  if (o.ring) { c.strokeStyle = o.ring; c.lineWidth = 2.5; c.beginPath(); c.arc(sx, sy, r + 3.5, 0, 7); c.stroke(); }
  c.globalAlpha = o.alpha ?? 1;
  c.fillStyle = side === 'O' ? '#f4f6f2' : '#e5484d';
  c.strokeStyle = side === 'O' ? '#0b0f0c' : '#5c0f12'; c.lineWidth = 1.5;
  c.beginPath(); c.arc(sx, sy, r, 0, 7); c.fill(); c.stroke();
  if (label) {
    let fs = Math.round(r * 0.95);
    c.font = `700 ${fs}px Inter, 'Segoe UI', system-ui, sans-serif`;
    while (fs > 7 && c.measureText(label).width > r * 1.75) { fs--; c.font = `700 ${fs}px Inter, 'Segoe UI', system-ui, sans-serif`; }
    c.fillStyle = side === 'O' ? '#0b0f0c' : '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; text(v, label, sx, sy + 0.5);
  }
  c.globalAlpha = 1;
  if (o.ball) { c.fillStyle = '#9a5a2e'; c.strokeStyle = '#fff'; c.lineWidth = 1; c.beginPath(); c.ellipse(sx + r * 0.8, sy - r * 0.8, r * 0.5, r * 0.32, -0.6, 0, 7); c.fill(); c.stroke(); }
}
export function zoneAt(z, shift = 0) { const Z = ZONES[z]; return Z && { ...Z, x: Z.x + shift }; }
export function drawZone(v, Z, o = {}) {
  const c = v.c, col = Z.deep ? '76,184,255' : '245,184,74';
  c.save(); c.fillStyle = `rgba(${col},${o.fill ?? 0.16})`; c.strokeStyle = `rgba(${col},${o.stroke ?? 0.6})`; c.lineWidth = 1.5;
  c.beginPath(); c.ellipse(v.X(Z.x), v.Y(Z.y), Z.r * v.k, Z.r * 0.62 * v.k, 0, 0, 7); c.fill(); c.stroke(); c.restore();
}
// Default offense to draw defensive calls against.
let VS = null;
export function vsOffense() { return VS || (VS = { players: FORMATIONS['Gun 2x2']().map((p, i) => ({ id: 'v' + i, ...p })) }); }
export function manTargets(dPlay, oPlay) {
  const elig = oPlay.players.filter(p => !OL_POS.has(p.pos) && p.pos !== 'QB');
  const backs = elig.filter(p => p.y <= -3.5 || p.pos === 'RB' || p.pos === 'FB');
  const rest = elig.filter(p => !backs.includes(p));
  const lab = { B: backs[0] };
  rest.filter(p => p.x < MID).sort((a, b) => a.x - b.x).forEach((p, i) => lab['L' + (i + 1)] = p);
  rest.filter(p => p.x >= MID).sort((a, b) => b.x - a.x).forEach((p, i) => lab['R' + (i + 1)] = p);
  return lab;
}
// A whole play as a static diagram.
export function drawPlay(v, play, o = {}) {
  drawField(v, o.field || {});
  if (play.side === 'D') {
    const vs = o.vs || vsOffense(), lab = manTargets(play, vs), c = v.c;
    for (const p of play.players) if (p.as?.t === 'zone') drawZone(v, zoneAt(p.as.z), { fill: 0.12, stroke: 0.5 });
    for (const p of vs.players) drawPlayer(v, p.x, p.y, p.pos, 'O', { alpha: 0.35 });
    for (const p of play.players) {
      const a = p.as || {}, sel = o.sel === p.id;
      c.save(); c.lineWidth = sel ? 2.5 : 1.6;
      if (a.t === 'zone') { const Z = zoneAt(a.z); c.strokeStyle = Z.deep ? '#4cb8ff' : '#f5b84a'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(v.X(p.x), v.Y(p.y)); c.lineTo(v.X(Z.x), v.Y(Z.y)); c.stroke(); }
      else if (a.t === 'man') { const tg = lab[a.m]; if (tg) { c.strokeStyle = '#ff8a8a'; c.setLineDash([2, 4]); c.beginPath(); c.moveTo(v.X(p.x), v.Y(p.y)); c.lineTo(v.X(tg.x), v.Y(tg.y)); c.stroke(); } }
      else if (a.t === 'rush') { c.strokeStyle = '#ff6b6b'; c.beginPath(); const ax = v.X(p.x), ay = v.Y(p.y), bx = v.X(p.x + (MID - p.x) * 0.35), by = v.Y(-3.5); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke(); arrowHead(c, ax, ay, bx, by, 6); }
      else if (a.t === 'spy') { c.strokeStyle = '#c9a0ff'; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(v.X(p.x), v.Y(p.y)); c.lineTo(v.X(MID), v.Y(5)); c.stroke(); }
      c.restore();
    }
    for (const p of play.players) drawPlayer(v, p.x, p.y, p.pos, 'D', { sel: o.sel === p.id });
    return;
  }
  for (const p of play.players) if (p.route) drawRoute(v, p, p.route, { color: p.id === play.carrier ? '#f5d33a' : '#f4f6f2', alpha: o.sel && o.sel !== p.id ? 0.45 : 0.9, w: o.sel === p.id ? 3 : 2 });
  play.reads?.forEach((id, i) => {
    const p = play.players.find(q => q.id === id); if (!p) return;
    const end = p.route?.pts?.length ? p.route.pts[p.route.pts.length - 1] : [p.x, p.y], c = v.c, sx = v.X(end[0]), sy = v.Y(end[1]) - 12;
    c.fillStyle = '#4cb8ff'; c.beginPath(); c.arc(sx, sy, 8, 0, 7); c.fill();
    c.fillStyle = '#04121d'; c.font = '700 10px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(i + 1, sx, sy + 0.5);
  });
  for (const p of play.players) drawPlayer(v, p.x, p.y, p.pos, 'O', { sel: o.sel === p.id, ball: p.pos === 'C' && !o.noBall });
}
