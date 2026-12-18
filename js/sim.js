// The simulation engine: one offensive play against one defensive call.
// It is a model built from simple, stated rules (speeds, reaction times, reads, blocking),
// not a prediction trained on game data. Distances in yards, time in seconds.
import { FW, MID, ZONES, OL_POS } from './data.js';

export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = R => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const expo = (R, m) => -Math.log(1 - R()) * m;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const sig = x => 1 / (1 + Math.exp(-x));
const logit = p => Math.log(p / (1 - p));

// Data-calibrated catch odds (data/model/completion.json, trained by tools/train/completion.py on NFL
// play-by-play). The model gives the chance a throw at this depth, side and pressure is caught; the rep's
// own separation and accuracy move it up or down, around offsets fitted so the simulator's completion
// rates by depth match the model's (tools/train/fit-sim.mjs). Without a model, the hand-tuned rule is used.
let CM = null;
export const CATCH = { SEP: 0.6, MISS: 1.0, BINS: [0, 5, 10, 15, 20, 30] };
export function setCompletionModel(m) { CM = m && m.grid ? m : null; }
export const completionModel = () => CM;
export const depthBin = air => { let b = 0; for (const e of CATCH.BINS) if (air >= e) b++; return b; };
export function modelBase(air, outside, pressured, m = CM) {
  const a = Math.max(m.air_min, Math.min(m.air_max, air)), i = Math.floor(a) - m.air_min, f = a - Math.floor(a);
  const row = k => { const r0 = m.grid[i][k], r1 = (m.grid[i + 1] || m.grid[i])[k]; return r0 + (r1 - r0) * f; };
  const c = outside ? 2 : 0;
  // the simulator's "pressured" is a hurry, broader than the data's QB hit: count it as half a hit
  return pressured ? (row(c) + row(c + 1)) / 2 : row(c);
}
function modelCatch(air, outside, pressured, sep, miss) {
  const off = CM.sim_offsets?.[depthBin(air)]?.[pressured ? 1 : 0] ?? -CATCH.SEP * 2;
  return sig(logit(modelBase(air, outside, pressured)) + CATCH.SEP * Math.min(sep, 6) - CATCH.MISS * miss + off);
}

const O_SPEED = { X: 7.6, Z: 7.6, H: 7.4, Y: 7.0, F: 7.0, RB: 7.3, FB: 6.5, QB: 6.3 };
const D_SPEED = { C: 7.5, NB: 7.4, S: 7.3, FS: 7.3, SS: 7.2, W: 6.9, M: 6.8, I: 6.7, B: 6.9, O: 6.6, E: 6.3, T: 5.6, N: 5.5 };

function mkPath(pts) {
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, L, len: L[L.length - 1] };
}
function along(path, s) {
  const { pts, L } = path;
  if (s <= 0) return { x: pts[0][0], y: pts[0][1], i: 0 };
  if (s >= path.len) return { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1], i: pts.length - 1 };
  let i = 1;
  while (L[i] < s) i++;
  const f = (s - L[i - 1]) / ((L[i] - L[i - 1]) || 1);
  return { x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, y: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f, i };
}
function step(a, tx, ty, v, dt) {
  const dx = tx - a.x, dy = ty - a.y, d = Math.hypot(dx, dy), m = v * dt;
  const ox = a.x, oy = a.y;
  if (d <= m) { a.x = tx; a.y = ty; } else { a.x += dx / d * m; a.y += dy / d * m; }
  a.x = clamp(a.x, 0.3, FW - 0.3);
  a.vx = (a.x - ox) / dt; a.vy = (a.y - oy) / dt;
}

export function successOf(yards, sit) {
  const need = sit.down === 1 ? 0.4 : sit.down === 2 ? 0.6 : 1;
  return yards >= need * sit.dist || yards >= sit.ytg;
}

// Resolve every defender's man assignment to an offensive player.
function resolveMan(D, elig, ballX) {
  const backs = elig.filter(e => e.back);
  const left = elig.filter(e => !e.back && e.x < ballX).sort((a, b) => a.x - b.x);
  const right = elig.filter(e => !e.back && e.x >= ballX).sort((a, b) => b.x - a.x);
  const lab = { B: backs[0], B2: backs[1] };
  left.forEach((e, i) => lab['L' + (i + 1)] = e);
  right.forEach((e, i) => lab['R' + (i + 1)] = e);
  const claimed = new Set(), later = [];
  for (const d of D) if (d.as.t === 'man') {
    const e = lab[d.as.m];
    if (e && !claimed.has(e)) { d.man = e; claimed.add(e); } else later.push(d);
  }
  for (const d of later) {
    let best = null, bd = 1e9;
    for (const e of elig) if (!claimed.has(e)) { const k = dist(d, e); if (k < bd) { bd = k; best = e; } }
    if (best) { d.man = best; claimed.add(best); } else d.as = { t: 'zone', z: 'robber' };
  }
}

export function simulate(O, D0, opt = {}) {
  const R = opt.rng || rng(opt.seed || 1), rec = !!opt.record, sit = opt.sit || { down: 1, dist: 10, ytg: 75 };
  const V = opt.vary ?? 1, dt = 0.05;
  const ballP = O.players.find(p => p.pos === 'C') || { x: MID };
  const ballX = ballP.x, shift = ballX - MID;
  const off = O.players.map(p => {
    const role = OL_POS.has(p.pos) ? 'ol' : p.pos === 'QB' ? 'qb' : p.route?.end === 'block' ? 'blk' : 'elig';
    const a = { p, pos: p.pos, x: p.x, y: p.y, vx: 0, vy: 0, role, s: 0, vel: 0, hist: [] };
    a.speed = (role === 'ol' ? 4.2 : O_SPEED[p.pos] || 7) * (1 + gauss(R) * 0.035 * V);
    a.back = p.y <= -3.5 || p.pos === 'RB' || p.pos === 'FB';
    if (p.route?.pts?.length) {
      a.path = mkPath([[p.x, p.y], ...p.route.pts]);
      a.end = p.route.end;
      a.brk = Math.min(14, a.path.len * 0.6); // how far down the route before the QB looks at him
      // keep running past the end of an arrow route, in the direction of its last leg (not when it comes back toward the line)
      if (a.end === 'arrow') {
        const n = a.path.pts.length, A = a.path.pts[n - 2], Bp = a.path.pts[n - 1], dx = Bp[0] - A[0], dy = Bp[1] - A[1], l = Math.hypot(dx, dy) || 1;
        if (dy > -0.3) { const ext = 25, ex = clamp(Bp[0] + dx / l * ext, 1, FW - 1), ey = Bp[1] + dy / l * ext; a.path = mkPath([...a.path.pts, [ex, ey]]); }
      }
    }
    return a;
  });
  const def = D0.players.map(p => ({ p, pos: p.pos, x: p.x, y: p.y, vx: 0, vy: 0, as: { ...p.as }, speed: (D_SPEED[p.pos] || 6.8) * (1 + gauss(R) * 0.035 * V), react: 0.2 + Math.abs(gauss(R)) * 0.08 * V + 0.04 }));
  const qb = off.find(a => a.role === 'qb');
  const elig = off.filter(a => a.role === 'elig' && a !== qb);
  resolveMan(def, elig, ballX);
  const rushers = def.filter(d => d.as.t === 'rush');
  const fit = d => {
    if (d.y > 7.5 || Math.abs(d.x - ballX) > 7) return d.as.t === 'zone' && d.as.z === 'robber' ? 0.5 : 0;
    if (d.as.t === 'rush' || d.as.t === 'spy') return 1;
    if (d.as.t === 'man') return d.man?.back ? 1 : 0.4;
    const Z = ZONES[d.as.z];
    return !Z || Z.deep ? 0.3 : Math.abs(Z.x - MID) < 9 ? 1 : 0.6;
  };
  const box = Math.round(def.reduce((s, d) => s + fit(d), 0) * 10) / 10;
  const runBlockers = off.filter(a => (a.role === 'ol' || a.role === 'blk') && a.y > -3 && Math.abs(a.x - ballX) <= 8).length;
  const deepCount = def.filter(d => (d.as.t === 'zone' && ZONES[d.as.z]?.deep)).length;

  let kind = O.kind, decision = '';
  const carrier = off.find(a => a.p.id === O.carrier) || off.find(a => a.pos === 'RB') || qb;
  if (kind === 'rpo') {
    const adv = runBlockers + 1 - box, r = elig.find(e => e.p.id === O.reads?.[0]);
    let numbers = false, mine = 0, theirs = 0;
    if (r) {
      const side = Math.sign(r.x - ballX) || 1, edge = x => (x - ballX) * side > 6;
      mine = off.filter(a => a !== qb && !OL_POS.has(a.pos) && !a.back && edge(a.x)).length;
      theirs = def.filter(d => edge(d.x) && d.y < 12 && !(d.as.t === 'zone' && ZONES[d.as.z]?.deep)).length;
      numbers = mine >= theirs;
    }
    const B = Math.round(box);
    if (adv < 0 && numbers) { kind = 'pass'; decision = `${B} run defenders for ${runBlockers} blockers, and ${mine} on ${theirs} outside: threw it.`; }
    else { kind = 'run'; decision = r ? `${B} run defenders for ${runBlockers} blockers, ${mine} on ${theirs} outside: handed it off.` : `Handed it off.`; }
  }
  const frames = [];
  const res = { kind, decision, events: [] };
  const ev = (t, text) => { if (done < 0) res.events.push({ t, text }); };
  let t = 0, done = -1, ball = null, holder = null, phase = 'snap';

  // ---------- run setup ----------
  let runY = 0;
  if (kind === 'run') {
    const adv = runBlockers - box + (carrier === qb ? 1 : 0);
    const heavyRush = rushers.length >= 6 ? 0.05 : 0;
    let y = 4.1 + 1.25 * adv + gauss(R) * 2.6 * V;
    if (R() < clamp(0.08 - 0.03 * adv + heavyRush, 0.03, 0.25)) y = -(0.5 + R() * 3);
    else if (R() < clamp(0.07 + 0.025 * adv + (deepCount < 2 ? 0.015 : 0), 0.02, 0.2)) y += 7 + expo(R, 11);
    runY = Math.round(clamp(y, -5, sit.ytg));
    res.box = box; res.blockers = runBlockers;
  }

  // ---------- pass setup ----------
  const reads = (O.reads?.length ? O.reads.map(id => elig.find(e => e.p.id === id)).filter(Boolean) : []);
  if (!reads.length) reads.push(...elig);
  const firstDepth = reads[0]?.path ? Math.max(...reads[0].path.pts.slice(0, -1).map(q => q[1] - reads[0].p.y)) : 10;
  const under = qb && qb.p.y > -3;
  const quick = O.kind === 'rpo' || firstDepth <= 7;
  const t0 = kind === 'pass' && O.kind === 'rpo' ? 0.55 : quick ? (under ? 1.15 : 0.95) : (under ? 1.75 : 1.45);
  const dropY = under ? (quick ? -4 : -7.5) : (quick ? -5.8 : -7);
  let hot = false;
  // pass protection: each blocker takes the nearest rusher; the rest come free
  if (kind === 'pass') {
    const blockers = off.filter(a => a.role === 'ol' || a.role === 'blk');
    const free = new Set(rushers), pairs = [];
    for (const b of blockers) for (const r of rushers) { const k = dist(b, r); if (k < 10) pairs.push([k, b, r]); }
    pairs.sort((a, c) => a[0] - c[0]);
    for (const [, b, best] of pairs) {
      if (b.on || !free.has(best)) continue;
      { free.delete(best); best.blocker = b; b.on = best; best.win = (best.pos === 'E' || best.pos === 'O' ? 2.75 : best.pos === 'T' || best.pos === 'N' ? 3.15 : 2.95) + gauss(R) * 0.8 * V; }
    }
    res.rushers = rushers.length; res.protectors = blockers.length; res.free = free.size;
    hot = free.size > 0;
  }

  const cover = def.filter(d => d.as.t !== 'rush');
  const aimFor = pick => {
    let ax = pick.x, ay = pick.y, T = 0;
    for (let k = 0; k < 8; k++) {
      const D = Math.hypot(ax - qb.x, ay - qb.y); T = 0.12 + D / (D > 25 ? 21 : 24);
      const q = pick.path ? along(pick.path, pick.s + Math.max(pick.vel, 4) * T) : { x: pick.x, y: pick.y };
      ax = clamp(q.x, 1, FW - 1); ay = q.y;
    }
    let w = 1e9;
    for (const d of cover) w = Math.min(w, Math.hypot(d.x - ax, d.y - ay) - d.speed * 0.95 * Math.max(0, T - 0.32));
    return { ax, ay, T, w };
  };
  const sepOf = e => { let m = 1e9; for (const d of cover) { const k = dist(d, e); if (k < m) m = k; } return m; };
  let readIdx = 0, target = null, throwT = 0, land = null, arrive = 0, catchY = 0, yac = 0, pressured = false;

  for (; t <= 8; t += dt) {
    // ----- offense -----
    for (const a of off) {
      a.hist.push([a.x, a.y]);
      if (a === holder && phase === 'yac') { step(a, a.x, a.y + 5, a.speed, dt); continue; }
      if (a === target && phase === 'air') { step(a, land.x, land.y, a.speed, dt); continue; }
      if (a === qb && kind === 'pass' && phase !== 'yac') {
        if (a.path) { a.s += 5 * dt; const q = along(a.path, a.s); step(a, q.x, q.y, 6, dt); }
        else if (phase === 'snap') step(a, a.x, dropY, under ? 6.5 : 3.5, dt);
        continue;
      }
      if (kind === 'run' && a === carrier) {
        if (t < 0.45 && a !== qb) continue; // mesh point
        if (a.s < a.path?.len) { a.vel = Math.min(a.speed, a.vel + 10 * dt); a.s += a.vel * dt; const q = along(a.path, a.s); step(a, q.x, q.y, a.speed * 1.2, dt); }
        else step(a, a.x, a.y + 5, a.speed, dt);
        continue;
      }
      if (a.on && kind === 'pass') { // engaged pass blocker sits between his rusher and the quarterback
        const r = a.on;
        if (!r.won) { const dx = qb.x - r.x, dy = qb.y - r.y, l = Math.hypot(dx, dy) || 1; step(a, r.x + dx / l * 0.9, r.y + dy / l * 0.9, 6, dt); }
        continue;
      }
      if (!a.path) continue;
      if (a.role === 'ol' && kind === 'pass' && !a.on) { step(a, a.x, Math.max(a.p.y - 1.5, a.y - 1), 3, dt); continue; }
      const prev = along(a.path, a.s).i;
      a.vel = Math.min(a.speed, a.vel + 11 * dt);
      a.s = Math.min(a.path.len, a.s + a.vel * dt);
      const q = along(a.path, a.s);
      if (q.i !== prev && q.i > 1 && q.i < a.path.pts.length - 1) {
        // cut: sharp breaks cost speed, which is where separation comes from
        const P = a.path.pts, i = q.i - 1, u = [P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]], w = [P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]];
        const ang = Math.acos(clamp((u[0] * w[0] + u[1] * w[1]) / ((Math.hypot(...u) * Math.hypot(...w)) || 1), -1, 1));
        if (ang > 0.6) a.vel *= clamp(1 - ang / 3.2, 0.35, 0.9);
      }
      step(a, q.x, q.y, a.speed * 1.3, dt);
      if (a.end === 'block' && a.s >= a.path.len) a.vel = 0;
    }
    // ----- defense -----
    const ballSpot = phase === 'air' ? land : holder ? holder : kind === 'run' && t >= 0.45 ? carrier : qb;
    for (const d of def) {
      if (t < d.react) continue;
      // after the throw, defenders near the landing spot or covering the target break on the ball
      if (phase === 'air' && t > throwT + 0.32 && (d.man === target || dist(d, land) < 9)) { step(d, land.x, land.y, d.speed * 0.95, dt); continue; }
      if (phase === 'yac' || (kind === 'run' && (t > 0.9 || d.as.t === 'rush'))) {
        const c = phase === 'yac' ? holder : carrier;
        if (kind === 'run' && d.as.t !== 'rush' && ZONES[d.as.z]?.deep && c.y < 3) { step(d, d.x, d.y - 0.3, 2, dt); continue; }
        const lead = 0.35 * dist(d, c) / d.speed;
        const blocked = kind === 'run' && d.y < 3 && t < 1.3 + (d.p.id.charCodeAt(1) % 5) * 0.15 && Math.abs(d.x - ballX) < 6;
        step(d, c.x + (c.vx || 0) * lead, c.y + (c.vy || 0) * lead, d.speed * (blocked ? 0.25 : 1), dt);
        continue;
      }
      if (d.as.t === 'rush') {
        if (d.blocker && !d.won) { if (t > d.win) { d.won = true; ev(t, `${d.pos} beats his block`); } else { step(d, qb.x, qb.y, 0.4, dt); continue; } }
        step(d, qb.x, qb.y, d.blocker ? 6 : Math.min(d.speed, 6.6), dt);
        continue;
      }
      if (d.as.t === 'spy') { step(d, qb.x, 5, d.speed, dt); continue; }
      if (d.as.t === 'man' && d.man) {
        const h = d.man.hist, k = Math.max(0, h.length - 1 - Math.round(d.react * 0.7 / dt));
        const [hx, hy] = h[k] || [d.man.x, d.man.y], side = Math.sign(ballX - hx) || 1;
        // traffic: a man defender who runs into another receiver gets picked and loses a step
        const picked = elig.some(e => e !== d.man && Math.abs(e.x - d.x) < 1.2 && Math.abs(e.y - d.y) < 1.2);
        if (picked && !d.picked) { d.picked = t; ev(t, `${d.pos} picked by traffic`); }
        step(d, hx + side * 0.6, hy + 0.7, d.speed * (picked || (d.picked && t - d.picked < 0.35) ? 0.3 : 1), dt);
        continue;
      }
      const Z = ZONES[d.as.z] || ZONES.robber, lx = Z.x + shift, ly = Z.y;
      let tx = lx, ty = ly;
      if (Z.deep) {
        let thr = null;
        for (const e of elig) if (e.y > ly - 9 && Math.abs(e.x - lx) < Z.r && (!thr || e.y > thr.y)) thr = e;
        if (thr) { tx = lx + 0.7 * (thr.x - lx); ty = Math.max(ly - 3, thr.y + 2.5); }
      } else {
        let thr = null, bd = Z.r * 1.35;
        for (const e of elig) { const k = Math.hypot(e.x - lx, e.y - ly); if (k < bd) { bd = k; thr = e; } }
        if (thr) { tx = lx + 0.7 * (thr.x - lx); ty = Math.min(ly + 3, ly + 0.7 * (thr.y - ly)); }
      }
      const back = d.y < ty && t < 1.2;
      step(d, tx, ty, d.speed * (back ? 0.82 : 0.95), dt);
    }

    // ----- events -----
    if (kind === 'pass' && phase === 'snap') {
      const near = Math.min(...rushers.map(r => (r.blocker && !r.won) ? 1e9 : dist(r, qb)));
      if (near < 3 && !pressured) { pressured = true; ev(t, 'Pressure'); }
      if (near < 1) {
        if (R() < 0.78) { phase = 'over'; res.outcome = 'sack'; res.yards = Math.round(qb.y); res.text = `Sacked for ${-Math.round(qb.y)} yd`; ev(t, 'Sack'); done = t; }
        else { phase = 'over'; res.outcome = 'incomplete'; res.yards = 0; res.text = 'Throwaway under pressure'; ev(t, 'Thrown away'); done = t; }
      } else if (t >= t0) {
        const need = pressured ? 0.6 : 1.1;
        let pick = null, aim = null;
        if (hot && t < t0 + 0.2) {
          // a free rusher: throw hot to whoever will be open soonest
          let bw = 0.4;
          for (const e of elig) { if (e.s < 2.5) continue; const A = aimFor(e); if (A.w > bw) { bw = A.w; pick = e; aim = A; } }
          if (pick) ev(t, 'Hot throw');
        }
        if (!pick && readIdx < reads.length) {
          const r = reads[readIdx];
          if (r.s >= (r.brk || 0)) { const A = aimFor(r); if (A.w >= need) { pick = r; aim = A; } }
          if (r.s >= (r.brk || 0) && r.readAt == null) r.readAt = t;
          if (!pick && r.readAt != null && t >= Math.max(t0 + 0.45 * (readIdx + 1), r.readAt + 0.4)) readIdx++;
          else if (!pick && r.readAt == null && t > 3.4) readIdx++;
        } else if (!pick) {
          let bw = pressured ? 0.2 : 0.7;
          for (const e of elig) { const A = aimFor(e); if (A.w > bw) { bw = A.w; pick = e; aim = A; } }
          if (!pick && (t > 4.3 || (pressured && t > 3.2))) { phase = 'over'; res.outcome = 'incomplete'; res.yards = 0; res.text = 'Nobody open: thrown away'; ev(t, 'Thrown away'); done = t; }
        }
        if (pick) {
          target = pick; throwT = t; phase = 'air'; pick.tv = [pick.vx || 0, pick.vy || 0];
          const { ax, ay, T } = aim;
          const air = Math.hypot(ax - qb.x, ay - qb.y), e = (0.3 + 0.016 * air + (pressured ? 0.45 : 0)) * V;
          land = { x: clamp(ax + gauss(R) * e, 0.5, FW - 0.5), y: ay + gauss(R) * e };
          arrive = t + T; ball = { from: { x: qb.x, y: qb.y }, t0: t, T };
          res.target = pick.pos; res.sepAtThrow = +sepOf(pick).toFixed(1); res.throwT = +t.toFixed(2); res.readNo = reads.indexOf(pick) + 1;
          ev(t, `Throws to ${pick.pos} (${res.sepAtThrow} yd open)`);
        }
      }
    } else if (phase === 'air' && t >= arrive) {
      const dr = dist(target, land);
      let dd = 1e9, dfd = null;
      for (const d of cover) { const k = dist(d, land); if (k < dd) { dd = k; dfd = d; } }
      res.sepAtCatch = +dd.toFixed(1);
      // a defender trailing the receiver contests less than one in front of him
      const [tvx, tvy] = target.tv, vl = Math.hypot(tvx, tvy);
      const trailing = dfd && vl > 1 && ((dfd.x - land.x) * tvx + (dfd.y - land.y) * tvy) / vl < -0.2;
      if (trailing) dd += 0.9; res.airYds = Math.round(land.y);
      ball = null;
      const outside = Math.abs(land.x - MID) > 9.5;
      res.outside = outside; res.pressuredAtThrow = pressured;
      const pCatch = CM ? modelCatch(land.y, outside, pressured, dd, dr) : 0.93 * sig((dd - 0.75) * 2.6) * (1 - 0.2 * dr / 1.3);
      if (dr > (CM ? 2 : 1.3)) { phase = 'over'; res.outcome = 'incomplete'; res.yards = 0; res.text = `Incomplete to ${target.pos}: off target`; ev(t, 'Incomplete'); done = t; }
      else if (dd < dr + 0.4 && R() < (dd < 1 ? 0.1 * (1 - dd) + (pressured ? 0.03 : 0) : 0.003)) { phase = 'over'; res.outcome = 'int'; res.yards = 0; res.text = `Intercepted by ${dfd.pos}`; ev(t, 'Interception'); done = t; }
      else if (R() < pCatch) {
        phase = 'yac'; holder = target; catchY = land.y; holder.x = land.x; holder.y = land.y;
        let n = 1e9, over = false;
        for (const d of def) { n = Math.min(n, dist(d, land)); if (d.y > land.y + 2 && Math.abs(d.x - land.x) < 12) over = true; }
        res.openBy = +n.toFixed(1);
        yac = Math.max(0, n + (trailing ? 2 : 0) - 1) * 1.25 + expo(R, 1.4);
        if (!over && n > 3.5 && R() < 0.55) yac += expo(R, 18);
        yac = Math.min(yac, sit.ytg - catchY);
        ev(t, `Caught by ${target.pos}`);
      } else if (dd < 2.5) { phase = 'over'; res.outcome = 'incomplete'; res.yards = 0; res.text = `Broken up, intended for ${target.pos}`; ev(t, 'Pass broken up'); done = t; }
      else { phase = 'over'; res.outcome = 'incomplete'; res.yards = 0; res.text = `Incomplete to ${target.pos}: dropped`; ev(t, 'Dropped'); done = t; }
    } else if (phase === 'yac' && holder.y >= catchY + yac - 0.05) {
      phase = 'over'; done = t; res.outcome = 'complete'; res.yac = Math.round(yac); res.yards = Math.round(catchY + yac);
      res.text = `Complete to ${holder.pos} for ${res.yards} yd` + (res.yards >= sit.ytg ? ', touchdown' : '');
      ev(t, res.yards >= sit.ytg ? 'Touchdown' : 'Tackled');
    } else if (kind === 'run' && phase === 'snap') {
      if (t >= 0.45 && carrier !== qb && !holder) { holder = null; ev(t, `Handoff to ${carrier.pos}`); phase = 'run'; }
      if (carrier === qb && t >= 0.45) phase = 'run';
    } else if (phase === 'run' && t > 0.6 && carrier.y >= runY - 0.05) {
      phase = 'over'; done = t; res.outcome = 'run'; res.yards = runY; res.carrier = carrier.pos;
      res.text = `${carrier.pos} run for ${runY} yd` + (runY >= sit.ytg ? ', touchdown' : '');
      ev(t, runY >= sit.ytg ? 'Touchdown' : 'Tackled');
    }
    if (rec) frames.push({
      t, o: off.map(a => [a.x, a.y]), d: def.map(d => [d.x, d.y]),
      ball: ball ? (() => { const f = clamp((t - ball.t0) / ball.T, 0, 1); return [ball.from.x + (land.x - ball.from.x) * f, ball.from.y + (land.y - ball.from.y) * f, Math.sin(f * Math.PI)]; })() : null,
      hold: holder ? off.indexOf(holder) : kind === 'run' && t >= 0.45 ? off.indexOf(carrier) : phase === 'snap' || phase === 'over' && !holder ? off.indexOf(qb) : -1,
      sep: rec ? elig.map(e => +sepOf(e).toFixed(1)) : null, phase
    });
    if (done >= 0 && t >= done + (opt.tail ?? 0.7)) break;
  }
  if (!res.outcome) { res.outcome = 'incomplete'; res.yards = 0; res.text = 'Play ran out of time'; }
  res.success = successOf(res.yards, sit);
  res.td = res.yards >= sit.ytg && res.outcome !== 'int';
  res.pressured = pressured || res.outcome === 'sack' || res.events.some(e => e.text === 'Hot throw');
  // a bust: a 10+ yard catch with nobody within 4 yards, or a run nobody fits (15+ yards)
  res.bust = res.outcome === 'complete' && (res.openBy ?? 0) >= 4 && res.yards >= 10 || res.kind === 'run' && res.yards >= 15;
  // the moment a coach wants to see: just before the throw, or the handoff
  const key = res.events.find(e => /^Throws|^Hot throw|^Sack|^Handoff/.test(e.text)) || res.events[0];
  res.keyT = key ? Math.max(0, key.t - 0.5) : 0;
  if (rec) { res.frames = frames; res.elig = elig.map(e => off.indexOf(e)); res.man = def.map(d => d.man ? off.indexOf(d.man) : -1); res.T = t; }
  return res;
}

// Many reps with randomness in speed, reactions, blocking and accuracy.
export function odds(O, D, n = 400, sit, seed = 7) {
  const R = rng(seed), out = { n, reps: [], press: 0, bust: 0, big: 0, yards: [], comp: 0, att: 0, sack: 0, int: 0, succ: 0, expl: 0, td: 0, runs: 0, targets: {}, decisions: { run: 0, pass: 0 } };
  for (let i = 0; i < n; i++) {
    const sd = (R() * 4294967296) >>> 0, r = simulate(O, D, { rng: rng(sd), sit, tail: 0 });
    out.yards.push(r.yards);
    out.reps.push({ seed: sd, yards: r.yards, outcome: r.outcome, bust: r.bust, keyT: r.keyT });
    if (r.pressured) out.press++;
    if (r.bust) out.bust++;
    if (r.yards >= 20) out.big++;
    if (r.kind === 'run') out.runs++; else out.att += r.outcome === 'sack' ? 0 : 1;
    if (O.kind === 'rpo') out.decisions[r.kind]++;
    if (r.outcome === 'complete') out.comp++;
    if (r.outcome === 'sack') out.sack++;
    if (r.outcome === 'int') out.int++;
    if (r.target) out.targets[r.target] = (out.targets[r.target] || 0) + 1;
    if (r.success) out.succ++;
    if (r.yards >= (r.kind === 'run' ? 10 : 15)) out.expl++;
    if (r.td) out.td++;
  }
  out.avg = out.yards.reduce((a, b) => a + b, 0) / n;
  const sorted = out.yards.slice().sort((a, b) => a - b);
  out.p90 = sorted[Math.floor(n * 0.9)];
  out.pct = k => out[k] / n;
  return out;
}
