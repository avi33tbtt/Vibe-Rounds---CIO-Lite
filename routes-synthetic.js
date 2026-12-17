'use strict';
// Synthetic FHIR data route. Taken from VibeRounds-Clinical-Analytics-App (analytics.js). It writes nothing:
// the page imports the returned bundle through /api/import-fhir. The ABDM format and disease modules are left out.
const { generateBundle } = require('./synthetic');

const OPTIONS = ['count', 'years', 'messy', 'inpatient', 'enrich', 'uncoded', 'patterns', 'insurance', 'payerMix', 'uninsuredPct', 'pharmacyClaims', 'currency', 'from', 'size'];

function register(app) {
  app.post('/api/synthetic/generate', (req, res) => {
    try {
      const body = req.body || {};
      const opts = {};
      for (const k of OPTIONS) if (body[k] !== undefined) opts[k] = body[k];
      opts.seed = body.seed ?? Date.now() % 100000;
      opts.endDate = body.endDate || new Date().toISOString().slice(0, 10);
      if (Number.isNaN(+new Date(opts.endDate))) return res.status(400).json({ success: false, error: 'endDate is not a date' });
      res.json({ success: true, ...generateBundle(opts) });
    } catch (err) {
      console.error('Synthetic data generation:', err.message);
      res.status(500).json({ success: false, error: 'Synthetic data generation failed' });
    }
  });
}

module.exports = { register };
