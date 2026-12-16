'use strict';
// Saved chats: a signed-in person keeps an "Ask in plain English" conversation to read or continue later.
// Each person sees only their own. The table is private: closed to the read-only role like saved_queries.
// Chat text and proposed queries only, never result rows (any other field sent is dropped).
const { MODES } = require('./sql-guard');

const MAX_PER_USER = 100, MAX_TITLE = 80, MAX_MESSAGES = 100, MAX_USER_TEXT = 600, MAX_REPLY_TEXT = 3000, MAX_SQL = 8000, MAX_BYTES = 500000;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

const TABLE_SQL = `CREATE TABLE IF NOT EXISTS saved_chats (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL,
  title text NOT NULL,
  mode text NOT NULL,
  messages jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_chats_user_idx ON saved_chats (user_id, updated_at DESC);`;

// Control characters are removed (tab and new line stay): jsonb refuses \u0000
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, max);
const cleanTitle = v => clean(v, 1000).replace(/\s+/g, ' ').slice(0, MAX_TITLE);

function cleanMessages(list) {
  if (!Array.isArray(list) || !list.length) throw bad('There is nothing to save yet: ask a question first.');
  if (list.length > MAX_MESSAGES) throw bad(`A saved chat can hold ${MAX_MESSAGES} messages: start a new chat.`);
  const out = list.map(m => {
    if (!m || typeof m !== 'object' || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string') throw bad('Each message needs a role (user or assistant) and text content.');
    const x = { role: m.role, content: clean(m.content, m.role === 'user' ? MAX_USER_TEXT : MAX_REPLY_TEXT) };
    if (!x.content) throw bad('A message is empty.');
    const p = m.proposal;
    if (m.role === 'assistant' && p && typeof p === 'object' && typeof p.sql === 'string' && p.sql.trim()) {
      if (p.sql.length > MAX_SQL) throw bad('A proposed query is too long to save.');
      // Kept as text. It is checked by the SQL guard when it is run, against the mode chosen then.
      x.proposal = { title: cleanTitle(p.title) || 'Custom analytic', explanation: clean(p.explanation, 500), sql: clean(p.sql, MAX_SQL) };
    }
    return x;
  });
  if (Buffer.byteLength(JSON.stringify(out)) > MAX_BYTES) throw bad('This chat is too large to save: start a new chat.');
  return out;
}

function readChat(b) {
  const mode = String(b.mode || '').toLowerCase();
  if (!MODES.includes(mode)) throw bad('mode must be one of ' + MODES.join(', '));
  const messages = cleanMessages(b.messages);
  const title = cleanTitle(b.title) || cleanTitle(messages[0].content) || 'Saved chat';
  return { title, mode, messages };
}

const summary = r => ({ id: String(r.id), title: r.title, mode: r.mode, count: r.count, savedAt: r.updated_at });
const SUMMARY = 'id, title, mode, jsonb_array_length(messages) AS count, updated_at';

function register(app, pool) {
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!req.user || req.user.id == null) throw bad('Sign in required.', 401);
      res.json({ success: true, ...(await work(String(req.user.id), req)) });
    } catch (e) {
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));   // never the chat text
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });
  const gone = () => bad('Unknown saved chat.', 404);
  const idOf = req => { if (!/^\d{1,18}$/.test(req.params.id)) throw gone(); return req.params.id; };

  route('get', '/api/saved-chats', 'Listing saved chats', async uid => {
    const r = await pool.query(`SELECT ${SUMMARY} FROM saved_chats WHERE user_id = $1 ORDER BY updated_at DESC, id DESC`, [uid]);
    return { chats: r.rows.map(summary) };
  });

  route('get', '/api/saved-chats/:id', 'Opening the saved chat', async (uid, req) => {
    const r = await pool.query(`SELECT ${SUMMARY}, messages FROM saved_chats WHERE id = $1 AND user_id = $2`, [idOf(req), uid]);
    if (!r.rows[0]) throw gone();
    return { chat: { ...summary(r.rows[0]), messages: r.rows[0].messages } };
  });

  // Body { title?, mode, messages: [{ role, content, proposal? }], id? }. With id, that saved chat is replaced (a continued chat).
  route('post', '/api/saved-chats', 'Saving the chat', async (uid, req) => {
    const b = req.body || {}, c = readChat(b);
    if (b.id != null && b.id !== '') {
      if (!/^\d{1,18}$/.test(String(b.id))) throw gone();
      // an empty title keeps the one it has
      const r = await pool.query(`UPDATE saved_chats SET title = COALESCE(NULLIF($3, ''), title), mode = $4, messages = $5::jsonb, updated_at = now()
        WHERE id = $1 AND user_id = $2 RETURNING ${SUMMARY}`, [String(b.id), uid, cleanTitle(b.title), c.mode, JSON.stringify(c.messages)]);
      if (!r.rows[0]) throw gone();
      return { chat: summary(r.rows[0]) };
    }
    const n = (await pool.query('SELECT count(*)::int AS n FROM saved_chats WHERE user_id = $1', [uid])).rows[0].n;
    if (n >= MAX_PER_USER) throw bad(`You can keep ${MAX_PER_USER} saved chats: delete some first.`);
    const r = await pool.query(`INSERT INTO saved_chats (user_id, title, mode, messages) VALUES ($1, $2, $3, $4::jsonb) RETURNING ${SUMMARY}`,
      [uid, c.title, c.mode, JSON.stringify(c.messages)]);
    return { chat: summary(r.rows[0]) };
  });

  route('delete', '/api/saved-chats/:id', 'Deleting the saved chat', async (uid, req) => {
    const r = await pool.query('DELETE FROM saved_chats WHERE id = $1 AND user_id = $2', [idOf(req), uid]);
    if (!r.rowCount) throw gone();
    return {};
  });
}

module.exports = { register, TABLE_SQL };
