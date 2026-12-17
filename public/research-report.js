'use strict';
// The insights of a research as one self-contained HTML file: insights only, no tables and no queries.
// Case ids are left out unless asked for. Every text is escaped, and the file runs no script.
(function () {
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function build(session, withIds, when) {
    const m = session.info;
    const section = (scope, title) => {
      const items = session.steps.flatMap(s => s.insights.filter(i => i.scope === scope).map(i => '<li>' + esc(i.text)
        + (scope === 'patients' && i.ids.length && withIds ? '<div class="ids">' + (i.truncated ? 'First ' : '') + i.ids.length + ' case IDs: ' + i.ids.map(esc).join(', ') + '</div>' : '')
        + '<div class="from">From step ' + s.n + ': ' + esc(s.title) + '</div></li>'));
      return '<h2>' + title + '</h2>' + (items.length ? '<ul>' + items.join('') + '</ul>' : '<p>None.</p>');
    };
    return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'
      + '<title>Research insights</title><style>body{font:15px/1.55 system-ui,sans-serif;color:#18232b;max-width:760px;margin:32px auto;padding:0 16px}h1{font-size:22px;margin-bottom:4px}h2{font-size:17px;margin-top:28px;border-bottom:1px solid #e1e6e9;padding-bottom:4px}li{margin:10px 0}.from,.meta,.ids{color:#66747d;font-size:12.5px}.ids{word-break:break-all}</style></head><body>'
      + '<h1>Research insights</h1><p class="meta">Cohort: ' + esc(m.cohort) + ' · ' + esc(m.patients) + ' patients · data as of ' + esc(m.asOf) + ' · ' + session.steps.length + ' steps · made ' + esc(when) + '</p>'
      + '<p class="meta">AI-generated (' + esc(m.provider) + ' ' + esc(m.model) + '), please review. Descriptive and unadjusted: not a diagnosis or treatment advice. Prototype, not for clinical use.</p>'
      + section('cohort', 'Cohort insights') + section('patients', 'Patient group insights') + '</body></html>\n';
  }

  function download(session, withIds) {
    const url = URL.createObjectURL(new Blob([build(session, withIds, new Date().toLocaleString())], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'cio-lite-insights-' + new Date().toISOString().slice(0, 10) + '.html';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.CioResearchReport = { build, download };
})();
