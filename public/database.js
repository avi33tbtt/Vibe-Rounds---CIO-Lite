'use strict';
// Database tab: initialize, test query, connection details, connected card
(function () {
  const $ = id => document.getElementById(id);
  const result = $('result'), card = $('connCard'), tools = $('connTools'), sum = $('connToolsSum');
  let touched = false;   // once the person opens or closes the tools, leave them as they are
  sum.addEventListener('click', () => { touched = true; });

  // Sent by app.js after every connection check
  document.addEventListener('db-status', e => {
    const db = e.detail;
    card.hidden = !db;
    if (!db) { tools.open = true; sum.textContent = 'Database tools'; return; }
    const where = db.host ? db.host + (db.port ? ':' + db.port : '') : '';
    card.textContent = '✓ Connected · ' + [db.name, where, db.tables.length + ' tables'].filter(Boolean).join(' · ');
    if (!touched) tools.open = false;
    sum.textContent = 'Manage database (initialize, test, details)';
  });

  const show = (text, kind) => { result.textContent = text; result.className = kind || ''; };

  async function run(btn, waiting, url, options, format) {
    btn.disabled = true; show(waiting);
    try {
      const res = await fetch(url, options);
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error([d.error || 'HTTP error ' + res.status, d.details].filter(Boolean).join(': '));
      show(format(d), 'success');
    } catch (err) {
      show('Error: ' + err.message, 'error');
    }
    btn.disabled = false;
    window.checkDatabase();
  }

  $('startDbBtn').addEventListener('click', e => run(e.currentTarget, 'Initializing database…', '/api/init-schema', { method: 'POST' }, d => d.message));
  $('fetchBtn').addEventListener('click', e => run(e.currentTarget, 'Loading…', '/api/hello', {}, d => d.message));
  $('infoBtn').addEventListener('click', e => run(e.currentTarget, 'Loading database info…', '/api/db-info', {}, ({ database: db, connectionPool: p }) => [
    'Version: ' + db.version,
    'Database: ' + db.name,
    'User: ' + db.user,
    'Host: ' + (db.host || 'local socket'),
    'Port: ' + (db.port || '-'),
    'Tables: ' + (db.tables.join(', ') || 'none'),
    'Connection pool: ' + p.idleCount + ' idle, ' + p.waitingCount + ' waiting, ' + p.totalCount + ' total'
  ].join('\n')));
})();
