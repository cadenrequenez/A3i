const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");

function loadProjectModule(relativeFile) {
  const filename = path.join(__dirname, "../lib", relativeFile + ".ts");
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = new Module(filename, module);
  mod.require = name => name === "./coverageReport" ? loadProjectModule("coverageReport") : require(name);
  mod._compile(compiled, filename);
  return mod.exports;
}

const { previewCoverage, reviewRoster } = loadProjectModule("coverageScenario");

const facilities = [
  { id: 1, site_name: "Hospital", staffing_requirements: { crna: 2, md: 0 } },
  { id: 2, site_name: "Surgery center", staffing_requirements: { crna: 1 } },
  { id: 3, site_name: "Driscoll", staffing_requirements: { crna: 1 } },
];

function crna(name, key, siteId, status = "working") {
  return { kind: "crna", name, key, site_id: siteId, guest: key === null, home_site_id: null, note: "", status };
}

function day(entries, sites = {}) {
  return { date: "2026-02-01", warnings: [], revision: 1, updated_at: "", payload: { entries, sites, reviewed: false, note: "" } };
}

test("extra demand compares against saved overrides and charges only additional gap", () => {
  const saved = day([crna("Example", "crna-1", 1)], { 1: { closed: false, crna: 1, md: 0, note: "" } });
  const result = previewCoverage(facilities, 1, saved, { type: "extra", role: "crna", positions: 2 });
  assert.deepEqual(result.comparisons[0].baseline.crna, { assigned: 1, target: 1, gap: 0 });
  assert.deepEqual(result.comparisons[0].scenario.crna, { assigned: 1, target: 3, gap: 2 });
  assert.equal(result.additionalGap, 2);
  assert.equal(result.comparisons.length, 1);
  assert.equal(previewCoverage(facilities, 1, saved, { type: "extra", role: "crna", positions: 1.5 }), null);
});

test("an added day starts from explicit assumptions when the saved day is missing or closed", () => {
  const change = { type: "extra", role: "crna", positions: 2 };
  for (const saved of [undefined, day([], { 1: { closed: true, crna: null, md: null, note: "" } })]) {
    const result = previewCoverage(facilities, 1, saved, change);
    assert.equal(result.assumedNewCoverage, true);
    assert.equal(result.comparisons[0].baseline.crna.target, null);
    assert.deepEqual(result.comparisons[0].scenario.crna, { assigned: 0, target: 2, gap: 2 });
    assert.deepEqual(result.comparisons[0].scenario.md, { assigned: null, target: null, gap: null });
    assert.equal(result.additionalGap, 2);
  }
  const unknown = previewCoverage(facilities, 2, day([]), change);
  assert.equal(unknown.additionalGap, null);
  assert.deepEqual(unknown.comparisons[0].baseline.crna, { assigned: null, target: null, gap: null });
});

test("absence removes same roster ID across sites while preserving the recorded plan", () => {
  const saved = day([
    crna("Example", "crna-1", 1),
    crna("Second", "crna-2", 1),
    crna("Example", "crna-1", 2),
    crna("Same name but different key", "crna-3", 3),
  ]);
  const frozenSnapshot = structuredClone(saved);
  const result = previewCoverage(facilities, 1, saved, { type: "absence", entryIndex: 0 });
  assert.deepEqual(result.comparisons.map(row => row.facility.id), [1, 2]);
  assert.equal(result.comparisons[0].baseline.crna.assigned, 1);
  assert.equal(result.comparisons[0].scenario.crna.assigned, 1);
  assert.equal(result.comparisons[1].scenario.crna.gap, 1);
  assert.equal(result.additionalGap, 0);
  assert.deepEqual(saved, frozenSnapshot);

  const one = previewCoverage(facilities, 1, day([crna("Example", "crna-1", 1)]), { type: "absence", entryIndex: 0 });
  assert.equal(one.additionalGap, 1);
});

test("roster review distinguishes saved conflicts and missing availability records", () => {
  const settings = {
    revision: 1,
    rosters: {},
    crnas: [
      { name: "Example", key: "crna-1", active: true },
      { name: "Second", key: "crna-2", active: true },
      { name: "Former", key: "crna-4", active: false },
    ],
    site_crnas: { 3: [{ name: "Dedicated", key: "crna-3", active: true }] },
  };
  const saved = day([crna("EXAMPLE", null, 2), crna("Second", "crna-2", null, "off")]);
  const review = reviewRoster(settings, facilities[0], saved, "crna");
  assert.equal(review.length, 2);
  assert.deepEqual(review.map(item => item.reason), [
    "Already assigned in the saved plan.",
    "Marked off in the saved plan.",
  ]);
  const unverified = reviewRoster(settings, facilities[2], undefined, "crna");
  assert.deepEqual(unverified.map(item => [item.member.name, item.state]), [["Dedicated", "unverified"]]);
});
