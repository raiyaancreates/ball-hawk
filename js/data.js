// Field geometry, formations, the route tree, defensive fronts and coverages,
// the college scheme library and the starter playbooks.
// Coordinates are in yards: x runs across the field from the left sideline (0 to 53.33),
// y runs downfield from the line of scrimmage (offense behind it, negative; defense in front, positive).

export const FW = 160 / 3, MID = FW / 2, HASH = [20, FW - 20];
const r1 = v => Math.round(v * 10) / 10;
const cx = x => r1(Math.max(1, Math.min(FW - 1, x)));
let seq = 0;
export const uid = p => (p || 'p') + Date.now().toString(36) + (seq++).toString(36);

// ---------- offense ----------
const at = (pos, x, y) => ({ pos, x: r1(x), y: r1(y) });
const OL = () => [at('LT', MID - 3, -1), at('LG', MID - 1.5, -1), at('C', MID, -1), at('RG', MID + 1.5, -1), at('RT', MID + 3, -1)];
export const OL_POS = new Set(['LT', 'LG', 'C', 'RG', 'RT', 'OL', 'T', 'G']);
export const FORMATIONS = {
  'Gun 2x2': () => [...OL(), at('X', 5, -1), at('H', 13, -2), at('Y', FW - 13, -2), at('Z', FW - 5, -1), at('QB', MID, -5), at('RB', MID - 1.8, -5)],
  'Gun Trips Rt': () => [...OL(), at('X', 5, -1), at('H', MID + 9, -2), at('Y', FW - 11.5, -2), at('Z', FW - 5, -1), at('QB', MID, -5), at('RB', MID - 1.8, -5)],
  'Gun Empty': () => [...OL(), at('X', 4.5, -1), at('H', 11.5, -2), at('F', MID + 9, -2), at('Y', FW - 11.5, -2), at('Z', FW - 5, -1), at('QB', MID, -5)],
  'Pistol 2x2': () => [...OL(), at('X', 5, -1), at('H', 13, -2), at('Y', FW - 13, -2), at('Z', FW - 5, -1), at('QB', MID, -4), at('RB', MID, -7)],
  'Pro I': () => [...OL(), at('X', 6, -1), at('Y', MID + 4.5, -1), at('Z', FW - 8, -2), at('QB', MID, -2), at('FB', MID, -4.5), at('RB', MID, -7)],
  'Ace 2TE': () => [...OL(), at('X', 6, -1), at('F', MID - 4.5, -1), at('Y', MID + 4.5, -1), at('Z', FW - 8, -2), at('QB', MID, -2), at('RB', MID, -6.5)],
  'Flexbone': () => [...OL(), at('X', 9, -1), at('H', MID - 5, -2.5), at('Y', MID + 5, -2.5), at('Z', FW - 9, -1), at('QB', MID, -2), at('FB', MID, -4.5)]
};

// Route tree: points relative to the player's alignment, x measured toward the ball ("in").
// end: 'arrow' keeps running past the last point, 'none' sits down, 'block' blocks.
export const ROUTE_TREE = {
  go: { pts: [[0, 32]], end: 'arrow' },
  fade: { pts: [[-2, 30]], end: 'arrow' },
  seam: { pts: [[1, 8], [1.5, 30]], end: 'arrow' },
  slant: { pts: [[0, 1.5], [6, 7]], end: 'arrow' },
  'quick out': { pts: [[0, 5], [-4, 5]], end: 'arrow' },
  out: { pts: [[0, 10], [-5, 10]], end: 'arrow' },
  hitch: { pts: [[0, 6], [0.5, 5]], end: 'none' },
  stick: { pts: [[0, 6], [-1, 5.5]], end: 'none' },
  curl: { pts: [[0, 12], [1.5, 10]], end: 'none' },
  comeback: { pts: [[0, 15], [-2.5, 12]], end: 'none' },
  snag: { pts: [[0, 4], [2.5, 6]], end: 'none' },
  dig: { pts: [[0, 12], [10, 12]], end: 'arrow' },
  'deep dig': { pts: [[0, 15], [10, 15]], end: 'arrow' },
  post: { pts: [[0, 12], [9, 30]], end: 'arrow' },
  glance: { pts: [[0, 3], [4, 9], [6, 15]], end: 'arrow' },
  corner: { pts: [[0, 10], [-7, 22]], end: 'arrow' },
  drag: { pts: [[1.5, 4], [20, 6]], end: 'arrow' },
  mesh: { pts: [[1.5, 5], [20, 7.5]], end: 'arrow' },
  cross: { pts: [[1, 6], [20, 13]], end: 'arrow' },
  flat: { pts: [[-3, 0.5], [-10, 2]], end: 'arrow' },
  swing: { pts: [[-3, -1], [-8, 0.5]], end: 'arrow' },
  bubble: { pts: [[-2.5, -1.2], [-6, 0]], end: 'arrow' },
  wheel: { pts: [[-4, 0], [-8, 4], [-8.5, 26]], end: 'arrow' },
  check: { pts: [[-1.5, 3], [-2.5, 7]], end: 'none' },
  stalk: { pts: [[0, 3]], end: 'block' },
  'pass pro': { pts: [[0, -1.2]], end: 'block' }
};
export const inDir = p => (p.x < MID - 0.05 ? 1 : p.x > MID + 0.05 ? -1 : 1);
export function routeFor(p, name, flip) {
  const d = ROUTE_TREE[name], s = inDir(p) * (flip ? -1 : 1);
  return { name, pts: d.pts.map(([a, b]) => [cx(p.x + a * s), r1(p.y + b)]), end: d.end };
}
export function runPath(type, dir, p) {
  const P = {
    'inside zone': [[MID + dir * 1.5, -3], [MID + dir * 2, 0.5], [MID + dir * 1.5, 8]],
    'outside zone': [[MID + dir * 5, -3.5], [MID + dir * 8.5, -1], [MID + dir * 9.5, 6]],
    power: [[MID + dir * 0.6, -3.8], [MID + dir * 2.8, -0.5], [MID + dir * 3.2, 7]],
    counter: [[p.x - dir * 1, p.y + 0.2], [MID + dir * 2.8, -0.8], [MID + dir * 3.2, 7]],
    dive: [[p.x + dir * 0.4, 0], [p.x + dir * 0.6, 7]]
  }[type];
  return { name: type, pts: P.map(([x, y]) => [cx(x), r1(y)]), end: 'arrow' };
}
const block = (p, dx, dy) => ({ name: 'block', pts: [[cx(p.x + dx), r1(p.y + dy)]], end: 'block' });

// Build an offensive play. spec maps a position to a route name, [name, flip],
// {run: type, dir} for the ball carrier, or a ready route object.
function offense(name, formation, kind, spec, o = {}) {
  const players = FORMATIONS[formation]().map((p, i) => ({ id: 'o' + (i + 1), ...p }));
  const dir = o.dir || 1;
  for (const p of players) {
    const s = spec[p.pos];
    if (s === undefined) {
      if (OL_POS.has(p.pos)) {
        if (kind === 'pass') p.route = block(p, 0, -1.2);
        else if (o.pull && o.pull.includes(p.pos)) p.route = { name: 'pull', pts: [[cx(p.x), r1(p.y - 1.5)], [cx(MID + dir * 4.5), -1.6], [cx(MID + dir * 5), 1.2]], end: 'block' };
        else p.route = o.scheme === 'gap' ? block(p, -dir * 0.9, 1) : block(p, dir * 1.2, 1);
      }
      continue;
    }
    if (s && s.run) p.route = runPath(s.run, dir, p);
    else if (s && s.pts) p.route = s;
    else if (Array.isArray(s)) p.route = routeFor(p, s[0], s[1]);
    else if (s === 'lead') p.route = block(p, dir * 4.5, 4.5);
    else if (s === 'kick') p.route = { name: 'kick', pts: [[cx(MID + dir * 4), r1(p.y + 1)], [cx(MID + dir * 6.5), 0.8]], end: 'block' };
    else if (s) p.route = routeFor(p, s);
  }
  const id = pos => players.find(p => p.pos === pos)?.id;
  return {
    id: o.id || uid('o'), name, side: 'O', kind, formation,
    players,
    reads: (o.reads || []).map(id).filter(Boolean),
    carrier: o.carrier ? id(o.carrier) : null,
    tags: o.tags || [], notes: o.notes || ''
  };
}

// ---------- defense ----------
const dt = (k, pos, x, y) => ({ k, pos, x: r1(x), y: r1(y) });
export const FRONTS = {
  '4-2-5 Nickel': () => [dt('LE', 'E', MID - 4.3, 1), dt('LT', 'T', MID - 1, 1), dt('RT', 'N', MID + 1.8, 1), dt('RE', 'E', MID + 4.6, 1),
    dt('W', 'W', MID - 2.5, 5), dt('M', 'M', MID + 2.5, 5), dt('NB', 'NB', 13, 5), dt('LC', 'C', 5, 7), dt('RC', 'C', FW - 5, 7), dt('LS', 'S', 17, 12), dt('RS', 'S', FW - 17, 12)],
  '4-3 Over': () => [dt('LE', 'E', MID - 4.3, 1), dt('LT', 'T', MID - 1, 1), dt('RT', 'T', MID + 1.8, 1), dt('RE', 'E', MID + 4.6, 1),
    dt('W', 'W', MID - 4, 5), dt('M', 'M', MID, 5), dt('SAM', 'S', MID + 5, 4), dt('LC', 'C', 5, 7), dt('RC', 'C', FW - 5, 7), dt('LS', 'FS', 18, 13), dt('RS', 'SS', FW - 18, 11)],
  '3-4 Okie': () => [dt('LE', 'E', MID - 3, 1), dt('NT', 'N', MID, 1), dt('RE', 'E', MID + 3, 1), dt('LO', 'O', MID - 6.5, 1.5), dt('LI', 'I', MID - 2, 5),
    dt('RI', 'I', MID + 2, 5), dt('RO', 'O', MID + 6.5, 1.5), dt('LC', 'C', 5, 7), dt('RC', 'C', FW - 5, 7), dt('LS', 'S', 17, 12), dt('RS', 'S', FW - 17, 12)],
  '3-3-5 Tite': () => [dt('LE', 'E', MID - 2.5, 1), dt('NT', 'N', MID, 1), dt('RE', 'E', MID + 2.5, 1), dt('W', 'W', MID - 4, 5), dt('M', 'M', MID, 5.5),
    dt('B', 'B', MID + 4, 5), dt('LC', 'C', 5, 7), dt('RC', 'C', FW - 5, 7), dt('LS', 'S', 14, 11), dt('MS', 'FS', MID, 13), dt('RS', 'S', FW - 14, 11)]
};
// Zone landmarks with the ball in the middle of the field.
export const ZONES = {
  deepL3: { x: 9.5, y: 18, r: 9, deep: true, name: 'Deep third (L)' }, deepM3: { x: MID, y: 20, r: 9, deep: true, name: 'Deep middle' }, deepR3: { x: FW - 9.5, y: 18, r: 9, deep: true, name: 'Deep third (R)' },
  deepL2: { x: 14, y: 20, r: 12, deep: true, name: 'Deep half (L)' }, deepR2: { x: FW - 14, y: 20, r: 12, deep: true, name: 'Deep half (R)' },
  q1: { x: 6.5, y: 15, r: 7, deep: true, name: 'Quarter 1' }, q2: { x: 20, y: 16, r: 7, deep: true, name: 'Quarter 2' }, q3: { x: FW - 20, y: 16, r: 7, deep: true, name: 'Quarter 3' }, q4: { x: FW - 6.5, y: 15, r: 7, deep: true, name: 'Quarter 4' },
  midDeep: { x: MID, y: 15, r: 6, deep: true, name: 'Tampa middle' },
  flatL: { x: 6, y: 4, r: 6, name: 'Flat (L)' }, flatR: { x: FW - 6, y: 4, r: 6, name: 'Flat (R)' },
  cfL: { x: 9.5, y: 6, r: 7, name: 'Curl-flat (L)' }, cfR: { x: FW - 9.5, y: 6, r: 7, name: 'Curl-flat (R)' },
  curlL: { x: 13, y: 9, r: 5.5, name: 'Curl (L)' }, curlR: { x: FW - 13, y: 9, r: 5.5, name: 'Curl (R)' },
  hookL: { x: 20, y: 8, r: 5, name: 'Hook (L)' }, hookM: { x: MID, y: 8, r: 5, name: 'Hook (M)' }, hookR: { x: FW - 20, y: 8, r: 5, name: 'Hook (R)' },
  robber: { x: MID, y: 11, r: 5, name: 'Robber' }
};
export const MAN_LABELS = { L1: 'Outside left (#1 L)', L2: '#2 left', L3: '#3 left', R1: 'Outside right (#1 R)', R2: '#2 right', R3: '#3 right', B: 'Back' };

function defense(name, front, as, o = {}) {
  if (typeof as === 'string') { const d = defense(name, front, {}, o); applyCoverage(d, as); d.coverage = o.coverage || as; return d; }
  const players = FRONTS[front]().map((p, i) => {
    const a = as[p.k] || 'rush';
    const asg = a === 'rush' ? { t: 'rush' } : a === 'spy' ? { t: 'spy' } : ZONES[a] ? { t: 'zone', z: a } : { t: 'man', m: a };
    return { id: 'd' + (i + 1), pos: p.pos, x: p.x, y: p.y, as: asg };
  });
  return { id: o.id || uid('d'), name, side: 'D', front, coverage: o.coverage || name, players, tags: o.tags || [], notes: o.notes || '' };
}
export const COVERAGES = {
  'Cover 0': { LC: 'L1', RC: 'R1', NB: 'L2', RS: 'R2', LS: 'B', W: 'rush', M: 'rush' },
  'Cover 1 Robber': { LC: 'L1', RC: 'R1', NB: 'L2', RS: 'R2', M: 'B', LS: 'deepM3', W: 'robber' },
  'Cover 2': { LC: 'flatL', RC: 'flatR', NB: 'curlL', W: 'hookM', M: 'curlR', LS: 'deepL2', RS: 'deepR2' },
  'Tampa 2': { LC: 'flatL', RC: 'flatR', NB: 'curlL', W: 'curlR', M: 'midDeep', LS: 'deepL2', RS: 'deepR2' },
  '2-Man': { LC: 'L1', RC: 'R1', NB: 'L2', M: 'R2', W: 'B', LS: 'deepL2', RS: 'deepR2' },
  'Cover 3 Sky': { LC: 'deepL3', RC: 'deepR3', LS: 'deepM3', RS: 'cfR', NB: 'cfL', W: 'hookL', M: 'hookR' },
  'Cover 4': { LC: 'q1', RC: 'q4', LS: 'q2', RS: 'q3', NB: 'cfL', W: 'hookM', M: 'cfR' },
  'Match Quarters': { LC: 'L1', RC: 'R1', LS: 'q2', RS: 'q3', NB: 'cfL', W: 'hookM', M: 'cfR' }
};
// Apply a coverage to any front: assignments by key, matched to the front's own keys where they differ.
export function applyCoverage(play, cov) {
  const keys = FRONTS[play.front]().map(p => p.k), map = COVERAGES[cov];
  const alias = { W: ['W', 'LI', 'W'], M: ['M', 'RI', 'M'], NB: ['NB', 'SAM', 'B', 'LO'] };
  play.players.forEach((p, i) => {
    const k = keys[i];
    let a = map[k];
    if (a === undefined) for (const [mk, list] of Object.entries(alias)) if (list.includes(k) && map[mk] !== undefined) a = map[mk];
    if (k === 'MS') a = map.LS === 'deepM3' || map.LS === 'B' ? map.LS : 'deepM3';
    a = a || 'rush';
    p.as = a === 'rush' ? { t: 'rush' } : a === 'spy' ? { t: 'spy' } : ZONES[a] ? { t: 'zone', z: a } : { t: 'man', m: a };
  });
  play.coverage = cov;
}

// ---------- library ----------
const L = (play, info) => Object.assign(play, { lib: true, info });
export const LIBRARY = [
  L(offense('Mesh', 'Gun 2x2', 'pass', { X: 'corner', H: 'mesh', Y: 'drag', Z: 'corner', RB: ['swing', true] }, { id: 'lib-mesh', reads: ['Y', 'H', 'RB', 'X'], tags: ['Air Raid', 'quick'] }),
    { family: 'Air Raid', known: 'The signature Air Raid concept of Hal Mumme and Mike Leach (Kentucky, Texas Tech, Washington State, Mississippi State).', about: 'Two shallow crossers rub past each other underneath while both outside receivers run corners. Against man the mesh creates a natural pick; against zone the crossers settle in the first window they find.', beats: 'Man coverage, Cover 1', weak: 'Robber and hook defenders who sit on the crossers' }),
  L(offense('Four Verticals', 'Gun 2x2', 'pass', { X: 'fade', H: 'seam', Y: 'seam', Z: 'fade', RB: 'check' }, { id: 'lib-4verts', reads: ['H', 'Y', 'X', 'Z', 'RB'], tags: ['Air Raid', 'shot'] }),
    { family: 'Air Raid', known: 'A long-time staple of BYU passing teams and the Air Raid.', about: 'Four receivers stretch the field vertically. Against two deep safeties the seams split them; against one safety the quarterback reads him off to the open seam.', beats: 'Cover 3, Cover 2', weak: 'Quarters, which matches four vertical routes with four deep defenders' }),
  L(offense('Y-Cross', 'Gun Trips Rt', 'pass', { X: 'post', H: 'flat', Y: 'cross', Z: 'go', RB: 'check' }, { id: 'lib-ycross', reads: ['Y', 'H', 'RB'], tags: ['Air Raid', 'dropback'] }),
    { family: 'Air Raid', known: 'A core dropback concept of the Air Raid family.', about: 'The #2 receiver runs a deep crossing route behind the linebackers, while the go clears the corner and the flat holds the curl-flat defender down.', beats: 'Cover 3, Cover 1', weak: 'Tampa 2 middle drops and pressure, because the cross takes time' }),
  L(offense('Shallow Cross', 'Gun 2x2', 'pass', { X: 'go', H: 'drag', Y: 'dig', Z: 'go', RB: 'check' }, { id: 'lib-shallow', reads: ['Y', 'H', 'RB'], tags: ['Air Raid'] }),
    { family: 'Air Raid', known: 'An Air Raid staple from the Mumme and Leach offenses.', about: 'A shallow cross underneath and a dig over the top put the middle linebacker in conflict: if he jumps the shallow, the dig opens behind him.', beats: 'Cover 3, single linebacker zones', weak: 'Two deep safeties squeezing the dig' }),
  L(offense('Stick', 'Gun Trips Rt', 'pass', { X: 'slant', H: 'flat', Y: 'stick', Z: 'go', RB: 'check' }, { id: 'lib-stick', reads: ['Y', 'H', 'X'], tags: ['quick game'] }),
    { family: 'Spread quick game', known: 'A quick-game staple across spread offenses.', about: 'A three-step high-low on the flat defender: the stick sits at six yards while the flat pulls the curl-flat player outside.', beats: 'Zone, off coverage', weak: 'Press man' }),
  L(offense('Smash', 'Gun 2x2', 'pass', { X: 'hitch', H: 'corner', Y: 'corner', Z: 'hitch', RB: 'check' }, { id: 'lib-smash', reads: ['Y', 'Z', 'H', 'X'], tags: ['Cover 2 beater'] }),
    { family: 'Pro passing', known: 'The classic Cover 2 beater, run at every level of the game.', about: 'A hitch underneath and a corner over the top attack the cornerback in the flat: if he sinks under the corner, throw the hitch; if he squats on the hitch, throw the corner behind him.', beats: 'Cover 2', weak: 'Cover 3 and quarters, which have a deep defender over the corner' }),
  L(offense('Sail', 'Gun Trips Rt', 'pass', { X: 'deep dig', H: 'flat', Y: 'out', Z: 'go', RB: 'check' }, { id: 'lib-sail', reads: ['Y', 'H', 'Z'], tags: ['flood'] }),
    { family: 'Pro passing', known: 'A three-level flood used in West Coast and spread offenses.', about: 'Go, deep out and flat put three receivers at three depths on one side of the field, more than a Cover 3 defense has defenders to cover.', beats: 'Cover 3', weak: 'Cover 2 roll and quarters' }),
  L(offense('Dagger', 'Gun 2x2', 'pass', { X: 'deep dig', H: 'seam', Y: 'slant', Z: 'post', RB: 'check' }, { id: 'lib-dagger', reads: ['X', 'H', 'RB'], tags: ['dropback'] }),
    { family: 'Pro passing', known: 'A favourite against single-high safeties.', about: 'The inside receiver runs a seam to pull the hook defender and the safety; the outside receiver runs a deep dig into the space they leave.', beats: 'Cover 3, Cover 1', weak: 'Quarters with a safety reading #2' }),
  L(offense('Snag', 'Gun Trips Rt', 'pass', { X: 'slant', H: 'flat', Y: 'snag', Z: 'corner', RB: 'check' }, { id: 'lib-snag', reads: ['Z', 'Y', 'H'], tags: ['quick game'] }),
    { family: 'Spread quick game', known: 'A triangle read used across spread and pro offenses.', about: 'Corner, snag and flat make a triangle around the curl-flat defender and the cornerback; one of the three is always open against zone.', beats: 'Cover 3, Cover 2', weak: 'Man with a robber' }),
  L(offense('Inside Zone', 'Gun 2x2', 'run', { X: 'stalk', H: 'stalk', Y: 'stalk', Z: 'stalk', RB: { run: 'inside zone' } }, { id: 'lib-iz', carrier: 'RB', dir: 1, tags: ['zone'] }),
    { family: 'Spread run', known: 'The base of most spread run games; paired with the read option by Rich Rodriguez at West Virginia and Urban Meyer at Florida and Ohio State.', about: 'The line steps playside together and the back presses the guard, then cuts to the crease the defense gives him.', beats: 'Light boxes, two-high shells', weak: 'Loaded boxes and run blitzes' }),
  L(offense('Outside Zone', 'Pistol 2x2', 'run', { X: 'stalk', H: 'stalk', Y: 'stalk', Z: 'stalk', RB: { run: 'outside zone' } }, { id: 'lib-oz', carrier: 'RB', dir: 1, tags: ['zone'] }),
    { family: 'Pro run', known: 'The stretch run behind pro-style and Shanahan-tree offenses.', about: 'Everyone reaches playside; the back aims outside the tackle and either bends it back or takes the edge.', beats: 'Penetrating fronts, slow edges', weak: 'Fast-flowing linebackers and set edges' }),
  L(offense('Power', 'Pro I', 'run', { X: 'stalk', Y: 'stalk', Z: 'stalk', FB: 'kick', RB: { run: 'power' } }, { id: 'lib-power', carrier: 'RB', dir: 1, scheme: 'gap', pull: ['LG'], tags: ['gap'] }),
    { family: 'Pro run', known: 'Gap-scheme bread and butter of pro-style teams such as Stanford under Jim Harbaugh and David Shaw.', about: 'Down blocks on the playside, the fullback kicks out the end and the backside guard pulls through the hole for the linebacker.', beats: 'Even fronts, undersized defenses', weak: 'Spill defenses and slanting lines' }),
  L(offense('Counter', 'Ace 2TE', 'run', { X: 'stalk', Z: 'stalk', F: { name: 'pull', pts: [[MID - 4.5, -2.5], [MID + 5.5, -1.8], [MID + 6.5, 1]], end: 'block' }, Y: 'stalk', RB: { run: 'counter' } }, { id: 'lib-counter', carrier: 'RB', dir: 1, scheme: 'gap', pull: ['LG'], tags: ['gap'] }),
    { family: 'Pro run', known: 'Counter Trey, made famous by Joe Gibbs\' Redskins and Tom Osborne\'s Nebraska.', about: 'A counter step sells one direction while the backside guard and tight end pull to lead the back the other way.', beats: 'Fast-flowing linebackers', weak: 'Disciplined backside defenders' }),
  L(offense('Power Read', 'Gun 2x2', 'run', { X: 'stalk', H: 'stalk', Y: 'stalk', Z: 'stalk', RB: { name: 'sweep', pts: [[MID - 5, -5.2], [MID - 11, -3]], end: 'arrow' }, QB: { run: 'power' } }, { id: 'lib-powerread', carrier: 'QB', dir: 1, scheme: 'gap', pull: ['LG'], tags: ['QB run'] }),
    { family: 'Spread run', known: 'A QB-run staple of Gus Malzahn\'s Auburn and Urban Meyer\'s Ohio State.', about: 'The back runs a sweep to hold the edge while the quarterback follows the pulling guard inside: power with a quarterback as the ball carrier.', beats: 'Edge defenders who chase the sweep', weak: 'Squeeze-and-scrape defenses' }),
  L(offense('Midline', 'Flexbone', 'run', { X: 'stalk', H: 'stalk', Y: 'stalk', Z: 'stalk', FB: { run: 'dive' } }, { id: 'lib-midline', carrier: 'FB', dir: 1, tags: ['option'] }),
    { family: 'Option', known: 'Flexbone triple option of Paul Johnson\'s Georgia Tech, Navy, Army and Air Force.', about: 'The fullback hits straight downhill through the A gap while the quarterback reads the defensive tackle. It punishes defenses that widen to stop the perimeter.', beats: 'Wide fronts, slanting tackles', weak: 'Stout nose tackles and a plugged A gap' }),
  L(offense('Bubble RPO', 'Gun Trips Rt', 'rpo', { X: 'stalk', H: 'bubble', Y: 'stalk', Z: 'stalk', RB: { run: 'inside zone' } }, { id: 'lib-bubble', carrier: 'RB', dir: -1, reads: ['H'], tags: ['RPO'] }),
    { family: 'Spread RPO', known: 'A spread RPO staple across college football.', about: 'Inside zone with a bubble screen attached. The quarterback counts the box: too many defenders inside, he throws the bubble to the trips side; otherwise he hands it off.', beats: 'Defenses that overload the box', weak: 'Defenses that keep a numbers match outside' }),
  L(offense('Glance RPO', 'Gun 2x2', 'rpo', { X: 'glance', H: 'stalk', Y: 'stalk', Z: 'stalk', RB: { run: 'inside zone' } }, { id: 'lib-glance', carrier: 'RB', dir: 1, reads: ['X'], tags: ['RPO'] }),
    { family: 'Spread RPO', known: 'A spread RPO popular with Power Five offenses.', about: 'Inside zone paired with a skinny post (glance). When the safety or linebacker fills the run, the glance opens behind him.', beats: 'Cover 1 and Cover 3 with a run-fit safety', weak: 'Two-high shells with patient safeties' }),
  // defenses
  L(defense('Cover 3 Sky', '4-2-5 Nickel', 'Cover 3 Sky', { id: 'lib-c3', coverage: 'Cover 3 Sky' }),
    { family: 'Single-high', known: 'One of the most common base coverages in college football.', about: 'Three deep (two corners and the free safety) and four underneath; the strong safety rotates down into the curl-flat.', beats: 'Runs, with an extra defender in the box', weak: 'Four verticals, flood and seam routes' }),
  L(defense('Cover 2', '4-2-5 Nickel', 'Cover 2', { id: 'lib-c2', coverage: 'Cover 2' }),
    { family: 'Two-high', known: 'The base two-high zone shell.', about: 'Two safeties split the deep field in halves while five defenders, including squatting corners, take the underneath zones.', beats: 'Quick outs, hitches, deep outside throws', weak: 'Smash, the deep middle and the hole between corner and safety' }),
  L(defense('Tampa 2', '4-3 Over', 'Tampa 2', { id: 'lib-tampa2', coverage: 'Tampa 2' }),
    { family: 'Two-high', known: 'Monte Kiffin\'s defense at Tampa Bay, later used by him at Tennessee and USC.', about: 'Cover 2 with the middle linebacker running to the deep middle, which closes the seam that hurts normal Cover 2.', beats: 'Seams, deep crossers', weak: 'Runs against a light box, and the curl window' }),
  L(defense('Cover 4 Quarters', '4-2-5 Nickel', 'Cover 4', { id: 'lib-c4', coverage: 'Cover 4' }),
    { family: 'Two-high', known: 'The quarters defenses of Gary Patterson\'s TCU 4-2-5 and Pat Narduzzi\'s Michigan State.', about: 'Four deep defenders each take a quarter of the field, with the safeties reading the slot receivers so they can fill against the run.', beats: 'Four verticals, play-action', weak: 'Flat and curl-flat throws, and smash-style high-lows' }),
  L(defense('Match Quarters', '4-2-5 Nickel', 'Match Quarters', { id: 'lib-c7', coverage: 'Match Quarters' }),
    { family: 'Pattern match', known: 'Nick Saban\'s pattern-matching coverages at Alabama.', about: 'Corners lock onto #1 while the safeties and underneath defenders match routes in their area: zone landmarks with man rules.', beats: 'Route combinations that beat pure zone', weak: 'Rubs and mesh concepts that confuse the hand-offs' }),
  L(defense('Cover 1 Robber', '4-2-5 Nickel', 'Cover 1 Robber', { id: 'lib-c1', coverage: 'Cover 1 Robber' }),
    { family: 'Man', known: 'Man-free with a robber sitting in the middle.', about: 'Man coverage on every eligible receiver, one deep free safety and a robber who reads the quarterback for in-breaking routes.', beats: 'Crossers, digs, quick game', weak: 'Rubs and double moves' }),
  L(defense('Cover 0 Blitz', '4-2-5 Nickel', 'Cover 0', { id: 'lib-c0', coverage: 'Cover 0' }),
    { family: 'Pressure', known: 'All-out pressure.', about: 'Six rushers and pure man on everyone else, with no safety deep. The ball has to come out before the free rusher gets home.', beats: 'Slow-developing pass plays, runs', weak: 'Hot throws, slants and any missed tackle' }),
  L(defense('2-Man', '4-2-5 Nickel', '2-Man', { id: 'lib-2man', coverage: '2-Man' }),
    { family: 'Man', known: 'Two-deep man under, a third-down favourite.', about: 'Trail man underneath with two safeties over the top, so defenders can play aggressively on short routes.', beats: 'Third-and-medium passing', weak: 'Quarterback runs, since everyone turns his back' }),
  L(defense('Fire Zone', '3-4 Okie', { LE: 'rush', NT: 'rush', RE: 'rush', RO: 'rush', RI: 'rush', LO: 'cfL', LI: 'hookM', RS: 'cfR', LC: 'deepL3', RC: 'deepR3', LS: 'deepM3' }, { id: 'lib-firezone', coverage: 'Fire zone 3-under 3-deep' }),
    { family: 'Pressure', known: 'The zone blitz popularised by Dick LeBeau, now a staple of college 3-4 defenses.', about: 'Five rushers, including a linebacker, while an outside linebacker drops: three deep and three underneath behind a pressure the line does not expect.', beats: 'Hot reads against man, slide protections', weak: 'Quick throws into the vacated hook' }),
  L(defense('3-3-5 Drop 8', '3-3-5 Tite', { LE: 'rush', NT: 'rush', RE: 'rush', LC: 'cfL', RC: 'cfR', W: 'hookL', M: 'hookM', B: 'hookR', LS: 'deepL3', MS: 'deepM3', RS: 'deepR3' }, { id: 'lib-drop8', coverage: '3-high drop 8' }),
    { family: 'Three-high', known: 'Jon Heacock and Matt Campbell\'s Iowa State three-high defense, copied across the Big 12.', about: 'Only three rushers; eight defenders drop, with three safeties deep. It takes away explosive passes and makes offenses drive the field.', beats: 'Air Raid passing, deep shots', weak: 'Patient run games and long drives' })
];
export const libById = id => LIBRARY.find(p => p.id === id);

// ---------- starter playbooks ----------
const clone = o => JSON.parse(JSON.stringify(o));
const fromLib = (...ids) => ids.map(id => { const p = clone(libById(id)); delete p.lib; delete p.info; p.id = uid(p.side === 'O' ? 'o' : 'd'); p.from = id; return p; });
export const TEMPLATES = {
  'Air Raid': { about: 'Four-wide spread built on mesh, shallow and four verticals.', plays: () => fromLib('lib-mesh', 'lib-4verts', 'lib-ycross', 'lib-shallow', 'lib-stick', 'lib-snag', 'lib-iz') },
  'Spread RPO': { about: 'Zone runs with RPOs and quarterback runs attached.', plays: () => fromLib('lib-iz', 'lib-bubble', 'lib-glance', 'lib-powerread', 'lib-stick', 'lib-dagger') },
  'Pro-style': { about: 'Under-center gap runs with play-action shots.', plays: () => fromLib('lib-power', 'lib-counter', 'lib-oz', 'lib-sail', 'lib-smash', 'lib-dagger') },
  'Flexbone option': { about: 'Triple-option run game with a few passes off it.', plays: () => fromLib('lib-midline', 'lib-counter', 'lib-4verts') },
  '4-2-5 defense': { about: 'TCU-style nickel: quarters base with pressure and man calls.', plays: () => fromLib('lib-c4', 'lib-c7', 'lib-c3', 'lib-c1', 'lib-2man', 'lib-c0') },
  '3-4 pressure defense': { about: 'Okie front with fire zones and two-high changeups.', plays: () => fromLib('lib-firezone', 'lib-c3', 'lib-c2', 'lib-tampa2', 'lib-drop8') },
  Blank: { about: 'Start from nothing.', plays: () => [] }
};
export function newPlay(side, formationOrFront) {
  if (side === 'O') {
    const f = formationOrFront || 'Gun 2x2';
    return { id: uid('o'), name: 'New play', side: 'O', kind: 'pass', formation: f, players: FORMATIONS[f]().map((p, i) => ({ id: 'o' + (i + 1), ...p, route: OL_POS.has(p.pos) ? block(p, 0, -1.2) : undefined })), reads: [], carrier: null, tags: [], notes: '' };
  }
  const f = formationOrFront || '4-2-5 Nickel';
  const d = defense('New defense', f, {}, {});
  applyCoverage(d, 'Cover 3 Sky');
  return d;
}
export { clone, offense, defense };
