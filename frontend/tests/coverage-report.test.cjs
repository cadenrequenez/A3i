const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');

const filename = path.join(__dirname, '../lib/coverageReport.ts');
const subject = new Module(filename, module);
subject._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, filename);
const { buildCoverageReport, coverageReportCsv, coverageTarget, getPlanForRole, isCoverageException } = subject.exports;

const rio = { id: 1, site_name: 'Rio Grande', staffing_requirements: { md: 2, crna: 1 } };
const month = {
  year: 2028,
  month: 2,
  revision: 9,
  status: 'draft',
  days: [],
};
const entry = (extra = {}) => ({
  key: 'md-1', name: 'Fictional A', kind: 'md', status: 'working', site_id: 1,
  home_site_id: 1, guest: false, note: '', ...extra,
});
const day = (number, entries, overrides = {}, reviewed = false) => ({
  date: `2028-02-${String(number).padStart(2, '0')}`, revision: 1, warnings: [],
  updated_at: '2028-02-01T00:00:00Z',
  payload: { entries, sites: overrides, reviewed, note: 'private test note' },
});

test('separates unknown dates and closures from known shortages', () => {
  const data = { ...month, days: [
    day(1, [entry()]),
    day(2, [entry({ site_id: 2 })]),
    day(3, [entry()], { 1: { closed: true, md: null, crna: null, note: '' } }),
    day(4, [], {}, true),
  ] };
  const report = buildCoverageReport(data, rio);
  assert.equal(report.totalDays, 29);
  assert.equal(report.savedDays, 3);
  assert.equal(report.reviewedDays, 1);
  assert.equal(report.closedDays, 1);
  assert.equal(report.gapDays, 2);
  assert.deepEqual(report.missing, { md: 3, crna: 2 });
  assert.deepEqual(report.rows.slice(0, 5).map((row) => row.state), [
    'Below target', 'Site plan unknown', 'Closed', 'Below target', 'Unsaved',
  ]);
  assert.equal(report.rows[1].md.planned, null);
  assert.equal(report.rows[2].closedWithAssignments, true);
  assert.equal(isCoverageException(report.rows[2]), true);
  assert.equal(isCoverageException(report.rows[4]), false);
});

test('uses explicit zero overrides and excludes conflicting or off assignments from coverage', () => {
  const overlap = [entry(), entry({ site_id: 2 }), entry({ key: 'md-2', name: 'Fictional B', status: 'off' })];
  assert.deepEqual(getPlanForRole(overlap, 1, 'md'), { planned: 0, hasConflict: true, hasAssignments: true });
  const annotation = [entry(), entry({ status: 'post_call' })];
  assert.deepEqual(getPlanForRole(annotation, 1, 'md'), { planned: 1, hasConflict: false, hasAssignments: true });
  const alias = [entry(), entry({ key: null, guest: true, name: 'fICTIonal A', status: 'off' })];
  assert.equal(getPlanForRole(alias, 1, 'md').planned, 0);
  assert.equal(coverageTarget(rio, { md: 0 }, 'md'), 0);
  assert.equal(coverageTarget(rio, { md: null }, 'md'), 2);
  const partial = { ...rio, staffing_requirements: { md: 1 } };
  const [row] = buildCoverageReport({ ...month, days: [day(1, [entry()])] }, partial).rows;
  assert.equal(row.state, 'Targets incomplete');
  assert.equal(row.crna.target, null);
});

test('CSV preserves all calendar rows, escapes the facility name, and omits names and notes', () => {
  const facility = { ...rio, site_name: '=Facility "A"' };
  const report = buildCoverageReport({ ...month, days: [day(1, [entry()])] }, facility);
  const csv = coverageReportCsv(facility, month, report.rows);
  assert.match(csv, /"'=Facility ""A"""/);
  assert.match(csv, /"2028-02-29"/);
  assert.match(csv, /"Unsaved"/);
  assert.doesNotMatch(csv, /Fictional A|private test note/);
});
