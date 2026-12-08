const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.join(__dirname, '../lib/workforceMonthReview.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const subject = new Module(filename, module);
subject._compile(compiled, filename);
const { reviewWorkforceMonth } = subject.exports;

const february = { year: 2028, month: 2, revision: 0, status: 'draft' };
const day = (number, { reviewed = true, warnings = [] } = {}) => ({
  date: `2028-02-${String(number).padStart(2, '0')}`,
  revision: 1,
  warnings,
  payload: { reviewed },
});

test('a leap-year month needs a saved, reviewed, warning-free day on every date', () => {
  const review = reviewWorkforceMonth({
    ...february,
    days: [
      day(1, { warnings: ['Site: 0/2 MD assigned.'] }),
      day(2, { reviewed: false }),
      ...Array.from({ length: 26 }, (_, index) => day(index + 3)),
    ],
  });
  assert.equal(review.daysInMonth, 29);
  assert.deepEqual(review.totals, { missing: 1, unreviewed: 1, warning: 1, reviewed: 26 });
  assert.deepEqual(review.exceptions.map(({ day, state }) => [day, state]), [
    [1, 'warning'], [2, 'unreviewed'], [29, 'missing'],
  ]);
  assert.equal(review.canMarkReady, false);
  assert.equal(reviewWorkforceMonth({
    ...february,
    days: Array.from({ length: 29 }, (_, index) => day(index + 1)),
  }).canMarkReady, true);
});
