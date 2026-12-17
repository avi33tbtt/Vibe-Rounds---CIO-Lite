'use strict';
// Analytics templates a person saves for themselves: a title, a note and the specification of a built-in template (never
// SQL, results or patient ids). Each person sees only their own. The table is private: closed to the read-only role.
// The population is chosen when a template is run, so the saved specification carries no batch and no cohort.
//
//   GET    /api/my-templates      -> { templates: [{ id, title, description, templateId, version, spec, outdated, createdAt, updatedAt }] }
//   POST   /api/my-templates      { title, description?, spec } -> { template }
//   PUT    /api/my-templates/:id  { title?, description?, spec?, version? } -> { template, changed }
//          version goes up when something changed; a given version that is not the stored one answers 409.
//   DELETE /api/my-templates/:id
//   outdated: the built-in template is gone or has a newer version than the saved specification.
//
// Self-test: node routes-my-templates.js --selftest
const { preview, DEFINITIONS } = require('./routes-templates');
const { hashOf } = require('./tpl-spec');

const MAX_PER_USER = 200, MAX_TITLE = 80, MAX_NOTE = 500;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

const TABLE_SQL = `CREATE TABLE IF NOT EXISTS analytics_templates (
  id bigserial PRIMARY KEY,
  owner_user_id text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  template_id text NOT NULL,
  spec jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS analytics_templates_owner_idx ON analytics_templates (owner_user_id, updated_at DESC);`;

const COLS = 'id, title, description, template_id, spec, version, created_at, updated_at';
const view = r => ({ id: String(r.id), title: r.title, description: r.description, templateId: r.template_id, version: r.version, spec: r.spec,
  outdated: !DEFINITIONS.some(d => d.id === r.template_id && d.version === r.spec.template_version), createdAt: r.created_at, updatedAt: r.updated_at });

const clean = (v, max) => {
  if (v !== undefined && v !== null && typeof v !== 'string') throw bad('The title and description must be text.');
  return String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
};
// only a specification that checks out is kept, in its canonical form and without a population
function checkSpec(input, title) {
  const scoped = input && typeof input === 'object' && !Array.isArray(input) ? { ...input, scope: {}, title } : input;
  const p = preview(scoped, null);
  if (p.errors.length) throw bad(p.errors.map(e => (e.path ? e.path + ': ' : '') + e.message).join(' '));
  return p.spec;
}

function register(app, pool) {
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!req.user || req.user.id == null) throw bad('Sign in required.', 401);
      res.json({ success: true, ...(await work(String(req.user.id), req)) });
    } catch (e) {
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });
  const own = async (uid, id) => {
    const r = /^\d{1,18}$/.test(id) ? await pool.query(`SELECT ${COLS} FROM analytics_templates WHERE id = $1 AND owner_user_id = $2`, [id, uid]) : { rows: [] };
    if (!r.rows[0]) throw bad('Unknown saved template.', 404);   // another person's template looks the same as none
    return r.rows[0];
  };

  route('get', '/api/my-templates', 'Listing your templates', async uid => {
    const r = await pool.query(`SELECT ${COLS} FROM analytics_templates WHERE owner_user_id = $1 ORDER BY updated_at DESC, id DESC`, [uid]);
    return { templates: r.rows.map(view) };
  });

  route('post', '/api/my-templates', 'Saving the template', async (uid, req) => {
    const b = req.body || {}, title = clean(b.title, MAX_TITLE);
    if (!title) throw bad('Give the template a title.');
    const spec = checkSpec(b.spec, title);
    const n = (await pool.query('SELECT count(*)::int AS n FROM analytics_templates WHERE owner_user_id = $1', [uid])).rows[0].n;
    if (n >= MAX_PER_USER) throw bad(`You can keep ${MAX_PER_USER} templates: delete some first.`);
    const r = await pool.query(`INSERT INTO analytics_templates (owner_user_id, title, description, template_id, spec) VALUES ($1, $2, $3, $4, $5) RETURNING ${COLS}`,
      [uid, title, clean(b.description, MAX_NOTE), spec.template_id, JSON.stringify(spec)]);
    return { template: view(r.rows[0]) };
  });

  route('put', '/api/my-templates/:id', 'Updating the template', async (uid, req) => {
    const b = req.body || {}, old = await own(uid, req.params.id);
    const stale = () => bad('This template was changed elsewhere: open it again.', 409);
    if (b.version !== undefined && b.version !== old.version) throw stale();
    const title = b.title === undefined ? old.title : clean(b.title, MAX_TITLE);
    if (!title) throw bad('Give the template a title.');
    const description = b.description === undefined ? old.description : clean(b.description, MAX_NOTE);
    const spec = b.spec === undefined ? old.spec : checkSpec(b.spec, title);
    // the title is not part of the hash, so it is compared on its own
    if (title === old.title && description === old.description && hashOf(spec) === hashOf(old.spec)) return { template: view(old), changed: false };
    const r = await pool.query(`UPDATE analytics_templates SET title = $1, description = $2, template_id = $3, spec = $4, version = version + 1, updated_at = now()
      WHERE id = $5 AND owner_user_id = $6 AND version = $7 RETURNING ${COLS}`, [title, description, spec.template_id, JSON.stringify({ ...spec, title }), old.id, uid, old.version]);
    if (!r.rows[0]) throw stale();
    return { template: view(r.rows[0]), changed: true };
  });

  route('delete', '/api/my-templates/:id', 'Deleting the template', async (uid, req) => {
    const old = await own(uid, req.params.id);
    await pool.query('DELETE FROM analytics_templates WHERE id = $1 AND owner_user_id = $2', [old.id, uid]);
    return {};
  });
}

module.exports = { register, TABLE_SQL };

module.exports.selftest = () => {
  const assert = require('assert');
  const spec = { spec_version: '1.0', template_id: 'patient-count', template_version: 1, scope: { batch_id: 'batch:a', cohort: { id: '1', name: 'X' } } };
  const s = checkSpec(spec, 'Mine');
  assert.deepStrictEqual([s.scope.batch_id, s.scope.cohort, s.title], [null, null, 'Mine']);
  assert.throws(() => checkSpec({ ...spec, sql: 'SELECT 1' }, 't'), e => e.status === 400);
  assert.throws(() => checkSpec(undefined, 't'), e => e.status === 400);
  assert.throws(() => checkSpec({ ...spec, template_id: 'nope' }, 't'), e => e.status === 404);
  assert.throws(() => clean({}, 5), e => e.status === 400);
  const row = { id: 1, title: 't', template_id: 'patient-count', spec: s, version: 1 };
  assert.ok(!view(row).outdated && view({ ...row, spec: { ...s, template_version: 0 } }).outdated);
  console.log('routes-my-templates.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
