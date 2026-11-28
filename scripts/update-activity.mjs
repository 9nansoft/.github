// Builds the activity section of profile/README.md and the weekly chart SVG.
//
// Private repositories are only ever counted in totals: their names, commit
// messages and authors never appear in the output, because the profile is public.
// Forks are skipped in the counts so upstream commits are not credited to us.
//
// Needs GITHUB_TOKEN with read access to every repository in the org
// (Contents: read, Metadata: read). Run: node scripts/update-activity.mjs

import { readFile, writeFile } from "node:fs/promises";

const ORG = process.env.ORG || "9nansoft";
const WEEKS = 12;
const README = new URL("../profile/README.md", import.meta.url);
const SVG = new URL("../profile/activity.svg", import.meta.url);
const START = "<!-- ACTIVITY:START -->";
const END = "<!-- ACTIVITY:END -->";
const BOT = /\[bot\]$/;

const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error("GITHUB_TOKEN is not set");

async function api(path) {
  const out = [];
  let url = path.startsWith("http") ? path : `https://api.github.com${path}`;
  while (url) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (res.status === 409) return out; // empty repository
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    const body = await res.json();
    if (!Array.isArray(body)) return body;
    out.push(...body);
    url = res.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
  }
  return out;
}

const DAY = 86_400_000;
const now = new Date();
// Weeks start on Monday (UTC); the last bucket is the current week.
const weekStart = (d) => {
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
};
const firstWeek = weekStart(now) - (WEEKS - 1) * 7 * DAY;
const since30 = now.getTime() - 30 * DAY;

const repos = (await api(`/orgs/${ORG}/repos?type=all&per_page=100`)).filter((r) => !r.archived);

const weekly = new Array(WEEKS).fill(0);
const languages = {};
let commits30 = 0;
const activeRepos30 = new Set();
const authors30 = new Set();
const publicRecent = [];

for (const repo of repos) {
  if (repo.fork) continue;
  const list = await api(
    `/repos/${ORG}/${repo.name}/commits?since=${new Date(firstWeek).toISOString()}&per_page=100`,
  );
  for (const c of list) {
    const login = c.author?.login ?? c.commit.author?.email ?? "unknown";
    if (BOT.test(login)) continue;
    const date = new Date(c.commit.author?.date ?? c.commit.committer.date);
    const i = Math.floor((weekStart(date) - firstWeek) / (7 * DAY));
    if (i >= 0 && i < WEEKS) weekly[i]++;
    if (date.getTime() >= since30) {
      commits30++;
      activeRepos30.add(repo.name);
      authors30.add(login);
    }
    if (repo.visibility === "public" && repo.name !== ".github") {
      publicRecent.push({
        repo: repo.name,
        message: c.commit.message.split("\n")[0],
        url: c.html_url,
        date,
      });
    }
  }
  for (const [lang, bytes] of Object.entries(await api(`/repos/${ORG}/${repo.name}/languages`))) {
    languages[lang] = (languages[lang] ?? 0) + bytes;
  }
}

const publicRepos = repos
  .filter((r) => r.visibility === "public" && r.name !== ".github")
  .sort((a, b) => b.pushed_at.localeCompare(a.pushed_at));

// ---- chart -----------------------------------------------------------------

const fmt = (t) =>
  new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const esc = (s) =>
  s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);

function chart() {
  const W = 720, H = 220, L = 36, R = 12, T = 28, B = 32;
  const max = Math.max(1, ...weekly);
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const slot = (W - L - R) / WEEKS;
  const bar = slot * 0.62;
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const grid = [0, top / 2, top]
    .map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>` +
      `<text class="axis" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`)
    .join("");
  const bars = weekly
    .map((v, i) => {
      const x = L + i * slot + (slot - bar) / 2;
      const h = Math.max(v ? 2 : 0, y(0) - y(v));
      const label = i % 2 === (WEEKS - 1) % 2
        ? `<text class="axis" x="${x + bar / 2}" y="${H - B + 16}" text-anchor="middle">${fmt(firstWeek + i * 7 * DAY)}</text>`
        : "";
      return `<rect class="bar" x="${x}" y="${y(0) - h}" width="${bar}" height="${h}" rx="3"><title>${v} commits</title></rect>` +
        (v ? `<text class="val" x="${x + bar / 2}" y="${y(0) - h - 5}" text-anchor="middle">${v}</text>` : "") +
        label;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Commits per week, last ${WEEKS} weeks">
<style>
  text { font: 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  .title { font-size: 13px; font-weight: 600; fill: #1f2328; }
  .axis { fill: #59636e; }
  .val { fill: #1f2328; font-size: 10px; }
  .grid { stroke: #d1d9e0; stroke-width: 1; }
  .bar { fill: #2f81f7; }
  @media (prefers-color-scheme: dark) {
    .title, .val { fill: #f0f6fc; }
    .axis { fill: #9198a1; }
    .grid { stroke: #3d444d; }
  }
</style>
<text class="title" x="${L}" y="16">Commits per week · all repositories</text>
${grid}${bars}
</svg>
`;
}

// ---- markdown --------------------------------------------------------------

const totalBytes = Object.values(languages).reduce((a, b) => a + b, 0) || 1;
const topLangs = Object.entries(languages)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 6)
  .map(([name, bytes]) => `${name} ${((bytes / totalBytes) * 100).toFixed(1)}%`)
  .join(" · ");

const recent = publicRecent
  .sort((a, b) => b.date - a.date)
  .slice(0, 5)
  .map((c) => `- \`${c.date.toISOString().slice(0, 10)}\` **${c.repo}** — [${esc(c.message)}](${c.url})`);

const updated = now.toLocaleString("th-TH", {
  timeZone: "Asia/Bangkok",
  dateStyle: "medium",
  timeStyle: "short",
});

const section = [
  START,
  "## 📈 ความเคลื่อนไหว",
  "",
  "| 30 วันที่ผ่านมา | |",
  "|---|---|",
  `| Commits | **${commits30}** |`,
  `| Repositories ที่มีการพัฒนา | **${activeRepos30.size}** จากทั้งหมด ${repos.length} |`,
  `| ผู้พัฒนา | **${authors30.size}** คน |`,
  "",
  `<p align="center"><img src="./activity.svg" alt="Commits per week, last ${WEEKS} weeks" width="720"></p>`,
  "",
  `**ภาษาที่ใช้:** ${topLangs || "–"}`,
  "",
  "### 🌐 โปรเจกต์สาธารณะ",
  "",
  ...(publicRepos.length
    ? publicRepos.map((r) => `- [**${r.name}**](${r.html_url})${r.description ? ` — ${esc(r.description)}` : ""}`)
    : ["_ยังไม่มี_"]),
  "",
  ...(recent.length ? ["### 🕒 อัปเดตล่าสุดในโปรเจกต์สาธารณะ", "", ...recent, ""] : []),
  `<sub>ตัวเลขนับรวมทุก repository ขององค์กร (ไม่นับ fork และ bot) · repository ส่วนตัวแสดงเป็นตัวเลขรวมเท่านั้น · อัปเดตอัตโนมัติ ${updated}</sub>`,
  END,
].join("\n");

const readme = await readFile(README, "utf8");
const a = readme.indexOf(START);
const b = readme.indexOf(END);
if (a < 0 || b < a) throw new Error(`markers ${START} / ${END} not found in profile/README.md`);
await writeFile(README, readme.slice(0, a) + section + readme.slice(b + END.length));
await writeFile(SVG, chart());

console.log(
  `repos=${repos.length} commits30=${commits30} active=${activeRepos30.size} authors=${authors30.size} weekly=${weekly.join(",")}`,
);
