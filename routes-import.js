'use strict';
// Import password lock and import routes. Taken from VibeRounds-Clinical-Analytics-App (server.js).
const crypto = require('crypto');
const { normPath } = require('./auth');
const { insuranceTablesSql } = require('./schema');
const { from: copyFrom } = require('pg-copy-streams');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const { coverageRow, claimRow, claimsCovered } = require('./insurance-rows');

// Routes that write data. They need the data:import permission (sign-in gate) AND the import password.
const GATED = new Set(['/api/import-fhir', '/api/init-schema', '/api/ehr/test', '/api/ehr/fetch']);   // ehr: outbound requests and imports
// Deleting a batch or group needs them too
const DELETE_GATED = /^\/api\/(batches|batch-groups)\//;
const gated = req => (req.method === 'POST' && GATED.has(normPath(req.path))) || (req.method === 'DELETE' && DELETE_GATED.test(normPath(req.path)));
const sha = v => crypto.createHash('sha256').update(String(v)).digest();
const sameSecret = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

// Mount after the sign-in gate and before the body parser, so a refused request never has its body read.
// Fail closed: with no IMPORT_PASSWORD set, imports are refused.
function passwordGate(env = process.env) {
  const fails = new Map();   // ip -> { n, until }: 10 wrong passwords lock that address for 5 minutes
  return (req, res, next) => {
    if (!gated(req)) return next();
    const expected = env.IMPORT_PASSWORD;
    if (!expected) return res.status(503).json({ success: false, error: 'Imports and deletes are locked: set IMPORT_PASSWORD on the server and restart.' });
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
const stripRef = (r) => (typeof r === 'string' && r) ? r.replace(/^urn:uuid:/, '').replace(/^Patient\//, '') : null;
const cleanStr = (v) => (v === undefined || v === null) ? null : String(v).replace(/\u0000/g, '');
const safeDate = (v) => {
  if (!v) return null;
  const m = String(v).match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/);
  if (!m) return null;
  const mm = m[2] || '01', dd = m[3] || '01';
  return (+mm >= 1 && +mm <= 12 && +dd >= 1 && +dd <= 31) ? `${m[1]}-${mm}-${dd}` : null;
};
const safeTs = (v) => {
  if (!v) return null;
  const d = safeDate(v); if (!d) return null;
  const t = String(v).match(/T(\d{2}:\d{2}(?::\d{2})?)/);
  return t ? `${d} ${t[1]}` : d;
};
const safeNum = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const safeJson = (o) => JSON.stringify(o).replace(/\\u0000/g, '');
const PAYER_SYSTEM = 'urn:vibe-rounds:payer-type';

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
    let importedCounts = {
      patients: 0,
      conditions: 0,
      observations: 0,
      medications: 0,
      encounters: 0,
      procedures: 0,
      immunizations: 0,
      allergies: 0,
      coverages: 0,
      claims: 0,
      organizations: 0,
      skipped: 0
    };
    const skippedErrors = [];
    const DEFS = {
      organization: { tbl: 'fhir_organization', ts: false, cols: ['fhir_resource_id','name','city','state','zip','phone','json_content','ingestion_batch_id'], upd: ['name','city','state','zip','phone','json_content'] },
      patient:      { tbl: 'fhir_patient',      ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','gender','birth_date','address','json_content','ingestion_batch_id'], upd: ['gender','birth_date','address','json_content','ingestion_batch_id'] },
      diagnosis:    { tbl: 'fhir_diagnosis',    ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','code','code_system','onset_date','json_content','ingestion_batch_id'], upd: ['patient_id','code','code_system','onset_date','json_content','ingestion_batch_id'] },
      observation:  { tbl: 'fhir_observation',  ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','code','code_system','value','unit','effective_date','json_content','ingestion_batch_id'], upd: ['patient_id','code','code_system','value','unit','effective_date','json_content','ingestion_batch_id'] },
      medication:   { tbl: 'fhir_medication',   ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','medication_code','prescribed_date','json_content','ingestion_batch_id'], upd: ['patient_id','medication_code','prescribed_date','json_content','ingestion_batch_id'] },
      encounter:    { tbl: 'fhir_encounter',    ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','encounter_type','start_date','end_date','json_content','ingestion_batch_id'], upd: ['patient_id','encounter_type','start_date','end_date','json_content','ingestion_batch_id'] },
      procedure:    { tbl: 'fhir_procedure',    ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','code','performed_date','json_content','ingestion_batch_id'], upd: ['patient_id','code','performed_date','json_content','ingestion_batch_id'] },
      immunization: { tbl: 'fhir_immunization', ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','vaccine_code','occurrence_date','json_content','ingestion_batch_id'], upd: ['patient_id','vaccine_code','occurrence_date','json_content','ingestion_batch_id'] },
      allergy:      { tbl: 'fhir_allergy',      ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','substance','reaction','severity','json_content','ingestion_batch_id'], upd: ['patient_id','substance','reaction','severity','json_content','ingestion_batch_id'] },
      coverage:     { tbl: 'fhir_coverage',     ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','status','payer_type_code','payer_type_system','payer_name','plan_name','period_start','period_end','json_content','ingestion_batch_id'], upd: ['patient_id','status','payer_type_code','payer_type_system','payer_name','plan_name','period_start','period_end','json_content','ingestion_batch_id'] },
      eob:          { tbl: 'fhir_eob',          ts: true,  cols: ['fhir_resource_id','fhir_resource_type','patient_id','encounter_id','claim_type','status','outcome','service_start','service_end','payer_type_code','billed_amount','allowed_amount','paid_amount','patient_amount','currency','json_content','ingestion_batch_id'], upd: ['patient_id','encounter_id','claim_type','status','outcome','service_start','service_end','payer_type_code','billed_amount','allowed_amount','paid_amount','patient_amount','currency','json_content','ingestion_batch_id'] }
    };
    const upsertSet = (d) => d.upd.map(c => `${c} = EXCLUDED.${c}`).join(', ') + (d.ts ? ', imported_at = NOW()' : '');
    // Single-row upsert (safe mode)
    const insertSql = (d) => `INSERT INTO ${d.tbl}_${batchSuffix} (${d.cols.join(', ')}${d.ts ? ', imported_at' : ''})
      VALUES (${d.cols.map((_, i) => '$' + (i + 1)).join(', ')}${d.ts ? ', NOW()' : ''})
      ON CONFLICT (fhir_resource_id) DO UPDATE SET ${upsertSet(d)}`;
    // CSV field for COPY: NULL = unquoted empty, everything else quoted
    const csvField = (v) => (v === null || v === undefined) ? '' : '"' + String(v).replace(/"/g, '""') + '"';
    // Bulk path: COPY rows into a temp staging table, then one set-based upsert into the real table
    const bulkLoad = async (key, rows) => {
      const d = DEFS[key];
      const stg = `stg_${key}`;
      await client.query(`DROP TABLE IF EXISTS ${stg}`);
      await client.query(`CREATE TEMP TABLE ${stg} ON COMMIT DROP AS SELECT ${d.cols.join(', ')} FROM ${d.tbl}_${batchSuffix} WITH NO DATA`);
      const copyStream = client.query(copyFrom(`COPY ${stg} (${d.cols.join(', ')}) FROM STDIN WITH (FORMAT csv)`));
      function* chunks() {
        const PER = 2000;
        for (let i = 0; i < rows.length; i += PER) {
          yield rows.slice(i, i + PER).map(r => r.map(csvField).join(',')).join('\n') + '\n';
        }
      }
      await pipeline(Readable.from(chunks()), copyStream);
      // DISTINCT ON keeps the last occurrence of a duplicated resource id (matches row-by-row upsert semantics)
      await client.query(`INSERT INTO ${d.tbl}_${batchSuffix} (${d.cols.join(', ')}${d.ts ? ', imported_at' : ''})
        SELECT DISTINCT ON (fhir_resource_id) ${d.cols.join(', ')}${d.ts ? ', NOW()' : ''} FROM ${stg}
        ORDER BY fhir_resource_id, ctid DESC
        ON CONFLICT (fhir_resource_id) DO UPDATE SET ${upsertSet(d)}`);
      await client.query(`DROP TABLE ${stg}`);
    };

    // Fast mode (COPY, no per-row work in the DB) first; if anything fails, the chunk is rolled back
    // and replayed in safe mode where each resource gets its own savepoint and bad ones are skipped.
    const runAll = async (safe) => {
    for (const k of Object.keys(importedCounts)) importedCounts[k] = 0;
    skippedErrors.length = 0;
    const buf = {};
    for (const k of Object.keys(DEFS)) buf[k] = [];
    const emit = async (key, vals) => {
      if (safe) await client.query(insertSql(DEFS[key]), vals);
      else buf[key].push(vals);
    };
    const billedByEob = claimsCovered(bundle.entry);
    for (const entry of bundle.entry) {
      const resource = entry.resource;
      if (!resource || !resource.resourceType) continue;
      
      const resourceType = resource.resourceType;
      const resourceId = cleanStr(resource.id) || `unknown_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      
      // Store the full JSON for reference
      const jsonContent = safeJson(resource);
      
      if (safe) await client.query('SAVEPOINT res_sp');
      try {
      switch (resourceType) {
        case 'Organization': {
          const addr = resource.address?.[0] || {};
          await emit('organization', [resourceId, cleanStr(resource.name), cleanStr(addr.city), cleanStr(addr.state), cleanStr(addr.postalCode), cleanStr(resource.telecom?.[0]?.value), jsonContent, importBatchId]);
          importedCounts.organizations++;
          break;
        }
        case 'Patient': {
          const gender = resource.gender || 'unknown';
          const birthDate = safeDate(resource.birthDate);
          const address = resource.address ? JSON.stringify(resource.address[0]) : null;
          await emit('patient', [resourceId, resourceType, resourceId, gender, birthDate, address, jsonContent, importBatchId]);
          importedCounts.patients++;
          break;
        }
        case 'Condition': {
          const patientId = stripRef(resource.subject?.reference) || stripRef(resource.patient?.reference) || 'unknown';
          const code = resource.code?.coding?.[0]?.code || null;
          const codeSystem = resource.code?.coding?.[0]?.system || null;
          const onsetDate = safeTs(resource.onsetDateTime || resource.recordedDate);
          await emit('diagnosis', [resourceId, resourceType, patientId, code, codeSystem, onsetDate, jsonContent, importBatchId]);
          importedCounts.conditions++;
          break;
        }
        case 'Observation': {
          const patientId = stripRef(resource.subject?.reference) || stripRef(resource.patient?.reference) || 'unknown';
          const code = resource.code?.coding?.[0]?.code || null;
          const codeSystem = resource.code?.coding?.[0]?.system || null;
          const value = safeNum(resource.valueQuantity?.value ?? resource.valueInteger ?? resource.valueString);
          const unit = resource.valueQuantity?.unit || null;
          const effectiveDate = safeTs(resource.effectiveDateTime || resource.issued);
          await emit('observation', [resourceId, resourceType, patientId, code, codeSystem, value, unit, effectiveDate, jsonContent, importBatchId]);
          importedCounts.observations++;
          break;
        }
        case 'Encounter': {
          const patientId = stripRef(resource.subject?.reference) || stripRef(resource.patient?.reference) || 'unknown';
          const encounterType = resource.class?.code || null;
          const startDate = safeTs(resource.period?.start);
          const endDate = safeTs(resource.period?.end);
          await emit('encounter', [resourceId, resourceType, patientId, encounterType, startDate, endDate, jsonContent, importBatchId]);
          importedCounts.encounters++;
          break;
        }
        case 'MedicationStatement':
        case 'MedicationRequest': {
          const patientId = stripRef(resource.subject?.reference) || stripRef(resource.patient?.reference) || 'unknown';
          // a Prescription (ABDM) points at a Medication entry of the same Bundle; take the code from it when there is no inline code
          const medRef = resource.medicationReference?.reference, medRes = medRef && bundle.entry.find(x => x.fullUrl === medRef || (x.resource && (medRef === 'urn:uuid:' + x.resource.id || medRef.endsWith('/' + x.resource.id))))?.resource;
          const medCode = cleanStr(resource.medicationCodeableConcept?.coding?.[0]?.code) || cleanStr(medRes?.resourceType === 'Medication' ? medRes.code?.coding?.[0]?.code : null) || null;
          const prescribedDate = safeTs(resource.effectiveDateTime || resource.authoredOn);
          await emit('medication', [resourceId, resourceType, patientId, medCode, prescribedDate, jsonContent, importBatchId]);
          importedCounts.medications++;
          break;
        }
        case 'Procedure': {
          const patientId = stripRef(resource.subject?.reference) || stripRef(resource.patient?.reference) || 'unknown';
          const code = resource.code?.coding?.[0]?.code || null;
          const performedDate = safeTs(resource.performedDateTime || resource.performedPeriod?.start);
          await emit('procedure', [resourceId, resourceType, patientId, code, performedDate, jsonContent, importBatchId]);
          importedCounts.procedures++;
          break;
        }
        case 'Immunization': {
          const patientId = stripRef(resource.patient?.reference) || stripRef(resource.subject?.reference) || 'unknown';
          const vaccineCode = resource.vaccineCode?.coding?.[0]?.code || null;
          const occurrenceDate = safeTs(resource.occurrenceDateTime || resource.occurrenceString);
          await emit('immunization', [resourceId, resourceType, patientId, vaccineCode, occurrenceDate, jsonContent, importBatchId]);
          importedCounts.immunizations++;
          break;
        }
        case 'AllergyIntolerance': {
          const patientId = stripRef(resource.patient?.reference) || 'unknown';
          const substance = resource.code?.coding?.[0]?.display || resource.code?.text || null;
          const reaction = resource.reaction?.[0]?.manifestation?.[0]?.coding?.[0]?.display || null;
          const severity = resource.reaction?.[0]?.severity || null;
          await emit('allergy', [resourceId, resourceType, patientId, substance, reaction, severity, jsonContent, importBatchId]);
          importedCounts.allergies++;
          break;
        }
        case 'Coverage': {
          const c = coverageRow(resource, PAYER_SYSTEM);
          if (!c) { importedCounts.skipped++; break; }
          await emit('coverage', [resourceId, resourceType, c.patient_id, c.status, c.payer_type_code, c.payer_type_system, c.payer_name, c.plan_name, safeDate(c.period_start), safeDate(c.period_end), jsonContent, importBatchId]);
          importedCounts.coverages++;
          break;
        }
        case 'ExplanationOfBenefit':
        case 'Claim': {
          if (resourceType === 'Claim' && billedByEob.has(resourceId)) break;   // its ExplanationOfBenefit is stored instead
          const c = claimRow(resource, PAYER_SYSTEM);
          if (!c) { importedCounts.skipped++; break; }
          const id = resourceType === 'Claim' ? `Claim/${resourceId}` : resourceId;
          await emit('eob', [id, resourceType, c.patient_id, c.encounter_id, c.claim_type, c.status, c.outcome, safeTs(c.service_start), safeTs(c.service_end), c.payer_type_code, c.billed_amount, c.allowed_amount, c.paid_amount, c.patient_amount, c.currency, jsonContent, importBatchId]);
          importedCounts.claims++;
          break;
        }
      }
      if (safe) await client.query('RELEASE SAVEPOINT res_sp');
      } catch (rowErr) {
        if (!safe) throw rowErr;
        await client.query('ROLLBACK TO SAVEPOINT res_sp');
        importedCounts.skipped++;
        if (skippedErrors.length < 5) skippedErrors.push(`${resourceType}/${resourceId}: ${rowErr.message}`);
      }
    }
    if (!safe) {
      for (const key of Object.keys(DEFS)) {
        if (buf[key].length) await bulkLoad(key, buf[key]);
      }
    }
    };
    await client.query('SAVEPOINT chunk_sp');
    try {
      await runAll(false);
      await client.query('RELEASE SAVEPOINT chunk_sp');
    } catch (fastErr) {
      console.warn('Fast import failed, replaying chunk in safe mode:', fastErr.message);
      await client.query('ROLLBACK TO SAVEPOINT chunk_sp');
      await runAll(true);
    }
    // A claim names its Coverage, not its payer type: copy the code over (also when the two arrived in different chunks).
    await client.query(`UPDATE fhir_eob_${batchSuffix} e SET payer_type_code = c.payer_type_code FROM fhir_coverage_${batchSuffix} c
      WHERE e.payer_type_code IS NULL AND c.payer_type_code IS NOT NULL AND c.patient_id = e.patient_id
        AND c.fhir_resource_id = regexp_replace(COALESCE(
          jsonb_path_query_first(e.json_content, '$.insurance[*] ? (@.focal == true).coverage.reference') #>> '{}',
          e.json_content #>> '{insurance,0,coverage,reference}'), '^(urn:uuid:|.*Coverage/)', '')`);
    

      await client.query('COMMIT');
      res.json({
        success: true,
        batchId: importBatchId,
        batchSuffix,
        tables: tableTypes.map(t => t.name.replace('fhir_', '')).concat('coverage', 'eob'),
        imported: importedCounts,
        skippedSamples: skippedErrors,
        message: `Successfully imported FHIR data batch ${importBatchId} into batch-specific tables`
      });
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
