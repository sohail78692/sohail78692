// Draws the contribution graph as a small 3D city: one block per day, taller on busier days.
// Usage: node contributions.mjs <github-user> <output-dir>
// Uses GITHUB_TOKEN when it is set, otherwise reads the public contributions page.
//
// GitHub shows README images without any hover, so in the README the busiest days take turns
// lighting up with their date and count. Opened on its own, the same image reacts to hover.
import fs from 'node:fs';
import path from 'node:path';

const [user, out] = process.argv.slice(2);

async function fromApi(token) {
  const query = 'query($u:String!){user(login:$u){contributionsCollection{contributionCalendar{weeks{contributionDays{date contributionLevel contributionCount}}}}}}';
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables: { u: user } }),
  });
  const json = await res.json();
  const cal = json.data?.user?.contributionsCollection?.contributionCalendar;
  if (!cal) throw new Error(`GitHub API returned no calendar: ${res.status} ${JSON.stringify(json.errors ?? '')}`);
  const level = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
  return cal.weeks.flatMap(w => w.contributionDays.map(d => ({ date: d.date, level: level[d.contributionLevel], count: d.contributionCount })));
}

async function fromPage() {
  const html = await (await fetch(`https://github.com/users/${user}/contributions`)).text();
  const counts = new Map([...html.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>\s*(No|[\d,]+) contribution/g)].map(m => [m[1], m[2] === 'No' ? 0 : +m[2].replace(/,/g, '')]));
  const days = [...html.matchAll(/<td[^>]*data-date="([\d-]+)"[^>]*>/g)].map(([tag, date]) => ({
    date, level: +tag.match(/data-level="(\d)"/)[1], count: counts.get(tag.match(/ id="([^"]+)"/)[1]),
  }));
  if (!days.length || days.some(d => d.count === undefined)) throw new Error('Could not read the contributions page');
  return days.sort((a, b) => a.date.localeCompare(b.date));
}

const days = process.env.GITHUB_TOKEN ? await fromApi(process.env.GITHUB_TOKEN) : await fromPage();
const utc = d => new Date(`${d}T00:00:00Z`);
const say = (d, options) => utc(d).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
const first = utc(days[0].date);
const offset = first.getUTCDay();

// One step along a week (U) and along a day (V), the block size, and the height for each level.
const U = [15, 1.9], V = [-7, 6.4], SIZE = 0.86, HEIGHT = [2, 13, 28, 46, 68];
const placed = new Map(days.map(d => [Math.round((utc(d.date) - first) / 864e5) + offset, d]));
const cols = Math.ceil((Math.max(...placed.keys()) + 1) / 7);
// Every week gets all seven tiles, so the first and last weeks have solid ground too.
const blocks = Array.from({ length: cols * 7 }, (_, n) => ({ level: 0, ...placed.get(n), col: Math.floor(n / 7), row: n % 7 }))
  .sort((a, b) => a.row + a.col - (b.row + b.col) || a.row - b.row); // back to front
const left = (880 - cols * U[0] - 7 * V[0]) / 2, top = 74;

// The days that take turns in the README, in date order.
const SHOW = 8, EACH = 3;
const tour = [...days].filter(d => d.count).sort((a, b) => b.count - a.count).slice(0, SHOW);
const busiest = tour[0]?.date;
tour.sort((a, b) => a.date.localeCompare(b.date));

const months = blocks.filter(b => b.date?.endsWith('-01') && b.col < cols - 1)
  .map(b => `<text x="${(left + b.col * U[0] + 7 * V[0]).toFixed(1)}" y="${(top + b.col * U[1] + 7 * V[1] + 24).toFixed(1)}">${say(b.date, { month: 'short' }).slice(0, 3)}</text>`).join('');

function draw({ page, ink, mute, lit, colours }) {
  const label = d => `<text class="d" x="868" y="26">${say(d.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</text><text class="n" x="868" y="60">${d.count || 'No'} contribution${d.count === 1 ? '' : 's'}</text>`;
  const city = blocks.map(b => {
    const x = left + b.col * U[0] + b.row * V[0], y = top + b.col * U[1] + b.row * V[1], h = HEIGHT[b.level];
    const at = (u, v, z) => `${(x + SIZE * (u * U[0] + v * V[0])).toFixed(1)} ${(y + SIZE * (u * U[1] + v * V[1]) - z).toFixed(1)}`;
    const face = (name, fill, ...points) => `<path class="${name}" fill="${fill}" d="M${points.join('L')}z"/>`;
    const block = ([roof, front, side]) => face('f', front, at(0, 1, h), at(1, 1, h), at(1, 1, 0), at(0, 1, 0))
      + face('s', side, at(1, 0, h), at(1, 1, h), at(1, 1, 0), at(1, 0, 0))
      + face('r', roof, at(0, 0, h), at(1, 0, h), at(1, 1, h), at(0, 1, h));
    if (!b.date) return block(colours[0]);
    const turn = tour.findIndex(d => d.date === b.date);
    const glow = turn < 0 ? '' : `<g class="t${b.date === busiest ? ' top' : ''}" style="animation-delay:${turn * EACH}s">${block(lit)}${label(b)}</g>`;
    return `<g class="b">${block(colours[b.level])}${glow}<g class="h">${label(b)}</g></g>`;
  }).join('');
  const on = 100 / tour.length;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 250" role="img" aria-label="GitHub contributions over the past year, drawn as a 3D city">
<style>text{font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif}.m{font-size:17px;fill:${mute}}.d{font-size:23px;fill:${mute};text-anchor:end}.n{font-size:32px;font-weight:700;fill:${ink};text-anchor:end}
.h{display:none;pointer-events:none}.t{opacity:0;animation:t ${tour.length * EACH}s linear infinite}
@keyframes t{0%{opacity:0}${(on * .08).toFixed(2)}%,${(on * .92).toFixed(2)}%{opacity:1}${on.toFixed(2)}%,100%{opacity:0}}
.b:hover .r{fill:${lit[0]}}.b:hover .f{fill:${lit[1]}}.b:hover .s{fill:${lit[2]}}.b:hover .h{display:inline}svg:hover .t{visibility:hidden}
@media(prefers-reduced-motion:reduce){.t{animation:none}.top{opacity:1}}
/* only true when the image is opened on its own */
@media(max-aspect-ratio:5/2){svg{background:${page}}}</style>
${city}<g class="m">${months}</g></svg>`;
}

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'contributions-dark.svg'), draw({
  page: '#0d1117', ink: '#ffffff', mute: '#9aa4b2', lit: ['#ffe2a8', '#ffb84d', '#d98f24'],
  colours: [['#263040', '#1a2230', '#141b26'], ['#4a6fb0', '#2c4778', '#213659'], ['#5f93ea', '#3a62a8', '#2b4a80'], ['#8bb8ff', '#4f83d6', '#3a64a8'], ['#d5e6ff', '#7fb0fb', '#5a8bd8']],
}));
fs.writeFileSync(path.join(out, 'contributions-light.svg'), draw({
  page: '#ffffff', ink: '#0b0d12', mute: '#59636e', lit: ['#ffc55c', '#f29a1f', '#c97708'],
  colours: [['#e9edf3', '#d5dce5', '#c6cfda'], ['#bcd4fb', '#94b6ec', '#7ea2dc'], ['#8ab4f8', '#5f8fe0', '#4c7acb'], ['#5a90ee', '#356bcd', '#2857ae'], ['#2f66d0', '#1b479f', '#143781']],
}));
console.log(`${days.length} days, shown in turn: ${tour.map(d => `${d.date} (${d.count})`).join(', ')}`);
