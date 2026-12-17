'use strict';
// Save session / Open saved session on the Output section. A session is every run in Output (tables, queries, template
// values), kept under a name in the database for the signed-in person. Case IDs from drill-down are not kept.
// Session names and run text are only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const say = (kind, text) => CioOutput.say(kind, text);
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw Object.assign(new Error((d && d.error) || 'HTTP ' + r.status), { status: r.status });
    return d;
  }

  async function save() {
    const btn = $('outSaveSession');
    if (!CioOutput.runs.length) { say('error', 'There is nothing to save yet: run a query or template first.'); return; }
    const name = (prompt('Name this session:', 'Session ' + new Date().toLocaleString()) || '').trim().slice(0, 80);
    if (!name) return;
    btn.disabled = true;
    try {
      const payload = { format: 'cio-lite-output', version: 1, saved_at: new Date().toISOString(), runs: CioOutput.serialize() };
      let d;
      try { d = await api('POST', '/api/sessions', { name, payload }); }
      catch (e) {
        if (e.status !== 409 || !confirm('A session named "' + name + '" already exists. Replace it?')) throw e.status === 409 ? Object.assign(new Error('Not saved.'), { quiet: true }) : e;
        d = await api('POST', '/api/sessions', { name, payload, replace: true });
      }
      say('success', (d.replaced ? 'Replaced' : 'Saved') + ' session "' + d.session.name + '" (' + plural(d.session.runCount, 'run') + ') in the database.');
      if (!$('sessPanel').hidden) render();
    } catch (e) { say(e.quiet ? 'info' : 'error', e.quiet ? 'The session was not saved.' : 'Could not save the session: ' + e.message); }
    finally { btn.disabled = false; }
  }

  async function open(s) {
    const have = CioOutput.runs.length;
    if (have && !confirm('Opening "' + s.name + '" replaces the ' + plural(have, 'run') + ' now in the Output section. Save the current output first if you want to keep it. Continue?')) return;
    try {
      const d = await api('GET', '/api/sessions/' + encodeURIComponent(s.id)), p = d.session.payload;
      if (!p || p.format !== 'cio-lite-output' || !Array.isArray(p.runs)) throw new Error('That saved session is damaged and cannot be opened.');
      const { n, bad } = CioOutput.replaceWith(p.runs, 'saved');
      $('sessPanel').hidden = true;
      say(n ? 'success' : 'error', 'Opened session "' + d.session.name + '": ' + plural(n, 'run') + (bad ? ' (' + bad + ' skipped)' : '') + '. Case IDs are not kept in a session: run a query again with Drill down to get them.');
    } catch (e) { say('error', 'Could not open the session: ' + e.message); }
  }

  async function render() {
    const p = $('sessPanel');
    p.replaceChildren(el('span', 'Loading saved sessions…', 'an-muted'));
    try {
      const list = (await api('GET', '/api/sessions')).sessions;
      const head = el('div', undefined, 'btn-row'), close = el('button', 'Close', 'btn-small');
      close.type = 'button'; close.addEventListener('click', () => { p.hidden = true; });
      head.append(el('strong', 'Saved sessions'), close);
      const kids = [head];
      if (!list.length) kids.push(el('p', 'No saved sessions yet. Use Save session to keep the current output.', 'an-muted'));
      else kids.push(el('p', 'Kept in the database under your sign-in. Opening a session replaces what is in Output now. Tables only: no case IDs.', 'an-muted'));
      list.forEach(s => {
        const row = el('div', undefined, 'btn-row'), info = el('div'), o = el('button', 'Open', 'btn-small'), rn = el('button', 'Rename', 'btn-small'), del = el('button', 'Delete', 'btn-small');
        info.append(el('strong', s.name), el('div', new Date(s.updatedAt).toLocaleString() + ' · ' + plural(s.runCount, 'run') + (s.population ? ' · ' + s.population : ''), 'an-muted'));
        [o, rn, del].forEach(b => { b.type = 'button'; });
        o.addEventListener('click', () => open(s));
        rn.addEventListener('click', async () => {
          const name = (prompt('New name:', s.name) || '').trim().slice(0, 80);
          if (!name || name === s.name) return;
          try { await api('PUT', '/api/sessions/' + encodeURIComponent(s.id), { name }); say('success', 'Renamed to "' + name + '".'); render(); }
          catch (e) { say('error', 'Could not rename the session: ' + e.message); }
        });
        del.addEventListener('click', async () => {
          if (!confirm('Delete the saved session "' + s.name + '"? This cannot be undone.')) return;
          try { await api('DELETE', '/api/sessions/' + encodeURIComponent(s.id)); say('success', 'Deleted session "' + s.name + '".'); render(); }
          catch (e) { say('error', 'Could not delete the session: ' + e.message); }
        });
        row.append(info, o, rn, del);
        row.style.cssText = 'justify-content:space-between;align-items:center;border-top:1px solid var(--line)';
        kids.push(row);
      });
      p.replaceChildren(...kids);
    } catch (e) { p.replaceChildren(el('span', 'Could not read saved sessions: ' + e.message, 'an-muted')); }
  }

  $('outSaveSession').addEventListener('click', save);
  $('outOpenSession').addEventListener('click', () => { const p = $('sessPanel'); p.hidden = !p.hidden; if (!p.hidden) render(); });
  window.CioSessions = { save, render };
})();
