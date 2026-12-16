'use strict';
// Saved chats (kept in the database for the signed-in person): the list in "Saved chats", with Open and Delete.
// Saving and opening a conversation is done by custom.js through window.CioChats / window.CioChat.
// Chat text is only ever set with textContent.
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

  const say = (kind, text) => { $('chatsStatus').className = 'status-output ' + kind; $('chatsStatus').textContent = text; };

  // c = { id?, title?, mode, messages } -> the saved chat summary
  async function save(c) {
    const d = await api('POST', '/api/saved-chats', c);
    await refresh();
    return d.chat;
  }

  function row(c) {
    const r = el('div', undefined, 'saved-row'), head = el('div', undefined, 'saved-head');
    head.append(el('strong', c.title), el('span', c.mode.toUpperCase(), 'an-muted'),
      el('span', c.count + (c.count === 1 ? ' message' : ' messages'), 'an-muted'), el('span', new Date(c.savedAt).toLocaleString(), 'an-muted'));
    const tools = el('span', undefined, 'run-tools');
    const open = el('button', 'Open', 'btn-small'); open.type = 'button';
    open.addEventListener('click', async () => {
      open.disabled = true;
      try {
        const chat = (await api('GET', '/api/saved-chats/' + c.id)).chat;
        if (window.CioChat) CioChat.open(chat);
      } catch (e) { say('error', 'Could not open the chat: ' + e.message); }
      open.disabled = false;
    });
    const del = el('button', 'Delete', 'btn-small'); del.type = 'button';
    del.addEventListener('click', async () => {
      if (!confirm('Delete the saved chat "' + c.title + '"?')) return;
      del.disabled = true;
      try {
        await api('DELETE', '/api/saved-chats/' + c.id);
        if (window.CioChat) CioChat.deleted(c.id);
        await refresh();
      } catch (e) { say('error', e.message); del.disabled = false; }
    });
    tools.append(open, del);
    head.append(tools);
    r.append(head);
    return r;
  }

  function draw() {
    $('chatsCount').textContent = items.length ? '(' + items.length + ')' : '';
    $('chatsEmpty').hidden = items.length > 0;
    $('chatsList').replaceChildren(...items.map(row));
  }
  async function refresh() {
    try { items = (await api('GET', '/api/saved-chats')).chats; say('', ''); }
    catch (e) { say('error', 'Saved chats unavailable: ' + e.message); }
    draw();
  }

  window.CioChats = { save, refresh, say };
  refresh();
})();
