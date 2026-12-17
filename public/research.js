'use strict';
// Research orchestrator: runs the steps one request at a time (POST /api/ai/research/step), adds each result to Output and
// lists its insights in the Research panel there. Steps, your input and the insights live in this page only.
// Model and data text is only ever set with textContent.
(function () {
  const MAX_STEPS = 50, PER_RUN = 10;
  const WAITS = [10, 30, 60];   // seconds before each new try in Auto run
  const byStep = () => document.querySelector('input[name="rsMode"]:checked').value === 'step';
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  // session: everything about one research; "New research" makes a new one
  const fresh = () => ({ steps: [], inputs: [], cohortId: undefined, batchId: '', info: null, guidance: null });
  let session = fresh(), busy = false, stop = false;

  const say = (kind, text) => { $('rsStatus').className = 'status-output ' + kind; $('rsStatus').textContent = text; };
  function buttons() {
    $('rsStart').disabled = busy;
    $('rsStart').textContent = byStep() ? (session.steps.length ? 'Next step ▶' : 'Start (one step)') : session.steps.length ? 'Run more steps' : 'Start research';
    $('rsStepsBox').hidden = byStep();
    $('rsStop').disabled = !busy;
    $('rsNew').disabled = busy;
  }

  function drawInputs() {
    $('rsInputs').replaceChildren(...session.inputs.map(t => el('li', t)));
  }
  function addInput() {
    const text = $('rsInput').value.replace(/\s+/g, ' ').trim();
    if (!text) return;
    session.inputs.push(text);
    $('rsInput').value = '';
    drawInputs();
    say(busy ? 'info' : 'success', 'Added. It is used from the next step' + (busy ? ' (the step now running does not see it).' : '.'));
  }

  // The case ids behind the rows an insight names (drill-down). They stay in the browser.
  function casesOf(result, rows) {
    const d = result.drilldown;
    if (!d || !d.available) return { ids: [], truncated: false };
    const groups = rows.map(i => d.rows[i]).filter(Boolean);
    return { ids: [...new Set(groups.flatMap(g => g.ids))], truncated: groups.some(g => g.truncated) };
  }

  function insightRow(i, scopeKey) {
    const li = el('li');
    li.append(el('strong', i.scope === 'patients' ? 'Patients: ' : 'Cohort: '), el('span', i.text));
    if (i.ids.length) {
      const more = el('details'), list = el('div', undefined, 'drill-ids');
      more.append(el('summary', (i.truncated ? 'First ' : '') + plural(i.ids.length, 'case ID') + ' in these groups', 'an-muted'), list);
      more.addEventListener('toggle', () => {
        if (!more.open || list.childNodes.length) return;
        i.ids.forEach(id => {
          const b = el('button', id, 'pe-id');
          b.type = 'button'; b.title = 'Open in the Patient data explorer';
          b.addEventListener('click', () => CioExplorer.open(id, b, scopeKey));
          list.append(b);
        });
      });
      li.append(more);
    }
    return li;
  }

  function drawStep(s) {
    const box = el('div', undefined, 'run-card');
    box.append(el('strong', 'Step ' + s.n + ' · ' + s.title), el('span', ' · run #' + s.run + ' · ' + (s.kind === 'template' ? 'template' : 'query written by the model'), 'an-muted'));
    if (s.why) box.append(el('p', s.why, 'an-muted'));
    if (s.insights.length) { const ul = el('ul'); s.insights.forEach(i => ul.append(insightRow(i, s.scopeKey))); box.append(ul); }
    if (s.note) box.append(el('p', s.note, 'an-muted'));
    $('rsList').append(box);
  }

  function drawMeta() {
    const m = session.info;
    $('rsMeta').textContent = 'AI-generated, please review. Cohort: ' + m.cohort + ' · ' + plural(m.patients, 'patient') + ' · data as of ' + m.asOf + ' · ' + m.provider + ' ' + m.model + '. Descriptive and unadjusted: leads to check, not conclusions or treatment advice.';
  }

  async function step(n, of) {
    const population = session.steps.length ? session.batchId : ($('cqBatch').value || '');
    const r = await fetch('/api/ai/research/step', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      step: n, of, batchId: population, cohortId: session.cohortId, inputs: session.inputs.slice(-10),
      history: session.steps.map(s => ({ key: s.key, title: s.title, insights: s.insights.map(i => i.text) })),
      ...(session.guidance && session.guidance.sets.length ? { guidance: session.guidance } : {}) }) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw Object.assign(new Error((d && d.error) || 'HTTP ' + r.status), { status: r.status });
    return { d, population };
  }


  // Context suggestions for the cohort's most common diagnoses, fetched once per research (the same endpoints as the Context
  // suggestions panel). Optional: any failure only means the research goes on without them.
  const GUIDE_DX = 2, GUIDE_WAIT = 600;
  async function getJson(url, body) {
    const r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }
  async function suggestFor(x, population) {
    let d = await getJson('/api/ai/context/suggest', { system: x.system, code: x.code, kind: x.kind, batchId: population });
    const id = d.jobId;
    for (let waited = 0; !d.done; waited += 3) {
      if (stop) throw Object.assign(new Error('Stopped.'), { stopped: true });
      if (waited > GUIDE_WAIT) throw new Error('no answer after 10 minutes');
      await new Promise(r => setTimeout(r, 3000));
      say('info', 'Asking the model for context suggestions… ' + (waited + 3) + ' s');
      d = await getJson('/api/ai/context/suggest/' + encodeURIComponent(id));
    }
    const dx = d.diagnosis;
    return { diagnosis: { system: dx.system, code: dx.code, kind: dx.kind, display: dx.display },
      elements: d.elements.map(e => ({ resource: e.resource, system: e.system, code: e.code, display: e.display, unit: e.unit, why: e.why, status: e.status })),
      pathways: d.pathways.map(p => ({ name: p.name, purpose: p.purpose, status: p.status, steps: p.steps.map(s => ({ template_id: s.template_id, parameters: s.parameters, timing: s.timing, status: s.status })) })) };
  }
  async function loadGuidance(own) {
    const population = $('cqBatch').value || '';
    say('info', 'Finding the cohort\'s most common diagnoses…');
    try {
      const list = (await getJson('/api/context/diagnoses?batchId=' + encodeURIComponent(population))).diagnoses.filter(x => x.kind !== 'finding').slice(0, GUIDE_DX);
      if (!list.length) { own.guidance = { sets: [] }; return say('info', 'No diagnosis in this cohort: starting without context suggestions.'); }
      say('info', 'Asking the model for context suggestions for ' + list.map(x => x.display || x.code).join(' and ') + ' (this can take a minute or more)…');
      const sets = (await Promise.allSettled(list.map(x => suggestFor(x, population)))).filter(r => r.status === 'fulfilled').map(r => r.value);
      if (stop) throw Object.assign(new Error('Stopped.'), { stopped: true });
      own.guidance = { sets };
      say('info', sets.length ? 'Context suggestions ready for ' + plural(sets.length, 'diagnosis') + '.' : 'Context suggestions were not available: starting without them.');
    } catch (e) {
      if (e.stopped) throw e;
      own.guidance = { sets: [] };
      say('info', 'Context suggestions were not available (' + e.message + '): starting without them.');
    }
  }

  // A wait that Stop ends at once
  async function pause(seconds, text) {
    for (let left = seconds; left > 0 && !stop; left--) {
      say('info', text + ' Trying again in ' + left + ' s…');
      await new Promise(done => setTimeout(done, 1000));
    }
  }
  // Failures that trying again can fix: network, busy or rate-limited provider, a bad model answer
  const retryable = e => (!e.status || e.status === 422 || e.status === 429 || e.status >= 500) && !/Unauthorized|Forbidden|Payment required|Model not found/.test(e.message);

  // One step. In Auto run it is tried again after a failure, also when the result came back unread
  async function attempt(n, last) {
    let unread = null;
    for (let i = 0; ; i++) {
      say('info', 'Step ' + n + ' of ' + last + ': choosing, running and reading an analysis (this can take a few minutes)…');
      const again = !byStep() && i < WAITS.length;
      try {
        const got = await step(n, last);
        if (!got.d.readFailed || !again || stop) return got;
        unread = got;
        await pause(WAITS[i], 'Step ' + n + ': ' + got.d.note + '.');
      } catch (e) {
        if (!again || !retryable(e) || stop) { if (unread) return unread; throw e; }
        await pause(WAITS[i], 'Step ' + n + ' failed: ' + e.message);
      }
      if (stop) { if (unread) return unread; throw Object.assign(new Error('Stopped.'), { stopped: true }); }
    }
  }

  async function start() {
    if (busy) return;
    const want = byStep() ? 1 : Number($('rsSteps').value);
    if (!Number.isInteger(want) || want < 1 || want > PER_RUN) return say('error', 'Enter a number of steps from 1 to ' + PER_RUN + '.');
    const own = session, first = own.steps.length + 1, last = Math.min(own.steps.length + want, MAX_STEPS);
    if (first > MAX_STEPS) return say('error', 'This research has ' + MAX_STEPS + ' steps already: press New research.');
    if ($('rsInput').value.trim()) addInput();
    busy = true; stop = false; buttons();
    try {
      if (!own.steps.length && !own.guidance && $('rsGuide').checked) await loadGuidance(own);
      for (let n = first; n <= last && !stop; n++) {
        const { d, population } = await attempt(n, last);
        const scopeKey = d.cohort ? '' : population;
        const run = CioOutput.addRun(d.result, { scopeKey, tag: 'research step ' + n });
        const s = { n, run: run.n, key: d.action.key, kind: d.action.kind, title: d.action.title, why: d.action.why, note: d.note, scopeKey,
          insights: d.insights.map(i => ({ scope: i.scope, text: i.text, ...casesOf(d.result, i.rows) })) };
        own.steps.push(s);
        own.cohortId = d.cohort ? d.cohort.id : null;
        own.batchId = population;
        own.info = { cohort: d.cohort ? d.cohort.name : 'all patients', patients: d.patients, asOf: d.asOf, provider: d.provider, model: d.model };
        $('rsOut').hidden = false;
        drawMeta();
        drawStep(s);
      }
      const done = own.steps.length;
      say('success', (stop ? 'Stopped' : 'Done') + ' after ' + plural(done, 'step') + '. Insights are in Output. Add input if you like, then press ' + (byStep() ? 'Next step.' : 'Run more steps (set how many).'));
    } catch (e) {
      if (e.stopped) say('success', 'Stopped after ' + plural(own.steps.length, 'step') + '.');
      else say('error', 'Step ' + (own.steps.length + 1) + ' failed: ' + e.message + (/New research/.test(e.message) ? '' : ' Press the button to try again.'));
    } finally { busy = false; buttons(); }
  }

  function reset() {
    if (busy) return;
    session = fresh();
    drawInputs();
    $('rsList').replaceChildren();
    $('rsOut').hidden = true;
    $('rsAfter').replaceChildren();
    say('', '');
    buttons();
  }

  function report() {
    if (!session.steps.length) return;
    CioResearchReport.download(session, $('rsIds').checked);
    const whole = el('button', 'Download whole output too', 'btn-small');
    whole.type = 'button';
    whole.addEventListener('click', () => $('outDownload').click());
    const after = $('rsAfter');
    after.className = 'status-output success';
    after.replaceChildren(el('span', 'Insights report downloaded. It has no tables or queries. If you want those as well, download the whole output (JSON): '), whole);
    whole.disabled = !CioOutput.runs.length;
  }

  $('rsStart').addEventListener('click', start);
  document.querySelectorAll('input[name="rsMode"]').forEach(r => r.addEventListener('change', buttons));
  $('rsStop').addEventListener('click', () => { stop = true; say('info', 'Stopping after this step…'); });
  $('rsNew').addEventListener('click', () => { if (!session.steps.length || confirm('Forget these steps and insights? Runs in Output stay.')) reset(); });
  $('rsAdd').addEventListener('click', addInput);
  $('rsReport').addEventListener('click', report);
  // Clearing the output clears the insights with it (output.js has asked already and removed the runs)
  $('outClear').addEventListener('click', () => { if (!CioOutput.runs.length) reset(); });
  buttons();
})();
