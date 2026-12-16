'use strict';
// Database schema. Taken from VibeRounds-Clinical-Analytics-App (server.js): the FHIR and insurance tables only.
// Safe to run again: everything is IF NOT EXISTS.

const insuranceTablesSql = (sfx) => {
  const s = sfx ? `_${sfx}` : '', ix = sfx ? `idx_fhir_${sfx}` : 'idx_fhir';
  return `
        CREATE TABLE IF NOT EXISTS fhir_coverage${s} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'Coverage',
          patient_id VARCHAR(255) NOT NULL,
          status VARCHAR(50),
          payer_type_code VARCHAR(100),
          payer_type_system VARCHAR(255),
          payer_name VARCHAR(255),
          plan_name VARCHAR(255),
          period_start DATE,
          period_end DATE,
          json_content JSONB,
          ingestion_batch_id VARCHAR(255),
          imported_at TIMESTAMP DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS fhir_eob${s} (
          id SERIAL PRIMARY KEY,
          fhir_resource_id VARCHAR(255) UNIQUE NOT NULL,
          fhir_resource_type VARCHAR(50) NOT NULL DEFAULT 'ExplanationOfBenefit',
          patient_id VARCHAR(255) NOT NULL,
          encounter_id VARCHAR(255),
          claim_type VARCHAR(20),
          status VARCHAR(50),
          outcome VARCHAR(50),
          service_start TIMESTAMP,
          service_end TIMESTAMP,
          payer_type_code VARCHAR(100),
          billed_amount NUMERIC,
          allowed_amount NUMERIC,
          paid_amount NUMERIC,
          patient_amount NUMERIC,
          currency VARCHAR(10),
          json_content JSONB,
          ingestion_batch_id VARCHAR(255),
          imported_at TIMESTAMP DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS ${ix}_coverage_patient_id ON fhir_coverage${s}(patient_id);
        CREATE INDEX IF NOT EXISTS ${ix}_coverage_batch ON fhir_coverage${s}(ingestion_batch_id);
        CREATE INDEX IF NOT EXISTS ${ix}_eob_patient_id ON fhir_eob${s}(patient_id);
        CREATE INDEX IF NOT EXISTS ${ix}_eob_batch ON fhir_eob${s}(ingestion_batch_id);
  `;
};

const SCHEMA_SQL = `
      -- Patients table
      CREATE TABLE IF NOT EXISTS fhir_patient (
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

      -- Encounters table
      CREATE TABLE IF NOT EXISTS fhir_encounter (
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

      -- Observations (labs, vitals) table
      CREATE TABLE IF NOT EXISTS fhir_observation (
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

      -- Diagnoses/Conditions table
      CREATE TABLE IF NOT EXISTS fhir_diagnosis (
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

      -- Procedures table
      CREATE TABLE IF NOT EXISTS fhir_procedure (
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

      -- Immunizations table
      CREATE TABLE IF NOT EXISTS fhir_immunization (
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

      -- Medications table
      CREATE TABLE IF NOT EXISTS fhir_medication (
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

      -- Allergies table
      CREATE TABLE IF NOT EXISTS fhir_allergy (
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

      -- Create indexes for common queries
      CREATE INDEX IF NOT EXISTS idx_fhir_patient_patient_id ON fhir_patient(patient_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_patient_batch ON fhir_patient(ingestion_batch_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_encounter_patient_id ON fhir_encounter(patient_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_encounter_batch ON fhir_encounter(ingestion_batch_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_observation_patient_id ON fhir_observation(patient_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_observation_code ON fhir_observation(code);
      CREATE INDEX IF NOT EXISTS idx_fhir_observation_batch ON fhir_observation(ingestion_batch_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_diagnosis_patient_id ON fhir_diagnosis(patient_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_diagnosis_code ON fhir_diagnosis(code);
      CREATE INDEX IF NOT EXISTS idx_fhir_diagnosis_batch ON fhir_diagnosis(ingestion_batch_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_procedure_patient_id ON fhir_procedure(patient_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_procedure_batch ON fhir_procedure(ingestion_batch_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_immunization_patient_id ON fhir_immunization(patient_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_immunization_batch ON fhir_immunization(ingestion_batch_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_medication_patient_id ON fhir_medication(patient_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_medication_batch ON fhir_medication(ingestion_batch_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_allergy_patient_id ON fhir_allergy(patient_id);
      CREATE INDEX IF NOT EXISTS idx_fhir_allergy_batch ON fhir_allergy(ingestion_batch_id);
` + insuranceTablesSql('');

// Start-up: the hello-world messages table, then the schema
const STARTUP_SQL = `
      -- Code enrichment (V3 / V5): one decision per (domain, text_key), for all batches. Strings and codes only, no patient ids.
      -- A code is optional while a row is only proposed; an approved or edited row must carry one.
      CREATE TABLE IF NOT EXISTS code_enrichment (
        id SERIAL PRIMARY KEY,
        domain VARCHAR(2) NOT NULL CHECK (domain IN ('dx','rx','ob','pr','al','im')),
        text_key VARCHAR(500) NOT NULL,
        system VARCHAR(200),
        code VARCHAR(100),
        display VARCHAR(500),
        assertion VARCHAR(10) NOT NULL DEFAULT 'confirmed' CHECK (assertion IN ('confirmed','suspected','negated')),
        status VARCHAR(10) NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','edited','rejected')),
        confidence NUMERIC(4,3) CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
        model VARCHAR(100),
        prompt_version VARCHAR(40),
        llm_pick JSONB,
        bulk_approved BOOLEAN NOT NULL DEFAULT FALSE,
        reviewed_by VARCHAR(255),
        reviewed_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE (domain, text_key),
        CHECK (status NOT IN ('approved','edited') OR (code IS NOT NULL AND system IS NOT NULL AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
      );
      CREATE INDEX IF NOT EXISTS idx_code_enrichment_status ON code_enrichment(status);

      -- App settings (read by the Reference ranges switches lab_ranges_use_demo and lab_ranges_convert; same shape as llm.js)
      CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());

      -- Reference ranges (lab limits only): one reviewer range per (LOINC code, unit, sex, age band). No patient data.
      -- key = LOINC code; key2 = unit / sex / age band packed by lab-ranges.js encodeKey2(). Closed to the read-only role.
      CREATE TABLE IF NOT EXISTS concept_overrides (
        id SERIAL PRIMARY KEY,
        kind VARCHAR(20) NOT NULL CHECK (kind IN ('lab_limit')),
        key VARCHAR(100) NOT NULL,
        key2 VARCHAR(100) NOT NULL DEFAULT '',
        decision VARCHAR(10) NOT NULL CHECK (decision IN ('accepted','rejected','edited')),
        label VARCHAR(200),
        abnormal_low NUMERIC,
        abnormal_high NUMERIC,
        note VARCHAR(500),
        source VARCHAR(20) NOT NULL DEFAULT 'manual',
        reviewed_by VARCHAR(60) NOT NULL,
        reviewed_at TIMESTAMP DEFAULT NOW(),
        UNIQUE (kind, key, key2)
      );

      -- Initialize messages table for hello world endpoint
      CREATE TABLE IF NOT EXISTS messages (
        id SERIAL PRIMARY KEY,
        content VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      );
      
      -- Remove duplicate messages from earlier runs, keep the oldest of each
      DELETE FROM messages a USING messages b WHERE a.content = b.content AND a.id > b.id;
      CREATE UNIQUE INDEX IF NOT EXISTS messages_content_uniq ON messages (content);
      
      INSERT INTO messages (content) SELECT 'Hello from CIO Lite!' WHERE NOT EXISTS (SELECT 1 FROM messages WHERE content = 'Hello from CIO Lite!');
` + SCHEMA_SQL;

module.exports = { SCHEMA_SQL, STARTUP_SQL, insuranceTablesSql };
