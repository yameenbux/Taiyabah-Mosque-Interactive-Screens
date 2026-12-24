/* Pull the timetable from the app repo, which build.py names as the source.
 *
 *   node scripts/sync-timetable.mjs           write any changes
 *   node scripts/sync-timetable.mjs --dry-run report, change nothing
 *
 * The drift guard in tests/source.test.mjs SAYS when the copy is stale. This
 * is what makes it current. Together they close the hole that let the wall
 * screens show Fajr jamāʿah at 7:15 for six days in December 2026 while every
 * phone in the building said 7:45.
 *
 * IT DOES NOT COMMIT, AND IT MUST NOT. These files decide what a television
 * in a prayer hall tells people about when to pray. The workflow opens a pull
 * request so a person sees the diff before it reaches a TV; a bot pushing
 * straight to main would mean a mistake in the app repo arrives on the wall
 * at 2am with nobody awake. Build it, test it, show it, let somebody say yes.
 *
 * WHICH SOURCE IS STILL AN OPEN QUESTION. build.py says the app repo, so that
 * is what this uses, and one constant below is the whole of the decision. If
 * the platform becomes canonical — which is what MasjidOne sells — change
 * SOURCE and nothing else here needs to move.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = "https://raw.githubusercontent.com/yameenbux/Taiyabah-Mosque-App/main/data";
const dryRun = process.argv.includes("--dry-run");

const years = fs
  .readdirSync(path.join(ROOT, "data"))
  .map((f) => /^timetable-(\d{4})\.json$/.exec(f))
  .filter(Boolean)
  .map((m) => m[1])
  .sort();

if (years.length === 0) {
  console.error("No data/timetable-YYYY.json to sync. Nothing to do, which is suspicious.");
  process.exit(1);
}

/** Count the day-level differences, so the PR body can say what moved. */
function summarise(mineDoc, theirsDoc) {
  const mine = mineDoc.days ?? mineDoc;
  const theirs = theirsDoc.days ?? theirsDoc;
  const lines = [];
  for (const date of Object.keys(theirs).sort()) {
    const a = theirs[date];
    const b = mine[date];
    if (b === undefined) { lines.push(`${date}: added`); continue; }
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const parts = [];
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = a[key], y = b[key];
      if (JSON.stringify(x) === JSON.stringify(y)) continue;
      if (x && y && typeof x === "object") {
        for (const p of new Set([...Object.keys(x), ...Object.keys(y)]))
          if (x[p] !== y[p]) parts.push(`${key}.${p} ${y[p] ?? "—"} → ${x[p] ?? "—"}`);
      } else parts.push(`${key} ${JSON.stringify(y)} → ${JSON.stringify(x)}`);
    }
    lines.push(`${date}: ${parts.join("; ")}`);
  }
  for (const date of Object.keys(mine)) if (!(date in theirs)) lines.push(`${date}: removed upstream`);
  return lines;
}

let changed = 0;
const report = [];

for (const year of years) {
  const file = path.join(ROOT, `data/timetable-${year}.json`);
  const r = await fetch(`${SOURCE}/timetable-${year}.json`, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) {
    console.error(`Could not fetch ${year} from the app repo: HTTP ${r.status}. Stopping rather than guessing.`);
    process.exit(1);
  }
  const text = await r.text();
  let theirs;
  try { theirs = JSON.parse(text); }
  catch { console.error(`The app repo's ${year} is not valid JSON. Stopping.`); process.exit(1); }

  const mine = JSON.parse(fs.readFileSync(file, "utf8"));
  const lines = summarise(mine, theirs);
  if (lines.length === 0) { console.log(`${year}: already matches`); continue; }

  changed += lines.length;
  report.push(`### ${year} — ${lines.length} day${lines.length === 1 ? "" : "s"}`, "", ...lines.map((l) => `- ${l}`), "");
  console.log(`${year}: ${lines.length} day(s) differ`);
  for (const l of lines.slice(0, 10)) console.log(`   ${l}`);
  if (lines.length > 10) console.log(`   …and ${lines.length - 10} more`);

  if (!dryRun) fs.writeFileSync(file, text.endsWith("\n") ? text : text + "\n");
}

if (changed === 0) {
  console.log("\nNothing to sync.");
  process.exit(0);
}

if (dryRun) {
  console.log(`\n${changed} day(s) would change. Dry run, nothing written.`);
  process.exit(0);
}

fs.writeFileSync(path.join(ROOT, "sync-report.md"), report.join("\n"));
console.log(`\n${changed} day(s) written. Now run: python3 build.py && npm test`);
