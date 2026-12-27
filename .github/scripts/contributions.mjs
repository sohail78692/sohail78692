// Draws the contribution graph as warm lamp lights, in a dark and a light version.
// Usage: node contributions.mjs <github-user> <output-dir>
// Uses GITHUB_TOKEN when it is set, otherwise reads the public contributions page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [user, out] = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));

async function fromApi(token) {
  const query = 'query($u:String!){user(login:$u){contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionLevel}}}}}}';
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { u: user } }),
  });
  const json = await res.json();
  const cal = json.data?.user?.contributionsCollection?.contributionCalendar;
  if (!cal) throw new Error(`GitHub API returned no calendar: ${res.status} ${JSON.stringify(json.errors ?? '')}`);
  const level = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
  return { total: cal.totalContributions, days: cal.weeks.flatMap(w => w.contributionDays.map(d => ({ date: d.date, level: level[d.contributionLevel] }))) };
}

async function fromPage() {
  const html = await (await fetch(`https://github.com/users/${user}/contributions`)).text();
  const days = [...html.matchAll(/<td[^>]*data-date="([\d-]+)"[^>]*data-level="(\d)"/g)].map(m => ({ date: m[1], level: +m[2] }));
  const total = +(html.match(/([\d,]+)\s+contributions/)?.[1].replace(/,/g, '') ?? NaN);
  if (!days.length || Number.isNaN(total)) throw new Error('Could not read the contributions page');
  return { total, days: days.sort((a, b) => a.date.localeCompare(b.date)) };
}

const { total, days } = process.env.GITHUB_TOKEN ? await fromApi(process.env.GITHUB_TOKEN) : await fromPage();
const font = fs.readFileSync(path.join(here, 'allura-400.woff2')).toString('base64');
const utc = d => new Date(`${d}T00:00:00Z`);
const first = utc(days[0].date);
const offset = first.getUTCDay();

const STEP = 15.6, TOP = 104, R = [3.1, 4.3, 5.2, 6, 6.7];
const cells = days.map(d => {
  const n = Math.round((utc(d.date) - first) / 864e5) + offset;
  return { ...d, col: Math.floor(n / 7), row: n % 7 };
});
const cols = Math.max(...cells.map(c => c.col)) + 1;
const left = (880 - (cols - 1) * STEP) / 2;
const at = c => [(left + c.col * STEP).toFixed(1), (TOP + c.row * STEP).toFixed(1)];

const months = [];
for (const c of cells) {
  const name = utc(c.date).toLocaleString('en', { month: 'short', timeZone: 'UTC' });
  if (c.date.endsWith('-01') && c.col < cols - 1) months.push(`<text x="${at(c)[0]}" y="${TOP + 7 * STEP + 12}" text-anchor="middle">${name}</text>`);
}

function draw({ ink, mute, lights, glow }) {
  const dots = lights.map((fill, l) => `<g fill="${fill}">${cells.filter(c => c.level === l).map(c => `<circle cx="${at(c)[0]}" cy="${at(c)[1]}" r="${R[l]}"/>`).join('')}</g>`).join('');
  const halo = cells.filter(c => c.level > 2).map(c => `<circle cx="${at(c)[0]}" cy="${at(c)[1]}" r="${c.level === 4 ? 17 : 12}"/>`).join('');
  const lit = cells.filter(c => c.level).map(c => `<circle cx="${at(c)[0]}" cy="${at(c)[1]}" r="${R[c.level]}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 244" role="img" aria-label="${total.toLocaleString('en')} contributions in the last year">
<style>@font-face{font-family:Allura;src:url(data:font/woff2;base64,${font}) format('woff2')}
.h{font:50px Allura,cursive;fill:${ink}}.m{font:14px -apple-system,'Segoe UI',Roboto,Arial,sans-serif;fill:${mute}}
.s{animation:s 8s ease-in-out infinite}@keyframes s{0%{transform:translateX(-240px)}55%,100%{transform:translateX(900px)}}
@media(prefers-reduced-motion:reduce){.s{animation:none;opacity:0}}</style>
<defs><radialGradient id="g"><stop offset=".2" stop-color="${glow}" stop-opacity=".5"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>
<linearGradient id="b"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<clipPath id="c">${lit}</clipPath></defs>
<text class="h" x="440" y="56" text-anchor="middle">${total.toLocaleString('en')} contributions this past year</text>
<g fill="url(#g)">${halo}</g>${dots}
<g clip-path="url(#c)"><rect class="s" y="${TOP - 10}" width="220" height="${7 * STEP + 10}" fill="url(#b)"/></g>
<g class="m">${months.join('')}</g></svg>`;
}

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'contributions-dark.svg'), draw({ ink: '#ffffff', mute: '#9aa4b2', glow: '#ffb84d', lights: ['#1c232e', '#6b4b1c', '#b87a26', '#f2a93b', '#ffdf9e'] }));
fs.writeFileSync(path.join(out, 'contributions-light.svg'), draw({ ink: '#0b0d12', mute: '#59636e', glow: '#ffc766', lights: ['#e6eaef', '#ffdc9c', '#ffbd4a', '#ee9412', '#b45f06'] }));
console.log(`${total} contributions, ${days.length} days`);
