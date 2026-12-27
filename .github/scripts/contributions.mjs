// Draws the contribution graph as a small 3D city: one block per day, taller on busier days.
// Usage: node contributions.mjs <github-user> <output-dir>
// Uses GITHUB_TOKEN when it is set, otherwise reads the public contributions page.
import fs from 'node:fs';
import path from 'node:path';

const [user, out] = process.argv.slice(2);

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
const utc = d => new Date(`${d}T00:00:00Z`);
const first = utc(days[0].date);
const offset = first.getUTCDay();

// One step along a week (U) and along a day (V), the block size, and the height for each level.
const U = [15, 1.9], V = [-7, 6.4], SIZE = 0.86, HEIGHT = [2, 13, 28, 46, 68];
const blocks = days.map(d => {
  const n = Math.round((utc(d.date) - first) / 864e5) + offset;
  return { level: d.level, col: Math.floor(n / 7), row: n % 7 };
}).sort((a, b) => a.row + a.col - (b.row + b.col) || a.row - b.row); // back to front
const cols = Math.max(...blocks.map(b => b.col)) + 1;
const left = (880 - cols * U[0] - 7 * V[0]) / 2, top = 74;

function draw(colours) {
  const city = blocks.map(({ level, col, row }) => {
    const x = left + col * U[0] + row * V[0], y = top + col * U[1] + row * V[1], h = HEIGHT[level];
    const at = (u, v, z) => `${(x + SIZE * (u * U[0] + v * V[0])).toFixed(1)} ${(y + SIZE * (u * U[1] + v * V[1]) - z).toFixed(1)}`;
    const face = (fill, ...points) => `<path fill="${fill}" d="M${points.join('L')}z"/>`;
    const [roof, front, side] = colours[level];
    return face(front, at(0, 1, h), at(1, 1, h), at(1, 1, 0), at(0, 1, 0))
      + face(side, at(1, 0, h), at(1, 1, h), at(1, 1, 0), at(1, 0, 0))
      + face(roof, at(0, 0, h), at(1, 0, h), at(1, 1, h), at(0, 1, h));
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 226" role="img" aria-label="GitHub contributions over the past year, drawn as a 3D city">${city}</svg>`;
}

fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'contributions-dark.svg'), draw([
  ['#263040', '#1a2230', '#141b26'], ['#4a6fb0', '#2c4778', '#213659'], ['#5f93ea', '#3a62a8', '#2b4a80'], ['#8bb8ff', '#4f83d6', '#3a64a8'], ['#d5e6ff', '#7fb0fb', '#5a8bd8'],
]));
fs.writeFileSync(path.join(out, 'contributions-light.svg'), draw([
  ['#e9edf3', '#d5dce5', '#c6cfda'], ['#bcd4fb', '#94b6ec', '#7ea2dc'], ['#8ab4f8', '#5f8fe0', '#4c7acb'], ['#5a90ee', '#356bcd', '#2857ae'], ['#2f66d0', '#1b479f', '#143781'],
]));
console.log(`${total} contributions, ${days.length} days`);
