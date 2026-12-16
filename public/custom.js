'use strict';
// Plain-English analytics on the Analytics tab: draft a query, check or edit it, run it. The result goes to the Output section (output.js).
// Follows VibeRounds-Clinical-Analytics-App (index.html). Model and data text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const status = $('cqStatus');
  let title = 'Custom analytic';
  const say = (kind, text) => { status.className = 'status-output ' + kind; status.textContent = text; };
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const mode = () => $('cqMode').value;
  // V3 / V5: the domains that get approved enrichment codes. Other modes send nothing.
  const enriched = () => mode() === 'v3' || mode() === 'v5';
  const ticked = () => [...document.querySelectorAll('#cqEnrich input:checked')].map(i => i.value);
  const enrich = () => (enriched() ? ticked() : undefined);
  // The pair a method belongs to; V1 has none. The domain boxes also serve the comparison, so V2 and V4 show them too.
  const pair = () => ({ v2: ['v2', 'v3'], v3: ['v2', 'v3'], v4: ['v4', 'v5'], v5: ['v4', 'v5'] })[mode()];
  const showEnrich = () => {
    const p = pair();
    $('cqEnrich').hidden = $('cqCompare').hidden = !p;
    if (p) $('cqCompare').textContent = 'Compare ' + p.join(' / ').toUpperCase();
  };

  async function api(url, body) {
    const r = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  async function busy(work) {
    const buttons = [$('cqRun'), $('cqCompare')];
    buttons.forEach(b => { b.disabled = true; });
    status.dataset.from = '';
    try { await work(); } catch (e) { say('error', 'Error: ' + e.message); }
    buttons.forEach(b => { b.disabled = false; });
  }

  // ---- Chat: "Run query" writes one query per question, "Help me plan" talks it through ----
  // msgs is what the server sees (role + text); log is what is drawn. Only successful turns are kept.
  const CHAT_MAX_SENT = 19;   // the server accepts 20 messages: the last 19 plus the new question
  const HINTS = { query: 'The assistant writes one query for each question; it appears in the box below for you to run.',
    plan: 'Talk it through: ask what this data can answer. When the assistant proposes a query, press Use this query to move it into the box below.' };
  const HOLD = { query: 'Type your question and press Enter (Shift+Enter for a new line), e.g. By year, how many patients with diabetes had an HbA1c above 8, split by gender?',
    plan: 'What are you trying to find out? e.g. What could I look at to understand asthma care in this data?' };
  // log is the same conversation in the form that is saved: role, text and the query proposed (if any)
  const chatState = { msgs: [], log: [], busy: false, id: null, dirty: false };
  const intent = () => (document.querySelector('input[name=cqIntent]:checked') || {}).value === 'plan' ? 'plan' : 'query';
  const intentChanged = () => { $('cqQuestion').placeholder = HOLD[intent()]; $('cqIntentHint').textContent = HINTS[intent()]; };

  // Puts a query into the review box: the same box and Run query button as always
  function showQuery(q) {
    title = q.title;
    $('cqSql').value = q.sql;
    $('cqExplain').textContent = 'AI draft (' + q.model + '): ' + (q.explanation || '') + ' Check the query before you rely on the result.';
  }

  function draw(entry) {
    const box = $('cqChatLog'), m = el('div', undefined, 'chat-msg ' + entry.role);
    if (entry.title) { m.append(el('strong', entry.title), el('br')); }
    m.append(document.createTextNode(entry.text || ''));
    if (entry.proposal) {   // plan: a query the assistant suggests. Nothing runs until Use this query, then Run query
      const pr = entry.proposal;
      m.append(el('strong', 'Proposed query: ' + pr.title));
      m.lastChild.style.cssText = 'display:block;margin-top:6px';
      if (pr.explanation) m.append(el('span', pr.explanation, 'note'));
      m.append(el('pre', pr.sql));
      const use = el('button', 'Use this query', 'btn-primary use');
      use.type = 'button';
      use.addEventListener('click', () => { showQuery(pr); say('info', 'The proposed query is in the box below: review or edit it, then press Run query.'); $('cqSql').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
      m.append(use);
    }
    if (entry.note) m.append(el('span', entry.note, 'note'));
    box.append(m);
    box.scrollTop = box.scrollHeight;
    return m;
  }

  async function send() {
    if (chatState.busy) return;
    const q = $('cqQuestion').value.trim(), mod = mode(), kind = intent(), btn = $('cqDraft');
    if (q.length < 5) { say('error', 'Write your question in a few words.'); return; }
    chatState.busy = true; btn.disabled = true;
    const asked = draw({ role: 'user', text: q });
    $('cqQuestion').value = '';
    const wait = kind === 'plan' ? 'Thinking about ' + mod.toUpperCase() + ' possibilities (up to a minute)…' : 'Asking the model for a ' + mod.toUpperCase() + ' query (up to a minute)…';
    const pending = draw({ role: 'pending', text: wait });
    say('info', wait);
    try {
      const messages = chatState.msgs.slice(-CHAT_MAX_SENT).concat([{ role: 'user', content: q }]);
      const r = await api('/api/analytics/custom/chat', { messages, mode: mod, intent: kind, enrich: enrich() });
      pending.remove();
      if (kind === 'plan') {
        const pr = r.proposal ? { title: r.proposal.title, explanation: r.proposal.explanation || '', sql: r.proposal.sql, model: r.model } : null;
        // as the model sees it next time: the reply, and the query it proposed (clipped to the server's limit for assistant turns)
        chatState.msgs.push({ role: 'user', content: q }, { role: 'assistant', content: (r.reply + (pr ? '\nProposed SQL: ' + pr.sql : '')).slice(0, 2900) });
        chatState.log.push({ role: 'user', content: q }, { role: 'assistant', content: r.reply, proposal: pr && { title: pr.title, explanation: pr.explanation, sql: pr.sql } });
        chatState.dirty = true;
        draw({ role: 'assistant', text: r.reply, proposal: pr, note: r.note || '' });
        say(pr ? 'info' : '', pr ? 'The assistant proposed a query: press Use this query to review and run it.' : '');
      } else {
        showQuery({ title: r.title, explanation: r.explanation, sql: r.sql, model: r.model });
        chatState.msgs.push({ role: 'user', content: q }, { role: 'assistant', content: ((r.explanation ? r.explanation + '\n' : '') + 'SQL: ' + r.sql).slice(0, 2900) });
        chatState.log.push({ role: 'user', content: q }, { role: 'assistant', content: r.explanation || 'Here is a query for that question.', proposal: { title: r.title, explanation: r.explanation || '', sql: r.sql } });
        chatState.dirty = true;
        draw({ role: 'assistant', title: r.title, text: r.explanation || 'Here is a query for that question.', note: 'The query is in the box below: review or edit it, then press Run query.' });
        say('success', 'Query drafted. Review it, then click Run query.');
      }
    } catch (e) {
      pending.remove(); asked.remove();   // the failed question is not part of the conversation: it goes back in the box
      draw({ role: 'error', text: 'Error: ' + e.message });
      $('cqQuestion').value = q;
      say('error', 'Error: ' + e.message);
    } finally { chatState.busy = false; btn.disabled = false; $('cqQuestion').focus(); }
  }

  function newChat() {
    if (chatState.busy) return;
    chatState.msgs = []; chatState.log = []; chatState.id = null; chatState.dirty = false;
    $('cqChatTitle').value = '';
    $('cqChatLog').replaceChildren();
    $('cqQuestion').value = '';
    $('cqQuestion').focus();
    say('', '');
  }

  // ---- Save chat / open a saved chat ----
  async function saveChat() {
    if (chatState.busy) return;
    if (!chatState.log.length) { say('error', 'There is nothing to save yet: ask a question first.'); return; }
    const btn = $('cqSaveChat'), name = $('cqChatTitle').value.trim();
    btn.disabled = true;
    try {
      const c = await CioChats.save({ id: chatState.id || undefined, title: name, mode: mode(), messages: chatState.log });
      chatState.id = c.id; chatState.dirty = false;
      $('cqChatTitle').value = c.title;
      say('success', 'Saved the chat "' + c.title + '" to Saved chats.');
    } catch (e) { say('error', 'Could not save the chat: ' + e.message); }
    btn.disabled = false;
  }

  // What the model sees on the next turn, rebuilt from a saved conversation
  const forModel = m => ({ role: m.role, content: (m.content + (m.proposal ? '\nProposed SQL: ' + m.proposal.sql : '')).slice(0, m.role === 'user' ? 600 : 2900) });

  window.CioChat = {
    open(chat) {
      if (chatState.busy) return;
      if (chatState.dirty && !confirm('The chat on screen has changes that are not saved. Open "' + chat.title + '" and drop them?')) return;
      chatState.log = chat.messages.map(m => m.proposal ? { role: m.role, content: m.content, proposal: m.proposal } : { role: m.role, content: m.content });
      chatState.msgs = chatState.log.map(forModel);
      chatState.id = chat.id; chatState.dirty = false;
      $('cqChatTitle').value = chat.title;
      $('cqMode').value = chat.mode; showEnrich();
      $('cqChatLog').replaceChildren();
      chat.messages.forEach(m => draw({ role: m.role, text: m.content,
        proposal: m.proposal && { title: m.proposal.title, explanation: m.proposal.explanation || '', sql: m.proposal.sql, model: 'saved chat' } }));
      $('cqPanel').open = true;
      $('cqChatLog').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      say('info', 'Opened the saved chat "' + chat.title + '" in ' + chat.mode.toUpperCase() + '. Read it or carry on, then press Save chat to keep the changes.');
    },
    // A chat deleted from the list: the one on screen stays, but is no longer a saved chat
    deleted(id) { if (chatState.id === id) { chatState.id = null; chatState.dirty = true; } },
  };

  // M01c: the same query without and with enrichment, on the same population, as one table in Output
  const compare = () => busy(async () => {
    const names = pair(), domains = ticked(), label = names.join(' vs ').toUpperCase();
    if (!domains.length) return say('error', 'Tick at least one domain to compare.');
    say('info', 'Running ' + label + '…');
    const population = $('cqBatch').value, body = { sql: $('cqSql').value, batchId: population, title };
    const one = (m, more) => api('/api/analytics/custom/run', { ...body, mode: m, ...more })
      .catch(e => { throw new Error(m.toUpperCase() + ': ' + e.message); });
    const plain = await one(names[0]), added = await one(names[1], { enrich: domains });
    const c = CioCompare.build(plain, added, names);
    if (c.error) return say('error', c.error + ' Both methods can still be run one at a time.');
    CioOutput.addRun({ ...added, title: ((added.title || 'Custom analytic') + ' · ' + label).slice(0, 80), columns: c.columns, rows: c.rows,
      truncated: plain.truncated || added.truncated, drilldown: null }, { scopeKey: population, tag: 'comparison' });
    say('success', label + ' added to Output below.' + (plain.truncated || added.truncated ? ' A result was cut off, so some groups may be missing.' : ''));
  });

  const run = () => busy(async () => {
    if (enriched() && !enrich().length) return say('error', 'Tick at least one domain for ' + mode().toUpperCase() + ', or use V2 / V4.');
    say('info', 'Running…');
    const population = $('cqBatch').value;
    const result = await api('/api/analytics/custom/run', { sql: $('cqSql').value, mode: mode(), batchId: population, title, drilldown: $('cqDrill').checked, enrich: enrich() });
    CioOutput.addRun(result, { scopeKey: population });
    say('success', result.rows.length + (result.rows.length === 1 ? ' row' : ' rows') + (result.truncated ? ' (only the first ' + result.rows.length + ' are kept)' : '') + '. Added to Output below.');
  });

  // Keep the query now in the editor (checked by the server against the chosen method)
  async function saveCurrent() {
    const btn = $('cqSave'), text = $('cqSql').value.trim();
    if (!text) { say('error', 'There is no query to save: draft or write one first.'); return; }
    btn.disabled = true;
    try {
      const d = await CioSaved.save({ title, mode: mode(), sql: text });
      say('success', d.already ? 'That query was already in Saved queries.' : 'Saved the query "' + title + '" to Saved queries.');
    } catch (e) { say('error', 'Could not save the query: ' + e.message); }
    btn.disabled = false;
  }

  // Used by Saved queries: put a saved query in the editor, with its method
  window.CioQuery = { load(q) {
    title = q.title;
    $('cqMode').value = q.mode; showEnrich();
    $('cqSql').value = q.sql;
    $('cqExplain').textContent = 'Saved query: ' + q.title + '. Review it, then press Run query.';
    $('cqPanel').open = true;
    $('cqSql').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    say('info', 'Loaded the saved query in ' + q.mode.toUpperCase() + '. Review it, then press Run query.');
  } };

  $('cqSave').addEventListener('click', saveCurrent);
  $('cqDraft').addEventListener('click', send);
  $('cqNew').addEventListener('click', newChat);
  $('cqSaveChat').addEventListener('click', saveChat);
  $('cqQuestion').addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); send(); } });
  document.querySelectorAll('input[name=cqIntent]').forEach(r => r.addEventListener('change', intentChanged));
  intentChanged();
  $('cqRun').addEventListener('click', run);
  $('cqCompare').addEventListener('click', compare);
  showEnrich();   // the browser may restore V3 / V5 after a reload
  $('cqMode').addEventListener('input', () => { showEnrich(); $('cqSql').value = ''; $('cqExplain').textContent = ''; say('', ''); });
})();
