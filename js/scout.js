// Scouting from CollegeFootballData.com play-by-play: run/pass tendencies and results by situation.
// The user's own API key is kept in this browser and sent only to api.collegefootballdata.com.
import { successOf } from './sim.js';

const API = 'https://api.collegefootballdata.com';
export const KEY_STORE = 'gridironlab.cfbdKey', CACHE = 'gridironlab.scout';

async function api(path, key, signal) {
  let r;
  try { r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' }, signal }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new Error('Could not reach CollegeFootballData.com. Check your connection.'); }
  if (r.status === 401) throw new Error('CollegeFootballData refused the API key. Check it at collegefootballdata.com/key.');
  if (r.status === 429) throw new Error('CollegeFootballData is rate limiting this key. Wait a minute, then try again.');
  if (!r.ok) throw new Error(`CollegeFootballData answered with error ${r.status}.`);
  return r.json();
}
export async function fbsTeams(year, key) {
  const list = await api(`/teams/fbs?year=${year}`, key);
  return list.map(t => t.school).filter(Boolean).sort((a, b) => a.localeCompare(b));
}

export const BUCKETS = [
  ['all', 'All downs'], ['d1', '1st & 10+'], ['d1s', '1st & under 10'],
  ['d2s', '2nd & 1-3'], ['d2m', '2nd & 4-6'], ['d2l', '2nd & 7+'],
  ['d3s', '3rd & 1-3'], ['d3m', '3rd & 4-6'], ['d3l', '3rd & 7+'],
  ['d4', '4th down'], ['rz', 'Red zone (inside 20)'], ['gl', 'Goal to go'], ['tm', 'Last 2:00 of a half']
];
export const bucketName = k => (BUCKETS.find(b => b[0] === k) || [k, k])[1];
export function downBucket(down, dist) {
  if (down === 1) return dist >= 10 ? 'd1' : 'd1s';
  if (down === 4) return 'd4';
  const sz = dist <= 3 ? 's' : dist <= 6 ? 'm' : 'l';
  return 'd' + down + sz;
}
export function bucketsOf(down, dist, ytg, period, secs) {
  const out = ['all', downBucket(down, dist)];
  if (ytg <= 20) out.push('rz');
  if (dist >= ytg) out.push('gl');
  if ((period === 2 || period === 4) && secs <= 120) out.push('tm');
  return out;
}
export const classify = t => /rush/i.test(t || '') ? 'run' : /pass|sack|interception/i.test(t || '') ? 'pass' : null;
const blank = () => Object.fromEntries(BUCKETS.map(([k]) => [k, { n: 0, pass: 0, run: 0, yds: 0, passYds: 0, runYds: 0, succ: 0, expl: 0 }]));

export const blankTeam = (team, year) => ({ team, year, fetched: new Date().toISOString(), games: 0, plays: 0, off: blank(), def: blank() });
// Add one play-by-play row to a team's tendencies, if the team was on the field.
export function tally(out, p, games) {
  const kind = classify(p.playType);
  if (!kind || !p.down || p.down > 4) return;
  const side = p.offense === out.team ? 'off' : p.defense === out.team ? 'def' : null;
  if (!side) return;
  games?.add(p.gameId);
  const y = Number(p.yardsGained) || 0, ytg = Number(p.yardsToGoal) || 50, dist = Number(p.distance) || 10;
  const secs = (p.clock?.minutes ?? 15) * 60 + (p.clock?.seconds ?? 0);
  const succ = successOf(y, { down: p.down, dist, ytg });
  for (const b of bucketsOf(p.down, dist, ytg, p.period, secs)) {
    const a = out[side][b];
    a.n++; a[kind]++; a.yds += y; a[kind + 'Yds'] += y;
    if (succ) a.succ++;
    if (y >= (kind === 'run' ? 10 : 15)) a.expl++;
  }
  if (side === 'off') out.plays++;
}
export async function seasonWeeks(year, key, signal) {
  const cal = await api(`/calendar?year=${year}`, key, signal);
  const seen = new Set(), weeks = [];
  for (const w of cal) {
    if (w.seasonType !== 'regular' && w.seasonType !== 'postseason') continue;
    const id = w.seasonType + w.week;
    if (!seen.has(id)) { seen.add(id); weeks.push(w); }
  }
  return weeks;
}
export { api };

export async function scoutTeam(team, year, key, progress, signal) {
  const weeks = await seasonWeeks(year, key, signal);
  const out = blankTeam(team, year);
  const games = new Set();
  let done = 0;
  const one = async w => {
    const plays = await api(`/plays?year=${year}&week=${w.week}&seasonType=${w.seasonType}&team=${encodeURIComponent(team)}`, key, signal);
    for (const p of plays) tally(out, p, games);
    progress(++done / weeks.length);
  };
  // a few requests at a time, to stay friendly to the free API
  const queue = weeks.slice();
  await Promise.all([0, 1, 2].map(async () => { while (queue.length) await one(queue.shift()); }));
  out.games = games.size;
  if (!out.off.all.n && !out.def.all.n) throw new Error(`No plays found for ${team} in ${year}. Check the team name and season.`);
  return out;
}

export function loadCache() { try { return JSON.parse(localStorage.getItem(CACHE)) || {}; } catch (e) { return {}; } }
export function saveCache(c) { try { localStorage.setItem(CACHE, JSON.stringify(c)); return true; } catch (e) { return false; } }
