const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.join(__dirname, '../lib/workforceHistoryDiff.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const subject = new Module(filename, module);
subject._compile(compiled, filename);
const { compareWorkforceAssignments } = subject.exports;

test('reports added, removed and reassigned clinicians without duplicates from reordering', () => {
  const sites = [{ id: 1, site_name: 'Main' }, { id: 2, site_name: 'West' }];
  const role = (name, key, status, site_id) => ({ kind: 'crna', name, key, status, site_id });
  const before = { entries: [
    role('A', 'a', 'working', 1), role('B', 'b', 'working', 1),
    role('C', 'c', 'working', 1), role('C', 'c', 'off', null),
  ] };
  const after = { entries: [
    role('C', 'c', 'off', null), role('A', 'a', 'working', 2),
    role('C', 'c', 'working', 1), role('D', 'd', 'post_call', 2),
  ] };
  assert.deepEqual(compareWorkforceAssignments(before, after, sites).map(({ name, previous, current }) => (
    [name, previous, current]
  )), [
    ['A', ['Working · Main'], ['Working · West']],
    ['B', ['Working · Main'], []],
    ['D', [], ['Post-call · West']],
  ]);
});
