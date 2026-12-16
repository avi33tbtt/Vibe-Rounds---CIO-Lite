'use strict';
// Import password lock and import routes. Taken from VibeRounds-Clinical-Analytics-App (server.js).
const crypto = require('crypto');
const { normPath } = require('./auth');
const { insuranceTablesSql } = require('./schema');

// Routes that write data. They need the data:import permission (sign-in gate) AND the import password.
const GATED = new Set(['/api/import-fhir', '/api/init-schema']);
const sha = v => crypto.createHash('sha256').update(String(v)).digest();
const sameSecret = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

// Mount after the sign-in gate and before the body parser, so a refused request never has its body read.
// Fail closed: with no IMPORT_PASSWORD set, imports are refused.
function passwordGate(env = process.env) {
  const fails = new Map();   // ip -> { n, until }: 10 wrong passwords lock that address for 5 minutes
  return (req, res, next) => {
    if (req.method !== 'POST' || !GATED.has(normPath(req.path))) return next();
    const expected = env.IMPORT_PASSWORD;
    if (!expected) return res.status(503).json({ success: false, error: 'Imports are locked: set IMPORT_PASSWORD on the server and restart.' });
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || '?';
    const f = fails.get(ip);
    if (f && f.until > Date.now()) return res.status(429).json({ success: false, error: 'Too many wrong passwords. Try again in a few minutes.' });
    const given = req.get('x-import-password');
    if (given && sameSecret(given, expected)) { fails.delete(ip); return next(); }
    if (given) {   // only a wrong password counts, not a missing one
      const n = (f && !f.until ? f.n : 0) + 1;
      fails.set(ip, { n, until: n >= 10 ? Date.now() + 5 * 60 * 1000 : 0 });
    }
    res.status(401).json({ success: false, code: 'IMPORT_PASSWORD_REQUIRED', error: given ? 'Wrong import password.' : 'Import password required.' });
  };
}

const MAX_SUFFIX = 30;
const sanitizeBatchId = id => id.replace(/[^a-zA-Z0-9]/g, '_').replace(/^_+|_+$/g, '');

function register(app, pool) {
  // The body limit is IMPORT_MAX_BYTES (default 512 MB; the client sends small chunks), set in http.js
  app.post('/api/import-fhir', async (req, res) => {
    const { batchId } = req.body || {};
    let bundle = req.body && req.body.bundle;
    // Accept a Bundle, a bare array of resources (CSV/NDJSON path) or a single resource
    if (Array.isArray(bundle)) bundle = { resourceType: 'Bundle', entry: bundle.map(r => (r && r.resource) ? r : { resource: r }) };
    else if (bundle && bundle.resourceType && bundle.resourceType !== 'Bundle') bundle = { resourceType: 'Bundle', entry: [{ resource: bundle }] };

    if (!batchId || typeof batchId !== 'string') return res.status(400).json({ success: false, error: 'batchId is required' });
    if (!bundle || !Array.isArray(bundle.entry)) {
      return res.status(400).json({ success: false, error: 'Invalid FHIR Bundle format: expected a Bundle with an entry array, an array of resources, or a single resource' });
    }
    // The suffix goes into table and index names, which PostgreSQL cuts at 63 characters: keep it short enough to stay unique
    const batchSuffix = sanitizeBatchId(batchId);
    if (!batchSuffix || batchSuffix.length > MAX_SUFFIX) {
      return res.status(400).json({ success: false, error: `The batch name needs 1 to ${MAX_SUFFIX} letters or digits` });
    }
    const importBatchId = batchId;

    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');

    // Define table structures - create SQL dynamically to avoid template literal evaluation at definition time
    const tableTypes = [
      { name: 'fhir_patient', sql: `
        CREATE TABLE IF NOT EXISTS fhir_patient_${batchSuffix} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'Patient',
          patient_id VARCHAR(255) NOT NULL,
          gender VARCHAR(50),
          birth_date DATE,
          address JSONB,
          json_content JSONB,
          imported_at TIMESTAMP DEFAULT NOW(),
          ingestion_batch_id VARCHAR(255)
        );
      `},
      { name: 'fhir_encounter', sql: `
        CREATE TABLE IF NOT EXISTS fhir_encounter_${batchSuffix} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'Encounter',
          patient_id VARCHAR(255) NOT NULL,
          encounter_type VARCHAR(50),
          start_date TIMESTAMP,
          end_date TIMESTAMP,
          json_content JSONB,
          imported_at TIMESTAMP DEFAULT NOW(),
          ingestion_batch_id VARCHAR(255)
        );
      `},
      { name: 'fhir_observation', sql: `
        CREATE TABLE IF NOT EXISTS fhir_observation_${batchSuffix} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'Observation',
          patient_id VARCHAR(255) NOT NULL,
          code VARCHAR(50),
          code_system VARCHAR(255),
          value NUMERIC,
          unit VARCHAR(50),
          effective_date TIMESTAMP,
          json_content JSONB,
          imported_at TIMESTAMP DEFAULT NOW(),
          ingestion_batch_id VARCHAR(255)
        );
      `},
      { name: 'fhir_diagnosis', sql: `
        CREATE TABLE IF NOT EXISTS fhir_diagnosis_${batchSuffix} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'Condition',
          patient_id VARCHAR(255) NOT NULL,
          code VARCHAR(50),
          code_system VARCHAR(255),
          onset_date DATE,
          json_content JSONB,
          imported_at TIMESTAMP DEFAULT NOW(),
          ingestion_batch_id VARCHAR(255)
        );
      `},
      { name: 'fhir_procedure', sql: `
        CREATE TABLE IF NOT EXISTS fhir_procedure_${batchSuffix} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'Procedure',
          patient_id VARCHAR(255) NOT NULL,
          code VARCHAR(50),
          performed_date TIMESTAMP,
          json_content JSONB,
          imported_at TIMESTAMP DEFAULT NOW(),
          ingestion_batch_id VARCHAR(255)
        );
      `},
      { name: 'fhir_immunization', sql: `
        CREATE TABLE IF NOT EXISTS fhir_immunization_${batchSuffix} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'Immunization',
          patient_id VARCHAR(255) NOT NULL,
          vaccine_code VARCHAR(50),
          occurrence_date TIMESTAMP,
          json_content JSONB,
          imported_at TIMESTAMP DEFAULT NOW(),
          ingestion_batch_id VARCHAR(255)
        );
      `},
      { name: 'fhir_medication', sql: `
        CREATE TABLE IF NOT EXISTS fhir_medication_${batchSuffix} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'MedicationStatement',
          patient_id VARCHAR(255) NOT NULL,
          medication_code VARCHAR(50),
          prescribed_date TIMESTAMP,
          json_content JSONB,
          imported_at TIMESTAMP DEFAULT NOW(),
          ingestion_batch_id VARCHAR(255)
        );
      `},
      { name: 'fhir_allergy', sql: `
        CREATE TABLE IF NOT EXISTS fhir_allergy_${batchSuffix} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'AllergyIntolerance',
          patient_id VARCHAR(255) NOT NULL,
          substance VARCHAR(255),
          reaction VARCHAR(255),
          severity VARCHAR(50),
          json_content JSONB,
          imported_at TIMESTAMP DEFAULT NOW(),
          ingestion_batch_id VARCHAR(255)
        );
      `}
    ];
    
    // Create all batch-specific tables
    for (const { name, sql } of tableTypes) {
      console.log(`Creating table for ${name} with suffix ${batchSuffix}`);
      await client.query(sql);
      console.log(`Created table for ${name}`);
      
      // Create indexes for common queries
      await client.query(`CREATE INDEX IF NOT EXISTS idx_fhir_${batchSuffix}_patient_id ON fhir_${name.split('_')[1]}_${batchSuffix}(patient_id);`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_fhir_${batchSuffix}_batch ON fhir_${name.split('_')[1]}_${batchSuffix}(ingestion_batch_id);`);
      
      // Additional indexes based on table type
      if (name === 'fhir_observation') {
        await client.query(`CREATE INDEX IF NOT EXISTS idx_fhir_${batchSuffix}_observation_code ON fhir_observation_${batchSuffix}(code);`);
      }
      if (name === 'fhir_diagnosis') {
        await client.query(`CREATE INDEX IF NOT EXISTS idx_fhir_${batchSuffix}_diagnosis_code ON fhir_diagnosis_${batchSuffix}(code);`);
      }
      if (name === 'fhir_procedure') {
        await client.query(`CREATE INDEX IF NOT EXISTS idx_fhir_${batchSuffix}_procedure_patient_id ON fhir_procedure_${batchSuffix}(patient_id);`);
      }
      if (name === 'fhir_immunization') {
        await client.query(`CREATE INDEX IF NOT EXISTS idx_fhir_${batchSuffix}_immunization_patient_id ON fhir_immunization_${batchSuffix}(patient_id);`);
      }
      if (name === 'fhir_medication') {
        await client.query(`CREATE INDEX IF NOT EXISTS idx_fhir_${batchSuffix}_medication_patient_id ON fhir_medication_${batchSuffix}(patient_id);`);
      }
      if (name === 'fhir_allergy') {
        await client.query(`CREATE INDEX IF NOT EXISTS idx_fhir_${batchSuffix}_allergy_patient_id ON fhir_allergy_${batchSuffix}(patient_id);`);
      }
    }
    

    await client.query(insuranceTablesSql(batchSuffix));
    await client.query(`CREATE TABLE IF NOT EXISTS fhir_organization_${batchSuffix} (
      id SERIAL PRIMARY KEY, fhir_resource_id VARCHAR(255) UNIQUE NOT NULL, name TEXT, city VARCHAR(255),
      state VARCHAR(50), zip VARCHAR(20), phone VARCHAR(50), json_content JSONB, ingestion_batch_id VARCHAR(255))`);

      await client.query('COMMIT');
      res.json({ success: true, batchId: importBatchId, batchSuffix, tables: tableTypes.map(t => t.name.replace('fhir_', '')).concat('coverage', 'eob') });
    } catch (err) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Import error:', err.message || err.code);
      res.status(500).json({ success: false, error: 'Import failed', details: err.message });
    } finally {
      if (client) client.release();
    }
  });
}

module.exports = { GATED, passwordGate, register };
