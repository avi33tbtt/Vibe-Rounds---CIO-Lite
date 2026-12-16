'use strict';
// V2 / V3 and V4 / V5 comparison (M01c): one result table with both values and the difference, per group.
// Pure function, no page access. Check: node public/compare.js --selftest
(function (root) {
  const isNumber = v => v !== null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  // Numeric columns that name a group (a year, a code) rather than a measure
  const GROUP_NAME = /^(yr|age|code|(year|month)(_.*)?|.*_(yr|year|month|quarter|week|code|id|band|group))$/i;

  // a = plain run, b = enriched run (replies of /api/analytics/custom/run), names = ['v2', 'v3']. -> { columns, rows } or { error }
  function build(a, b, names) {
    if (a.columns.join('\u0000') !== b.columns.join('\u0000')) return { error: 'The two runs returned different columns.' };
    const all = [...a.rows, ...b.rows];
    const keys = a.columns.filter(c => GROUP_NAME.test(c) || all.some(r => r[c] !== null && !isNumber(r[c])));
    const values = a.columns.filter(c => !keys.includes(c));
    if (!values.length) return { error: 'The query has no numeric column to compare.' };
    const keyOf = r => JSON.stringify(keys.map(k => r[k]));
    const index = rows => new Map(rows.map(r => [keyOf(r), r]));
    const left = index(a.rows), right = index(b.rows);
    if (left.size !== a.rows.length || right.size !== b.rows.length) return { error: 'Rows cannot be matched: the group columns do not tell them apart.' };
    const [x, y] = names;
    const columns = [...keys, ...values.flatMap(v => [v + '_' + x, v + '_' + y, v + '_difference'])];
    const rows = [...new Set([...right.keys(), ...left.keys()])].map(k => {
      const l = left.get(k), r = right.get(k), row = {};
      keys.forEach(c => { row[c] = (r || l)[c]; });
      values.forEach(v => {
        const p = l ? l[v] : null, q = r ? r[v] : null;   // a group missing on one side stays blank, it is not zero
        row[v + '_' + x] = p; row[v + '_' + y] = q;
        row[v + '_difference'] = isNumber(p) && isNumber(q) ? Math.round((q - p) * 1e6) / 1e6 : null;
      });
      return row;
    });
    return { columns, rows };
  }

  root.CioCompare = { build };

  if (typeof require === 'function' && typeof module === 'object' && require.main === module) {
    const assert = require('assert'), run = (rows, columns = ['year', 'n']) => ({ columns, rows });
    const r = build(run([{ year: 2024, n: 2 }, { year: 2023, n: '1' }]), run([{ year: 2024, n: 5 }, { year: 2025, n: 1 }]), ['v2', 'v3']);
    assert.deepStrictEqual(r.columns, ['year', 'n_v2', 'n_v3', 'n_difference']);
    assert.deepStrictEqual(r.rows.map(x => [x.year, x.n_v2, x.n_v3, x.n_difference]), [[2024, 2, 5, 3], [2025, null, 1, null], [2023, '1', null, null]]);
    assert.strictEqual(build(run([{ n: 1 }], ['n']), run([{ n: 4 }], ['n']), ['v4', 'v5']).rows[0].n_difference, 3);
    assert.ok(build(run([{ n: 1 }, { n: 2 }], ['n']), run([], ['n']), ['v2', 'v3']).error);
    assert.ok(build(run([{ g: 'a' }], ['g']), run([{ g: 'a' }], ['g']), ['v2', 'v3']).error);
    console.log('compare.js self-test: all checks passed');
  }
})(typeof window === 'object' ? window : globalThis);
