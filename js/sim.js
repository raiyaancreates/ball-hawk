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

const DL_POS = new Set(['E', 'T', 'N', 'DT', 'DE']), LB_POS = new Set(['W', 'M', 'B', 'O', 'I']);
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
// Move toward a point with limited acceleration: players speed up, slow down and turn like bodies, not cursors.
// vbase: the speed of whatever the target point is tracking, so a defender keeps pace instead of braking.
function move(a, tx, ty, vmax, dt, brake = true, vbase = 0) {
  const dx = tx - a.x, dy = ty - a.y, d = Math.hypot(dx, dy);
  const want = d < 1e-6 ? 0 : brake ? Math.min(vmax, vbase + Math.sqrt(2 * a.acc * 0.8 * d)) : vmax;
  let ex = (d < 1e-6 ? 0 : dx / d * want) - a.vx, ey = (d < 1e-6 ? 0 : dy / d * want) - a.vy;
  const e = Math.hypot(ex, ey), lim = a.acc * dt;
  if (e > lim) { ex *= lim / e; ey *= lim / e; }
  a.vx += ex; a.vy += ey;
  a.x = clamp(a.x + a.vx * dt, 0.3, FW - 0.3); a.y += a.vy * dt;
  a.vel = Math.hypot(a.vx, a.vy);
}
// Steer toward a velocity (rather than a point), with the same acceleration limit.
function moveVel(a, wx, wy, vmax, dt) {
  const w = Math.hypot(wx, wy); if (w > vmax) { wx *= vmax / w; wy *= vmax / w; }
  let ex = wx - a.vx, ey = wy - a.vy;
  const e = Math.hypot(ex, ey), lim = a.acc * dt;
  if (e > lim) { ex *= lim / e; ey *= lim / e; }
  a.vx += ex; a.vy += ey;
  a.x = clamp(a.x + a.vx * dt, 0.3, FW - 0.3); a.y += a.vy * dt;
  a.vel = Math.hypot(a.vx, a.vy);
}
// Run along a route: aim a little ahead on the path, and slow down into sharp breaks.
function followPath(a, dt) {
  const P = a.path, q = along(P, a.s);
  let vmax = a.speed;
  const i = q.i;
  if (i >= 1 && i < P.pts.length - 1) {
    const u = [P.pts[i][0] - P.pts[i - 1][0], P.pts[i][1] - P.pts[i - 1][1]], w = [P.pts[i + 1][0] - P.pts[i][0], P.pts[i + 1][1] - P.pts[i][1]];
    const ang = Math.acos(clamp((u[0] * w[0] + u[1] * w[1]) / ((Math.hypot(...u) * Math.hypot(...w)) || 1), -1, 1));
    if (ang > 0.3) vmax = Math.min(vmax, clamp(8 - 3 * ang, 3.2, a.speed) + Math.sqrt(2 * a.acc * Math.max(0, P.L[i] - a.s)));
  }
  const look = along(P, a.s + 0.9);
  if (a.end === 'sit' && a.s >= P.len - 0.05) { move(a, P.pts[P.pts.length - 1][0], P.pts[P.pts.length - 1][1], 2, dt); return; }
  move(a, clamp(look.x, 1, FW - 1), look.y, vmax, dt, a.s > P.len - 1); // stay a yard inside the sideline
  if (dist(a, q) < 1.4) a.s = Math.min(P.len, a.s + a.vel * dt);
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
    // on a pass, a back or receiver with no route drawn stays in to protect rather than standing still as a target
    const role = OL_POS.has(p.pos) ? 'ol' : p.pos === 'QB' ? 'qb' : p.route?.end === 'block' || (O.kind === 'pass' && !p.route?.pts?.length) ? 'blk' : 'elig';
    const a = { p, pos: p.pos, x: p.x, y: p.y, vx: 0, vy: 0, role, s: 0, vel: 0, hist: [] };
    a.speed = (role === 'ol' ? 4.2 : O_SPEED[p.pos] || 7) * (1 + gauss(R) * 0.035 * V);
    a.back = p.y <= -3.5 || p.pos === 'RB' || p.pos === 'FB';
    if (p.route?.pts?.length) {
      // drop repeated points (a double-click can leave one): a zero-length last leg would leave the receiver standing at the end of his route
      const P = [[p.x, p.y]]; for (const q of p.route.pts) if (Math.hypot(q[0] - P.at(-1)[0], q[1] - P.at(-1)[1]) > 0.3) P.push(q);
      if (P.length === 1) P.push(p.route.pts.at(-1));
      a.path = mkPath(P);
      a.end = p.route.end;
      // how far down the route before the QB looks at him: just past its last break, or partway up a straight route
      { let lb = 0; for (let i = 1; i < P.length - 1; i++) lb += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
        a.brk = P.length > 2 ? Math.max(2.5, Math.min(lb - 2.5, a.path.len * 0.8)) /* throws with anticipation, ahead of the break */ : Math.min(10, a.path.len * 0.5);
        a.brkEnd = P.length > 2 ? Math.min(lb + 3, a.path.len) : a.brk + 4; } // he stays on the read until the receiver is out of the break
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
  const res = { kind, decision, events: [], box, blockers: runBlockers };
  const ev = (t, text) => { if (done < 0) res.events.push({ t, text }); };
  let t = 0, done = -1, ball = null, holder = null, phase = 'snap';
  const all = [...off, ...def];
  for (const a of off) a.acc = a.role === 'ol' ? 7 : a.role === 'qb' ? 9 : 11;
  for (const d of def) d.acc = DL_POS.has(d.pos) ? 8 : LB_POS.has(d.pos) ? 9.5 : 11;

  // ---------- pass setup ----------
  const reads = (O.reads?.length ? O.reads.map(id => elig.find(e => e.p.id === id)).filter(Boolean) : []);
  if (!reads.length) reads.push(...elig);
  const firstDepth = reads[0]?.path ? Math.max(...reads[0].path.pts.slice(0, -1).map(q => q[1] - reads[0].p.y)) : 10;
  const under = qb && qb.p.y > -3;
  const quick = O.kind === 'rpo' || firstDepth <= 7;
  const t0 = kind === 'pass' && O.kind === 'rpo' ? 0.55 : quick ? (under ? 1.15 : 0.95) : (under ? 1.75 : 1.45);
  const dropY = under ? (quick ? -4 : -7.5) : (quick ? -5.8 : -7);
  const blockers = off.filter(a => a.role === 'ol' || a.role === 'blk');
  let hot = false;
  // pass protection: each blocker takes the nearest rusher; the rest come free
  if (kind === 'pass') {
    const free = new Set(rushers), pairs = [];
    for (const b of blockers) for (const r of rushers) { const k = dist(b, r); if (k < 10) pairs.push([k, b, r]); }
    pairs.sort((a, c) => a[0] - c[0]);
    for (const [, b, r] of pairs) {
      if (b.on || !free.has(r)) continue;
      free.delete(r); r.blocker = b; b.on = r;
      // now and then a rusher wins right off the snap; otherwise the block holds about three seconds
      r.win = R() < 0.06 * V ? 0.7 + R() * 0.7 : Math.max(1.6, (r.pos === 'E' || r.pos === 'O' ? 2.9 : r.pos === 'T' || r.pos === 'N' ? 3.3 : 3.1) + gauss(R) * 0.8 * V);
    }
    res.rushers = rushers.length; res.protectors = blockers.length; res.free = free.size;
    hot = free.size > 0;
  }
  // run blocking: each lineman takes the defender in his playside gap, working from the playside back;
  // linemen left over climb to the second level (the seek logic in blockStep)
  if (kind === 'run') {
    // the run's direction: where its cut point is, relative to the ball
    const rp = carrier.p.route?.pts || [], cut = rp[1] || rp[0], dir = Math.sign((cut?.[0] ?? ballX) - ballX) || 1;
    const ol = blockers.filter(b => b.role === 'ol' && b.p.route?.name !== 'pull').sort((a, b) => (b.x - a.x) * dir);
    const front = def.filter(d => Math.abs(d.x - ballX) < 10 && d.y < 6.5);
    const taken = new Set();
    for (const b of ol) {
      let best = null, bs = 1e9;
      for (const d of front) {
        if (taken.has(d)) continue;
        const side = (d.x - b.x) * dir, k = Math.hypot(d.x - b.x, d.y - b.y);
        if (side < -1.2 || k > 6) continue;
        const score = k + (d.y > 2.5 ? 2.5 : 0) + (side < 0 ? 1.5 : 0); // playside first, the down lineman before the linebacker
        if (score < bs) { bs = score; best = d; }
      }
      if (best) { b.assign = best; taken.add(best); }
    }
  }
  // when each defender works out that it is a run (they all play the pass until then)
  // linebackers are held a beat by the mesh fake on a run
  for (const d of def) d.readT = d.react + (DL_POS.has(d.pos) ? 0.35 : LB_POS.has(d.pos) ? (kind === 'run' ? 0.55 : 0.3) : 0.6) + R() * 0.35 * V;

  const cover = def.filter(d => d.as.t !== 'rush');
  const aimFor = pick => {
    let ax = pick.x, ay = pick.y, T = 0;
    for (let k = 0; k < 8; k++) {
      const D = Math.hypot(ax - qb.x, ay - qb.y); T = 0.12 + D / (D > 25 ? 21 : 24);
      const q = pick.path ? along(pick.path, pick.s + Math.max(pick.vel, 4) * T) : { x: pick.x, y: pick.y };
      ax = clamp(q.x, 1, FW - 1); ay = q.y;
    }
    let w = 1e9;
    for (const d of cover) {
      // how far he can close by the time the ball gets there: he reacts, then accelerates from his current speed toward the spot
      const k = Math.hypot(ax - d.x, ay - d.y) || 1, c0 = ((d.vx || 0) * (ax - d.x) + (d.vy || 0) * (ay - d.y)) / k;
      const a = d.acc || 9, vm = d.speed * 0.95, tau = Math.max(0, T - 0.32), tr = Math.max(0, (vm - c0) / a);
      const reach = c0 * Math.min(T, 0.32) + (tau < tr ? c0 * tau + 0.5 * a * tau * tau : (c0 + vm) / 2 * tr + vm * (tau - tr));
      const full = d.speed * 0.95 * tau; // the cautious read: he's at full speed the moment he reacts
      w = Math.min(w, k - Math.max(reach, full));
    }
    return { ax, ay, T, w };
  };
  const sepOf = e => { let m = 1e9; for (const d of cover) { const k = dist(d, e); if (k < m) m = k; } return m; };
  let readIdx = 0, target = null, throwT = 0, land = null, arrive = 0, catchY = 0, pressured = false, carrierNow = null;

  // ---------- blocking ----------
  const engage = (b, d, until) => { b.eng = d; d.eng = b; d.shed = until; d.gapX = d.x; };
  const release = d => { const b = d.eng; if (b) { b.eng = null; b.cool = t + 0.45; } d.eng = null; };
  const ballSpot = () => carrierNow || qb;
  // how long a run block holds: usually long enough, now and then the defender wins at once
  const runHold = d => R() < 0.12 * V ? 0.25 + R() * 0.4 : Math.max(0.5, (DL_POS.has(d.pos) ? 2.1 : LB_POS.has(d.pos) ? 1.5 : 1.2) + gauss(R) * 0.6 * V);
  const lean = gauss(R) * 1.4 * V; // which crease this runner favours
  function blockStep(b) {
    if (b.eng) { // stay between the defender and the ball
      const d = b.eng, g = ballSpot(), dx = g.x - d.x, dy = g.y - d.y, l = Math.hypot(dx, dy) || 1;
      move(b, d.x + dx / l * 0.85, d.y + dy / l * 0.85, 6.5, dt);
      return;
    }
    if (kind === 'pass' && b.on && !b.on.won) {
      const r = b.on, dx = qb.x - r.x, dy = qb.y - r.y, l = Math.hypot(dx, dy) || 1;
      move(b, r.x + dx / l * 1.0, r.y + dy / l * 1.0, 6, dt);
      if (dist(b, r) < 1.15) engage(b, r, r.win);
      return;
    }
    // a pulling blocker runs his path first
    if (b.path && b.p.route?.name === 'pull' && b.s < b.path.len) { followPath(b, dt); return; }
    if ((b.cool ?? 0) > t) { move(b, b.x, b.y, 0, dt); return; }
    const as = b.assign;
    if (as && !as.eng && !(as.down > t)) {
      // get to his playside shoulder, then engage
      move(b, as.x, as.y - 0.3, b.role === 'ol' ? 5 : 6.5, dt);
      if (dist(b, as) < 1.15) { b.assign = null; engage(b, as, t + runHold(as)); }
      return;
    }
    if (as && as.eng) b.assign = null;
    // otherwise find the nearest defender nobody has blocked and get in his way
    let best = null, bd = kind === 'pass' ? 3 : 4.5;
    for (const d of def) {
      if (d.eng || d.down > t || (d.free ?? 0) > t || (kind === 'pass' && d.as.t !== 'rush')) continue;
      const k = dist(b, d); if (k < bd && d.y > b.y - 2.5) { bd = k; best = d; }
    }
    if (best) {
      move(b, best.x, best.y, b.role === 'ol' ? 5 : 6.5, dt);
      if (bd < 1.15) engage(b, best, t + (kind === 'pass' ? Math.max(0.35, 1.4 + gauss(R) * 0.55 * V) : runHold(best)));
    } else if (b.path && b.s < b.path.len) followPath(b, dt);
    else if (kind === 'pass') move(b, b.x, Math.max(b.p.y - 1.5, b.y - 1), 3, dt);
    else move(b, b.x, b.y + 1, 2, dt);
  }

  // ---------- ball carrier: follow the design behind the line, then run to daylight ----------
  function carry(c) {
    if (!c.free && c.path && c.s < c.path.len && c.y < 1.5) { followPath(c, dt); return; }
    c.free = true;
    let push = 0;
    for (const d of def) {
      if (d.eng || d.down > t) continue;
      const dx = c.x - d.x, dy = d.y - c.y, k = Math.hypot(dx, dy);
      if (k < 7 && dy > -1.5) push += Math.sign(dx || (c.x < MID ? 1 : -1)) / (k * k + 0.6) * (dy > 0 ? 1 : 0.5);
    }
    let tx = c.x + clamp(push * 10 + lean, -4, 4);
    tx = clamp(tx, 1.5, FW - 1.5);
    move(c, tx, c.y + 6, c.speed * 0.9, dt, false); // a step slower with the ball
  }
  function endPlay(c, text, evText) {
    ev(t, evText);
    phase = 'over'; done = t;
    res.yards = Math.round(Math.min(c.y, sit.ytg));
    res.text = text.replace('%Y', res.yards) + (res.yards >= sit.ytg ? ', touchdown' : '');
  }
  // contact: free defenders within reach try to bring the ball carrier down
  function tackles(c, isSack) {
    let n = 0;
    for (const d of def) {
      if (d.down > t || (d.try ?? -9) > t - 0.45 || (d.eng && !isSack)) continue; // a blocked defender can't make the tackle
      const k = dist(d, c);
      if (k > (d.eng ? 0.75 : 1.45)) continue; // a free defender can reach and dive
      d.try = t; n++;
      let p = d.eng ? 0.3 : DL_POS.has(d.pos) ? 0.84 : LB_POS.has(d.pos) ? 0.87 : 0.8;
      if (d.y < c.y - 0.4 && !isSack) p -= 0.12; // from behind
      if (phase === 'yac' && t - (res.catchT ?? -9) < 0.3) p += 0.1; // there as the ball arrives: the receiver is still securing it
      if (isSack) p = d.eng ? 0.3 : 0.75;
      p += 0.12 * (n - 1);
      if (R() < p) { res.tackler = def.indexOf(d); res.tackleT = t; return d; }
      d.down = t + 0.6; if (d.eng) release(d);
      c.vx *= 0.55; c.vy *= 0.55;
      ev(t, isSack ? `QB slips the ${d.pos}` : `Missed tackle by ${d.pos}`);
    }
    return null;
  }

  for (; t <= 9; t += dt) {
    carrierNow = phase === 'yac' ? holder : kind === 'run' && holder ? holder : null;
    // ----- offense -----
    for (const a of off) {
      a.hist.push([a.x, a.y]);
      if (phase === 'over') { moveVel(a, 0, 0, a.speed, dt); continue; }
      if (a === carrierNow && phase !== 'over') { carry(a); continue; }
      if (a === target && phase === 'air') {
        const dx = land.x - a.x, dy = land.y - a.y, k = Math.hypot(dx, dy), left = Math.max(arrive - t, dt);
        const behind = a.vel > 1 && (dx * a.vx + dy * a.vy) / a.vel < 0;
        if (behind) moveVel(a, a.vx * 0.5, a.vy * 0.5, a.speed, dt); // throttle down and let it come to him
        else move(a, land.x, land.y, Math.min(a.speed, k / left + 0.5), dt, false);
        continue;
      }
      if (a === qb && kind === 'pass') {
        if (phase === 'over' || phase === 'yac') { move(a, a.x, a.y, 0, dt); continue; }
        if (a.path) followPath(a, dt);
        else move(a, a.x, phase === 'snap' ? dropY : a.y, under ? 6.5 : 4, dt);
        continue;
      }
      if (kind === 'run' && a === carrier && !holder) { followPath(a, dt); continue; } // to the mesh
      if (kind === 'run' && a === qb && carrier !== qb) { // hand off, then carry out the fake
        const g = holder ? { x: a.p.x - (carrier.p.x - a.p.x) * 0.3, y: a.p.y - 2.5 } : carrier.path ? along(carrier.path, 1.6) : carrier;
        move(a, g.x, g.y, 4.5, dt); continue;
      }
      if (a.role === 'ol' || a.role === 'blk' || (a.end === 'block' && a.s >= (a.path?.len ?? 0))) { blockStep(a); continue; }
      if (!a.path) { move(a, a.x, a.y, 0, dt); continue; }
      if (phase === 'yac' || (kind === 'run' && holder)) { // receivers turn into blockers once someone else has the ball
        if (a.s >= a.path.len || phase === 'yac') { blockStep(a); continue; }
      }
      followPath(a, dt);
    }
    // ----- defense -----
    for (const d of def) {
      if (phase === 'over') { moveVel(d, 0, 0, d.speed, dt); continue; }
      if (d.down > t) { move(d, d.x, d.y, 0, dt); continue; }
      if (t < d.react) continue;
      if (d.eng) {
        if (t >= d.shed) {
          if (kind === 'pass' && phase === 'snap' && d.as.t === 'rush') { if (!d.won) ev(t, `${d.pos} beats his block`); d.won = true; d.free = t + 1.5; }
          release(d);
        }
        else if (kind === 'pass') { const g = ballSpot(); move(d, g.x, g.y, d.speed * 0.1, dt); continue; }
        else { // on a run he holds his gap and works upfield; he can lean a step toward the ball, no more
          const g = ballSpot();
          move(d, d.gapX + clamp(g.x - d.gapX, -1, 1), Math.min(d.y + 0.4, Math.max(g.y, -0.5)), d.speed * 0.18, dt); continue;
        }
      }
      // after the throw, defenders near the landing spot or covering the target break on the ball
      if (phase === 'air' && t > throwT + 0.32 && (d.man === target || dist(d, land) < 15)) { d.onBall = true; move(d, land.x, land.y, d.speed * 0.97, dt); continue; }
      const c = carrierNow;
      if (c && (phase === 'yac' ? t > (d.yacT ??= d.onBall ? t : t + 0.12 + R() * 0.25) : t > d.readT)) {
        // deep defenders hold their ground until the runner shows he is through the line
        if (phase !== 'yac' && d.as.t === 'zone' && ZONES[d.as.z]?.deep && c.y < 1.5 && t < 1.6) { move(d, d.x, d.y, 1, dt); continue; }
        if (DL_POS.has(d.pos) && c.y > d.y + 4 && c.vy > 2) { moveVel(d, 0, 0, d.speed, dt); continue; }
        let T = dist(d, c) / d.speed;
        for (let k = 0; k < 4; k++) T = Math.min(2.5, Math.hypot(c.x + c.vx * T - d.x, c.y + c.vy * T - d.y) / d.speed);
        move(d, clamp(c.x + c.vx * T, 0.3, FW - 0.3), c.y + c.vy * T, d.speed, dt, false);
        continue;
      }
      if (kind === 'run' && d.as.t === 'rush') { move(d, d.x, Math.min(d.y, 0.3) - 1.2, d.speed * 0.8, dt); continue; }
      if (d.as.t === 'rush') { move(d, qb.x, qb.y, d.blocker && !d.won ? 6 : Math.min(d.speed, 6.6), dt, false); continue; }
      if (d.as.t === 'spy') { move(d, qb.x, 5, d.speed, dt); continue; }
      if (d.as.t === 'man' && d.man) {
        const h = d.man.hist, k = Math.max(0, h.length - 1 - Math.round(d.react * 0.7 / dt));
        const [hx, hy] = h[k] || [d.man.x, d.man.y], side = Math.sign(ballX - hx) || 1;
        // traffic: a man defender who runs into another receiver gets picked and loses a step
        const picked = elig.some(e => e !== d.man && Math.abs(e.x - d.x) < 1.2 && Math.abs(e.y - d.y) < 1.2);
        if (picked && !d.picked) { d.picked = t; ev(t, `${d.pos} picked by traffic`); }
        // mirror the receiver's movement from a reaction time ago, and close the gap gradually
        const [px, py] = h[Math.max(0, k - 1)] || [hx, hy], rvx = (hx - px) / dt, rvy = (hy - py) / dt;
        const gx = hx + side * 0.6 - d.x, gy = hy + 0.7 - d.y, gain = 1.6;
        moveVel(d, rvx + gx * gain, rvy + gy * gain, d.speed * (picked || (d.picked && t - d.picked < 0.35) ? 0.3 : 1), dt);
        continue;
      }
      const Z = ZONES[d.as.z] || ZONES.robber, lx = Z.x + shift, ly = Z.y;
      let tx = lx, ty = ly, vb = 0;
      if (Z.deep) {
        // stay deeper than the deepest threat in his area; with two vertical threats, split them
        const thr = elig.filter(e => e.y > ly - 10 && Math.abs(e.x - lx) < Z.r * 1.5).sort((a, b) => b.y - a.y);
        // bail to the landmark's depth at the snap, then keep a cushion over the deepest threat
        // an outside-third defender stays over the outermost vertical in his third; only the middle and half-field safeties split two
        if (thr.length >= 2 && (d.as.z === 'deepL3' || d.as.z === 'deepR3')) {
          const o = thr.slice(0, 2).sort((p, q) => Math.abs(p.x - lx) - Math.abs(q.x - lx))[0];
          tx = lx + 0.75 * (o.x - lx); ty = Math.max(ly, o.y + 4); vb = o.vel;
        } else if (thr.length >= 2) { tx = lx + 0.85 * ((thr[0].x + thr[1].x) / 2 - lx); ty = Math.max(ly, thr[0].y + 4); vb = thr[0].vel; }
        else if (thr.length) { tx = lx + 0.75 * (thr[0].x - lx); ty = Math.max(ly, thr[0].y + 4); vb = thr[0].vel; }
        // depth first: a deep defender still short of his depth gets there before working sideways
        if (d.y < ty - 2) tx = d.x + clamp(tx - d.x, -1.5, 1.5);
      } else {
        let thr = null, bd = Z.r * 1.35;
        for (const e of elig) { const k = Math.hypot(e.x - lx, e.y - ly); if (k < bd) { bd = k; thr = e; } }
        if (thr) {
          tx = lx + 0.7 * (thr.x - lx);
          // a vertical route through his area gets carried (walled) a few yards past his landmark, then handed off
          ty = thr.vy > 3 && thr.y > ly - 2 ? Math.min(ly + 4, thr.y + 0.5) : Math.min(ly + 3, ly + 0.7 * (thr.y - ly));
          vb = thr.vel * 0.7;
        }
      }
      move(d, tx, ty, d.speed * 0.95, dt, true, vb);
    }
    // ----- bodies don't pass through each other -----
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      if (a.eng === b || b.eng === a || (a.down > t) || (b.down > t)) continue;
      // the ball carrier bumps off blockers and blocked defenders; free defenders get a tackle attempt instead
      const cx = a === carrierNow ? b : b === carrierNow ? a : null;
      if (cx && def.includes(cx) && !cx.eng) continue;
      const dx = b.x - a.x, dy = b.y - a.y, k = Math.hypot(dx, dy);
      if (k > 0 && k < 0.8) { const m = (0.8 - k) / 2 / k; a.x -= dx * m; a.y -= dy * m; b.x += dx * m; b.y += dy * m; }
    }

    // ----- events -----
    if (kind === 'pass' && phase === 'snap') {
      let near = 1e9;
      for (const r of rushers) if (!r.eng) near = Math.min(near, dist(r, qb));
      if (near < 3 && !pressured) { pressured = true; ev(t, 'Pressure'); }
      // a rusher in his face: most QBs get rid of it (a dump-off to anyone with space, or out of bounds)
      if (near < 2 && !qb.escaped && t >= t0 - 0.3) {
        qb.escaped = true;
        if (R() < 0.3) {
          let bw = 0.3, pk = null, am = null;
          for (const e of elig) { const A = aimFor(e); if (A.w > bw) { bw = A.w; pk = e; am = A; } }
          if (pk) qb.dump = [pk, am];
          else { phase = 'over'; res.outcome = 'incomplete'; res.yards = 0; res.text = 'Thrown away under pressure'; ev(t, 'Thrown away under pressure'); done = t; }
        }
      }
      const sacker = near < 1.0 && phase === 'snap' ? tackles(qb, true) : null;
      if (sacker) { ev(t, `Sacked by ${sacker.pos}`); phase = 'over'; done = t; res.outcome = 'sack'; res.yards = Math.round(qb.y); res.text = `Sacked by the ${sacker.pos} for ${-res.yards} yd`; }
      else if (t >= t0 && phase === 'snap') {
        const need = pressured ? 0.6 : 1.1;
        let pick = null, aim = null;
        if (qb.dump) { [pick, aim] = qb.dump; qb.dump = null; ev(t, 'Dumps it off'); }
        if (hot && t < t0 + 0.2) {
          // a free rusher: throw hot to whoever will be open soonest
          let bw = 0.4;
          for (const e of elig) { if (e.s < 2.5) continue; const A = aimFor(e); if (A.w > bw) { bw = A.w; pick = e; aim = A; } }
          if (pick) ev(t, 'Hot throw');
        }
        if (!pick && readIdx < reads.length) {
          const r = reads[readIdx];
          if (r.s >= (r.brk || 0)) { const A = aimFor(r); if (A.w >= need) { pick = r; aim = A; } }
          // pressure in his face: off the progression, to anyone open, the back's checkdown included
          if (!pick && pressured && (qb.feel ??= R() < 0.3)) { let bw = need; for (const e of elig) { const A = aimFor(e); if (A.w > bw) { bw = A.w; pick = e; aim = A; } } }
          if (r.s >= (r.brk || 0) && r.readAt == null) r.readAt = t;
          if (!pick && r.readAt != null && t >= Math.max(t0 + 0.45 * (readIdx + 1), r.readAt + 0.4) && (r.s >= (r.brkEnd || 0) || t >= r.readAt + 1.0)) readIdx++;
          else if (!pick && r.readAt == null && t > Math.min(3.4, t0 + 0.45 * (readIdx + 1) + 0.9)) readIdx++; // not there in time: next read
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
      else if (dd < dr + 1.0 && R() < (dd < 1.6 ? Math.min(0.6, 1.3 * (1.6 - dd) / 1.6) + (pressured ? 0.03 : 0) : 0.008)) { phase = 'over'; res.outcome = 'int'; res.yards = 0; res.text = `Intercepted by ${dfd.pos}`; ev(t, 'Interception'); done = t; }
      else if (R() < pCatch) {
        res.catchT = t; phase = 'yac'; holder = target; catchY = land.y; holder.x = land.x; holder.y = land.y; holder.free = true;
        // securing the ball costs speed: more on a reach, a deep ball or with a defender on him
        const keep = clamp(0.75 - 0.12 * dr - (land.y > 15 ? 0.15 : 0) - (dd < 2 ? 0.15 : 0), 0.25, 0.75);
        holder.vx *= keep; holder.vy *= keep; holder.vel *= keep;
        let n = 1e9;
        for (const d of def) n = Math.min(n, dist(d, land));
        res.openBy = +n.toFixed(1);
        ev(t, `Caught by ${target.pos}`);
      } else if (dd < 2.5) { phase = 'over'; res.outcome = 'incomplete'; res.yards = 0; res.text = `Broken up, intended for ${target.pos}`; ev(t, 'Pass broken up'); done = t; }
      else { phase = 'over'; res.outcome = 'incomplete'; res.yards = 0; res.text = `Incomplete to ${target.pos}: dropped`; ev(t, 'Dropped'); done = t; }
    } else if (kind === 'run' && phase === 'snap') {
      if (carrier === qb ? t >= 0.3 : (dist(qb, carrier) < 1.3 && t > 0.3) || t > 0.85) {
        holder = carrier; phase = 'run';
        if (carrier !== qb) ev(t, `Handoff to ${carrier.pos}`);
      }
    }
    // the ball carrier: touchdown, out of bounds or tackled
    const c = phase === 'yac' || phase === 'run' ? holder : null;
    if (c) {
      const who = phase === 'yac' ? `Complete to ${c.pos} for %Y yd` : `${c.pos} run for %Y yd`;
      if (phase === 'yac') res.outcome = 'complete'; else { res.outcome = 'run'; res.carrier = c.pos; }
      if (c.y >= sit.ytg) endPlay(c, who, 'Touchdown');
      else if (c.x <= 0.35 || c.x >= FW - 0.35) endPlay(c, who + ', out of bounds', 'Out of bounds');
      else {
        const tk = tackles(c, false);
        if (tk) { c.y += clamp(c.vy * 0.12 + R() * 0.5, 0, 1.4); endPlay(c, who, `Tackled by ${tk.pos}`); }
      }
      if (phase === 'over' && res.outcome === 'complete') res.yac = res.yards - Math.round(catchY);
    }
    if (rec) frames.push({
      t, o: off.map(a => [a.x, a.y]), d: def.map(d => [d.x, d.y]),
      ball: ball ? (() => { const f = clamp((t - ball.t0) / ball.T, 0, 1); return [ball.from.x + (land.x - ball.from.x) * f, ball.from.y + (land.y - ball.from.y) * f, Math.sin(f * Math.PI)]; })() : null,
      hold: holder ? off.indexOf(holder) : phase === 'air' ? -1 : off.indexOf(qb),
      sep: rec ? elig.map(e => +sepOf(e).toFixed(1)) : null, phase,
      down: def.map(d => d.down > t ? 1 : 0)
    });
    if (done >= 0 && t >= done + (opt.tail ?? 0.7)) break;
  }
  // a runner still going when time is up is down where he stands
  if (!res.outcome || (phase !== 'over' && holder)) {
    if (holder && (phase === 'yac' || phase === 'run')) {
      const y = phase === 'yac';
      endPlay(holder, y ? `Complete to ${holder.pos} for %Y yd` : `${holder.pos} run for %Y yd`, 'Tackled');
      if (y) res.yac = res.yards - Math.round(catchY);
    }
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
