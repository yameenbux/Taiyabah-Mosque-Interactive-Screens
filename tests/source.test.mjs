/* The timetable on these TVs is a COPY. The app repo holds the source —
   build.py's own instructions already say so: "copy the app repo's
   data/timetable-YYYY.json into data/, run this, run npm test, commit."
   Nothing checked that the copy was still right, and on 24 December 2026 it
   had not been for six days: the wall screens said Fajr jamāʿah 7:15 while
   every phone in the building said 7:45, and Isha 7:30 pm against 6:30. Eleven
   values, 18–24 December, found by eye. This is the thing that notices.

   It compares whole day records, not just the times, because a wrong hijri
   date or a missing Jumuʿah is also a wrong screen.

   IT FETCHES, so it SKIPS when the source cannot be reached rather than
   failing somebody's offline run — a guard that cries wolf on a train gets
   switched off. CI is always online, which is where it actually bites:
   .github/workflows/timetable-source.yml runs it on every push and once a
   day, so a change made to the app and not to this repo surfaces within
   twenty-four hours instead of whenever somebody happens to look at a TV.

   It deliberately does NOT import ./helpers.mjs, which loads Playwright at
   module scope. This check is a JSON diff; making it drag a browser into CI
   would be the reason it eventually gets dropped. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = "https://raw.githubusercontent.com/yameenbux/Taiyabah-Mosque-App/main/data";

const years = fs
  .readdirSync(path.join(ROOT, "data"))
  .map((f) => /^timetable-(\d{4})\.json$/.exec(f))
  .filter(Boolean)
  .map((m) => m[1])
  .sort();

/** Every way one day can differ, in words a person can act on. */
function describe(date, mine, theirs) {
  const parts = [];
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const a = theirs[key];
    const b = mine[key];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if (a && b && typeof a === "object" && typeof b === "object") {
      for (const p of new Set([...Object.keys(a), ...Object.keys(b)]))
        if (a[p] !== b[p]) parts.push(`${key}.${p} app ${a[p] ?? "—"}, here ${b[p] ?? "—"}`);
    } else {
      parts.push(`${key} app ${JSON.stringify(a)}, here ${JSON.stringify(b)}`);
    }
  }
  return `${date}: ${parts.join("; ")}`;
}

for (const year of years) {
  test(`${year} timetable still matches the app repo, which is the source`, async (t) => {
    let source;
    try {
      const r = await fetch(`${SOURCE}/timetable-${year}.json`, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      source = await r.json();
    } catch (e) {
      t.skip(`cannot reach the app repo (${e.message}); this guard runs in CI`);
      return;
    }

    const ours = JSON.parse(fs.readFileSync(path.join(ROOT, `data/timetable-${year}.json`), "utf8"));
    const theirs = source.days ?? source;
    const mine = ours.days ?? ours;

    const missing = Object.keys(theirs).filter((d) => !(d in mine));
    const extra = Object.keys(mine).filter((d) => !(d in theirs));
    const differ = Object.keys(theirs).filter(
      (d) => d in mine && JSON.stringify(theirs[d]) !== JSON.stringify(mine[d]),
    );
    const total = missing.length + extra.length + differ.length;
    if (total === 0) return;

    const lines = [
      ...missing.slice(0, 5).map((d) => `${d}: in the app, absent here`),
      ...extra.slice(0, 5).map((d) => `${d}: here, absent from the app`),
      ...differ.slice(0, 8).map((d) => describe(d, mine[d], theirs[d])),
    ];
    assert.fail(
      `${total} day${total === 1 ? "" : "s"} of ${year} differ from the app repo. ` +
        `The TVs would show one set of times and the app another.\n` +
        lines.map((l) => "  " + l).join("\n") +
        (total > lines.length ? `\n  …and ${total - lines.length} more` : "") +
        `\n\nTo fix: copy data/timetable-${year}.json from the app repo, ` +
        `run python3 build.py, and commit all five changed files.`,
    );
  });
}
