// Builds data/scout/<season>.json: every FBS team's tendencies from CollegeFootballData.com play-by-play.
// Runs in GitHub Actions with the API key from the CFBD_KEY repository secret, so the key never reaches the site.
// Usage: CFBD_KEY=... node tools/build-scout.mjs [seasons=3]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { api, seasonWeeks, blankTeam, tally } from '../js/scout.js';

const key = process.env.CFBD_KEY;
if (!key) { console.log('CFBD_KEY is not set: skipping the scouting data build.'); process.exit(0); }
const DIR = new URL('../data/scout/', import.meta.url);
await mkdir(DIR, { recursive: true });
const now = new Date(), latest = now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
const count = Math.max(1, Math.min(10, Number(process.argv[2]) || 3));
const seasons = Array.from({ length: count }, (_, i) => latest - i);
const readJson = async f => { try { return JSON.parse(await readFile(new URL(f, DIR), 'utf8')); } catch { return null; } };

let calls = 0;
const get = async path => { calls++; return api(path, key); };
for (const year of seasons) {
  const old = await readJson(`${year}.json`);
  // a season is final once its data was fetched after the title game (mid-January)
  if (old && new Date(old.fetched) > new Date(Date.UTC(year + 1, 0, 25))) { console.log(`${year}: final, kept`); continue; }
  if (old && now - new Date(old.fetched) < 5 * 864e5) { console.log(`${year}: fetched recently, kept`); continue; }
  const fbs = (await get(`/teams/fbs?year=${year}`)).map(t => t.school).filter(Boolean);
  const teams = Object.fromEntries(fbs.map(t => [t, blankTeam(t, year)]));
  const games = Object.fromEntries(fbs.map(t => [t, new Set()]));
  const weeks = await seasonWeeks(year, key); calls++;
  let rows = 0;
  for (const w of weeks) {
    const plays = await get(`/plays?year=${year}&week=${w.week}&seasonType=${w.seasonType}`);
    rows += plays.length;
    for (const p of plays) for (const side of [p.offense, p.defense]) if (teams[side]) tally(teams[side], p, games[side]);
  }
  const out = { year, fetched: now.toISOString(), source: 'CollegeFootballData.com', teams: {} };
  for (const t of fbs) {
    const d = teams[t]; d.games = games[t].size; d.fetched = out.fetched;
    if (d.plays) out.teams[t] = d;
  }
  await writeFile(new URL(`${year}.json`, DIR), JSON.stringify(out));
  console.log(`${year}: ${weeks.length} weeks, ${rows} plays, ${Object.keys(out.teams).length} teams`);
}
const index = { built: now.toISOString(), seasons: [] };
for (const year of seasons) { const d = await readJson(`${year}.json`); if (d) index.seasons.push({ year, teams: Object.keys(d.teams).length, fetched: d.fetched }); }
await writeFile(new URL('index.json', DIR), JSON.stringify(index));
console.log(`index: ${index.seasons.map(s => s.year).join(', ')} · ${calls} API calls`);
