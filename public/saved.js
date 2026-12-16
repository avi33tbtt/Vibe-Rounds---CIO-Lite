'use strict';
// Saved queries (kept in the database for the signed-in person) and the copy button used on Output and in the saved list.
// Query text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  let items = [];

  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  // ---- copy ----
  const SVG = 'http://www.w3.org/2000/svg';
  function icon(kind) {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '15'); s.setAttribute('height', '15');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    const add = (tag, attrs) => { const n = document.createElementNS(SVG, tag); Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v)); s.append(n); };
    if (kind === 'done') add('polyline', { points: '20 6 9 17 4 12' });
    else { add('rect', { x: '9', y: '9', width: '13', height: '13', rx: '2' }); add('path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }); }
    return s;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers: below */ }
    const t = el('textarea');
    t.value = text; t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    return ok;
  }
  // An icon button that copies getText() and shows a tick for a moment
  function copyButton(getText) {
    const b = el('button', undefined, 'btn-small btn-icon');
    b.type = 'button'; b.title = 'Copy query'; b.setAttribute('aria-label', 'Copy query');
    b.append(icon('copy'));
    b.addEventListener('click', async () => {
      const ok = await copyText(getText());
      b.replaceChildren(icon(ok ? 'done' : 'copy')); b.title = ok ? 'Copied' : 'Could not copy: select the query and copy it';
      setTimeout(() => { b.replaceChildren(icon('copy')); b.title = 'Copy query'; }, 1500);
    });
    return b;
  }

  // ---- save and list ----
  // q = { title, mode, sql } -> { already }
  async function save(q) {
    const d = await api('POST', '/api/saved-queries', { title: q.title, mode: q.mode, sql: q.sql });
    await refresh();
    return { already: d.already };
  }

  function row(q) {
    const r = el('div', undefined, 'saved-row'), head = el('div', undefined, 'saved-head');
    head.append(el('strong', q.title), el('span', q.mode.toUpperCase(), 'an-muted'), el('span', new Date(q.savedAt).toLocaleString(), 'an-muted'));
    const tools = el('span', undefined, 'run-tools');
    const load = el('button', 'Load', 'btn-small'); load.type = 'button';
    load.addEventListener('click', () => { if (window.CioQuery) CioQuery.load(q); });
    const del = el('button', 'Delete', 'btn-small'); del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm('Delete the saved query "' + q.title + '"?')) return;
      del.disabled = true;
      try { await api('DELETE', '/api/saved-queries/' + q.id); await refresh(); } catch (e) { say('error', e.message); del.disabled = false; }
    });
    tools.append(copyButton(() => q.sql), load, del);
    head.append(tools);
    r.append(head, el('pre', q.sql, 'saved-sql'));
    return r;
  }

  const say = (kind, text) => { $('savedStatus').className = 'status-output ' + kind; $('savedStatus').textContent = text; };
  function draw() {
    $('savedCount').textContent = items.length ? '(' + items.length + ')' : '';
    $('savedEmpty').hidden = items.length > 0;
    $('savedList').replaceChildren(...items.map(row));
  }
  async function refresh() {
    try { items = (await api('GET', '/api/saved-queries')).queries; say('', ''); }
    catch (e) { say('error', 'Saved queries unavailable: ' + e.message); }
    draw();
  }

  window.CioSaved = { save, copyButton, copyText, refresh };
  refresh();
})();
