'use strict';
// Tab switching; the last open tab is remembered
(function () {
  const tabs = [...document.querySelectorAll('.tab')];
  function show(id) {
    if (!tabs.some(t => t.dataset.tab === id)) id = tabs[0].dataset.tab;
    tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === id));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === id));
    try { localStorage.setItem('activeTab', id); } catch (e) {}
  }
  tabs.forEach(t => t.addEventListener('click', () => show(t.dataset.tab)));
  let saved = null;
  try { saved = localStorage.getItem('activeTab'); } catch (e) {}
  show(saved);
})();

// Header: database connection pill. Other scripts can listen for "db-status" (detail = database info, or null).
(function () {
  const pill = document.getElementById('connPill'), label = pill.querySelector('span');
  async function check() {
    pill.dataset.state = 'unknown'; label.textContent = 'Checking database…';
    let db = null;
    try {
      const res = await fetch('/api/db-info');
      if (res.status === 401) { location.href = '/login'; return; }
      const d = await res.json();
      if (res.ok && d.success) db = d.database;
    } catch (e) {}
    pill.dataset.state = db ? 'ok' : 'down';
    label.textContent = db ? 'Database connected · ' + db.name : 'Database not connected';
    document.dispatchEvent(new CustomEvent('db-status', { detail: db }));
  }
  window.checkDatabase = check;
  pill.addEventListener('click', check);
  check();
})();

// Header: signed-in email and Sign out
(async function () {
  const out = document.getElementById('signOutBtn');
  try {
    const d = await (await fetch('/api/auth/me')).json();
    if (!d.success) return;
    document.getElementById('whoami').textContent = d.user.email;
    out.hidden = false;
  } catch (e) { return; }
  out.addEventListener('click', async () => {
    out.disabled = true;
    try {
      const r = await fetch('/api/auth/logout', { method: 'POST' });
      if (!r.ok) throw new Error();
      location.href = '/login';
    } catch (e) { out.disabled = false; alert('Sign-out failed. You are still signed in.'); }
  });
})();
