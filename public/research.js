'use strict';
// Research orchestrator: runs the steps one request at a time (POST /api/ai/research/step), adds each result to Output and
// lists its insights in the Research panel there. Steps, your input and the insights live in this page only.
// Model and data text is only ever set with textContent.
(function () {
  const MAX_STEPS = 50, PER_RUN = 10;
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  // session: everything about one research; "New research" makes a new one
  const fresh = () => ({ steps: [], inputs: [], cohortId: undefined, batchId: '', info: null });
  let session = fresh(), busy = false, stop = false;

  const say = (kind, text) => { $('rsStatus').className = 'status-output ' + kind; $('rsStatus').textContent = text; };
  function buttons() {
    $('rsStart').disabled = busy;
    $('rsStart').textContent = session.steps.length ? 'Run more steps' : 'Start research';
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
      history: session.steps.map(s => ({ key: s.key, title: s.title, insights: s.insights.map(i => i.text) })) }) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return { d, population };
  }

  async function start() {
    if (busy) return;
    const want = Number($('rsSteps').value);
    if (!Number.isInteger(want) || want < 1 || want > PER_RUN) return say('error', 'Enter a number of steps from 1 to ' + PER_RUN + '.');
    const own = session, first = own.steps.length + 1, last = Math.min(own.steps.length + want, MAX_STEPS);
    if (first > MAX_STEPS) return say('error', 'This research has ' + MAX_STEPS + ' steps already: press New research.');
    if ($('rsInput').value.trim()) addInput();
    busy = true; stop = false; buttons();
    try {
      for (let n = first; n <= last && !stop; n++) {
        say('info', 'Step ' + n + ' of ' + last + ': choosing, running and reading an analysis (this can take a few minutes)…');
        const { d, population } = await step(n, last);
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
      say('success', (stop ? 'Stopped' : 'Done') + ' after ' + plural(done, 'step') + '. Insights are in Output. Add input if you like, give a number and press Run more steps.');
    } catch (e) {
      say('error', 'Step ' + (own.steps.length + 1) + ' failed: ' + e.message + (/New research/.test(e.message) ? '' : ' Press the button to try again.'));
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
  $('rsStop').addEventListener('click', () => { stop = true; say('info', 'Stopping after this step…'); });
  $('rsNew').addEventListener('click', () => { if (!session.steps.length || confirm('Forget these steps and insights? Runs in Output stay.')) reset(); });
  $('rsAdd').addEventListener('click', addInput);
  $('rsReport').addEventListener('click', report);
  // Clearing the output clears the insights with it (output.js has asked already and removed the runs)
  $('outClear').addEventListener('click', () => { if (!CioOutput.runs.length) reset(); });
  buttons();
})();
