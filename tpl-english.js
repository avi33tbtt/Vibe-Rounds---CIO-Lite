'use strict';
// Analytics templates: the English question (blueprint §6), made only from a checked specification (tpl-spec.js) and its
// definition, so it cannot say something the SQL does not do. No AI model.
//
// definition.english is a sentence with {placeholders}. A part in [square brackets] is left out when a value in it is absent.
//   {population} patients, with the main concept and the include / exclude conditions
//   {age}        from parameters age_min / age_max
//   {period} {group_by} {statistic}  and {any parameter key}
// definition.unit: what is counted ('patients', 'records', 'encounters', 'events'). definition.denominator: optional sentence.
// definition.params[key].any: wording when a value outside brackets is absent. .labels: { option: words }.
//
// Self-test: node tpl-english.js --selftest

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = s => `${Number(s.slice(8, 10))} ${MONTHS[s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;
const join = (list, word = 'and') => list.length < 2 ? (list[0] || '') : list.slice(0, -1).join(', ') + ` ${word} ` + list[list.length - 1];
// A code is shown only when the data has no display text
const conceptName = c => c.display || `code ${c.code}`;

function period(p) {
  if (!p) return '';
  if (p.kind === 'relative') return p.value === 1 ? `during the last ${p.unit}` : `during the last ${p.value} ${p.unit}s`;
  return p.from === p.to ? `on ${day(p.from)}` : `between ${day(p.from)} and ${day(p.to)}`;
}

function age({ age_min: lo, age_max: hi }) {
  const has = v => typeof v === 'number';
  if (has(lo) && has(hi)) return lo === hi ? `aged ${lo}` : `aged ${lo}–${hi}`;
  return has(lo) ? `aged ${lo} or over` : has(hi) ? `aged ${hi} or under` : '';
}

function population(p) {
  let out = 'patients' + (p.concept ? ' with ' + conceptName(p.concept) : '');
  const also = p.include.map(conceptName), not = p.exclude.map(conceptName);
  if (also.length) out += (p.concept ? ' who also have ' : ' who have ') + join(also);
  if (not.length) out += (also.length ? ' and ' : ' who ') + 'do not have a record of ' + join(not, 'or');   // not recorded is not the same as not present
  return out;
}

function words(value, rule) {
  if (value === undefined) return '';
  if (rule.type === 'patient') return String(value);   // an id is shown as it is
  if (Array.isArray(value)) return join(value.map(v => words(v, rule)));
  if (value !== null && typeof value === 'object') return value.kind ? period(value) : conceptName(value);
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  return rule.labels && Object.hasOwn(rule.labels, value) ? rule.labels[value] : String(value).replace(/_/g, ' ');
}

function english(spec, definition) {
  const rules = definition.params || {}, values = spec.parameters;
  const get = key => {
    if (key === 'population') return population(spec.population);
    if (key === 'age') return age(values);
    return words(Object.hasOwn(values, key) ? values[key] : undefined, rules[key] || {});
  };
  const fill = (text, missing) => text.replace(/\{(\w+)\}/g, (m, key) => get(key) || missing(key));
  // optional parts first: dropped when any placeholder in them is empty
  let out = definition.english.replace(/\[([^\[\]]*)\]/g, (m, part) => {
    let empty = false;
    const filled = fill(part, () => { empty = true; return ''; });
    return empty ? '' : filled;
  });
  // the pattern is filled in one pass, so braces inside a value from the data are never read as placeholders
  out = fill(out, key => key === 'age' || key === 'period' ? '' : (rules[key] && rules[key].any) || 'any ' + key.replace(/_/g, ' '));
  const notes = ['Counted in ' + (definition.unit || 'patients') + '.'];
  if (definition.denominator) notes.push(definition.denominator);
  if (spec.scope.cohort) notes.push(`Cohort: ${spec.scope.cohort.name}.`);
  else notes.push(spec.scope.batch_id ? `Population: ${spec.scope.batch_id.replace(/^batch:/, '').replace(/^group:/, 'group ')}.` : 'Population: all batches.');
  return [out.replace(/\s+/g, ' ').replace(/ ([,.?])/g, '$1').trim(), ...notes].join(' ');
}

module.exports = { english, period, age };

module.exports.selftest = () => {
  const assert = require('assert');
  const { validate } = require('./tpl-spec');
  const def = { id: 'lab', version: 1, title: 'Lab', population: ['all', 'diagnosis'], unit: 'patients',
    english: 'What is the distribution of {measure} among {population}[, {age}][, {period}][, grouped by {group_by}]?',
    params: { measure: { type: 'concept', domain: 'observation', any: 'any test' }, age_min: { type: 'integer' }, age_max: { type: 'integer' },
      period: { type: 'period' }, group_by: { type: 'choice', options: ['gender', 'age_band'], multi: true } } };
  const c = (domain, code, display) => ({ domain, system: 's', code, display });
  const run = (parameters, pop, scope) => {
    const r = validate({ spec_version: '1.0', template_id: 'lab', template_version: 1, population: pop, parameters, scope }, def);
    assert.ok(r.ok, JSON.stringify(r.errors));
    return english(r.spec, def);
  };
  assert.strictEqual(run({ measure: c('observation', '4548-4', 'HbA1c'), age_min: 30, age_max: 70, period: { kind: 'relative', value: 12, unit: 'month' }, group_by: ['gender'] },
    { cohort_type: 'diagnosis', concept: c('diagnosis', '1', 'Diabetes mellitus') }),
    'What is the distribution of HbA1c among patients with Diabetes mellitus, aged 30–70, during the last 12 months, grouped by gender? Counted in patients. Population: all batches.');
  assert.strictEqual(run({}), 'What is the distribution of any test among patients? Counted in patients. Population: all batches.');
  const out = run({ age_min: 40, period: { kind: 'absolute', from: '2026-01-01', to: '2026-03-31' }, group_by: ['gender', 'age_band'] },
    { exclude: [c('diagnosis', '9', null)] }, { batch_id: 'group:demo' });
  assert.ok(/who do not have a record of code 9, aged 40 or over, between 1 Jan 2026 and 31 Mar 2026, grouped by gender and age band\?/.test(out), out);
  assert.ok(out.endsWith('Population: group demo.'));
  assert.ok(run({ measure: c('observation', 'x', 'A {age} [b]') }).includes('A {age} [b]'));
  assert.strictEqual(period({ kind: 'relative', value: 1, unit: 'year' }), 'during the last year');
  console.log('tpl-english.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
