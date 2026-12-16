'use strict';
// Reading JSON, NDJSON and CSV files and counting their resources. Taken from VibeRounds-Clinical-Analytics-App (index.html).

document.getElementById('fileInput').addEventListener('change', (e) => {
    const files = e.target.files;
    const fileSelectionInfo = document.getElementById('fileSelectionInfo');
    const fileSelectionDetails = document.getElementById('fileSelectionDetails');
    
    if (files.length === 0) {
        fileSelectionInfo.style.display = 'none';
        return;
    }
    
    // Analyze files
    let totalSize = 0;
    const fileTypes = {};
    const fileList = [];
    
    for (const file of files) {
        // Skip directory entries
        try {
            const entry = file.webkitGetAsEntry?.();
            if (entry && entry.isDirectory) continue;
        } catch (e) {
            // If we can't check, proceed anyway
        }
        
        totalSize += file.size;
        const ext = file.name.split('.').pop().toLowerCase();
        fileTypes[ext] = (fileTypes[ext] || 0) + 1;
        fileList.push({
            name: file.name,
            size: file.size,
            type: ext
        });
    }
    
    // Format size
    const formatSize = (bytes) => {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    };
    
    // Build details HTML
    let html = `<strong>${files.length} file${files.length !== 1 ? 's' : ''} selected</strong><br/>`;
    html += `Total size: ${formatSize(totalSize)}<br/>`;
    html += `File types: `;
    
    const typeEntries = Object.entries(fileTypes).map(([type, count]) => `${count} .${type}`);
    html += typeEntries.join(', ').replace(/[<>&]/g, '') + '<br/><br/>';
    
    // Show first 5 files
    html += `<strong>Files:</strong><br/>`;
    fileList.slice(0, 5).forEach(f => {
        html += `• ${f.name.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))} (${formatSize(f.size)})<br/>`;
    });
    if (fileList.length > 5) {
        html += `• ... and ${fileList.length - 5} more files<br/>`;
    }
    
    fileSelectionDetails.innerHTML = html;
    fileSelectionInfo.style.display = 'block';
});
// Shared with import-results.js, explorer.js and import-send.js
let currentResult = null;
let currentDownloadBtn = null;
let currentOutputDiv = null;

// Data-use notice: the import button stays disabled until the person confirms the data is consented, de-identified and ethically approved.
(function () {
    const box = document.getElementById('dataAttest'), btn = document.getElementById('processBtn');
    window.dataAttested = () => !!(box && box.checked);
    if (box && btn) box.addEventListener('change', () => { btn.disabled = !box.checked; btn.title = box.checked ? '' : 'Tick the confirmation in the notice above first'; });
})();
document.getElementById('processBtn').addEventListener('click', async () => {
    if (!window.dataAttested()) { alert('Please confirm that the data is consented, de-identified and ethically approved (tick the box in the notice at the top of this tab).'); return; }
    const fileInput = document.getElementById('fileInput');
    const preprocessResultsContainer = document.getElementById('preprocessResultsContainer');
    const preprocessOutput = document.getElementById('preprocessOutput');
    const downloadBtn = document.getElementById('downloadBtn');
    const processingProgress = document.getElementById('processingProgress');
    const preprocessPagination = document.getElementById('preprocessPagination');
    const pageInfo = document.getElementById('pageInfo');
    const prevPageBtn = document.getElementById('prevPageBtn');
    const nextPageBtn = document.getElementById('nextPageBtn');
    
    // Hide results and show progress - in tab4 context
    preprocessOutput.innerHTML = '';
    preprocessOutput.className = '';
    downloadBtn.style.display = 'none';
    processingProgress.style.display = 'block';
    preprocessResultsContainer.style.display = 'block'; // Show the results container in tab4
    preprocessPagination.style.display = 'none';
    
    // Clear global state
    currentResult = null;
    currentDownloadBtn = null;
    currentOutputDiv = null;
    
    const files = fileInput.files;
    if (files.length === 0) {
        preprocessOutput.innerHTML = '<p class="error">Please select files first.</p>';
        processingProgress.style.display = 'none';
        preprocessResultsContainer.style.display = 'none';
        return;
    }
    
    // Count non-directory files
    let validFileCount = 0;
    try {
        for (const file of files) {
            try {
                const entry = file.webkitGetAsEntry?.();
                if (entry && entry.isDirectory) continue;
            } catch (e) {
                // If we can't check, proceed anyway
            }
            validFileCount++;
        }
    } catch (e) {
        validFileCount = files.length;
    }
    
    // Update initial status
    const statusEl = document.getElementById('processingStatus');
    const progressBar = document.getElementById('progressBar');
    const progressDetails = document.getElementById('progressDetails');
    
    if (statusEl) statusEl.textContent = `Processing ${validFileCount} files...`;
    if (progressBar) progressBar.style.width = '0%';
    if (progressDetails) progressDetails.textContent = `0/${validFileCount} files processed`;
    
    try {
        // Process multiple files and aggregate results
        const aggregateResult = await processMultipleFiles(files);
        
        // Store global state
        currentResult = aggregateResult;
        currentDownloadBtn = downloadBtn;
        currentOutputDiv = preprocessOutput;
        
        // Show results and hide progress
        if (window.displayResults) displayResults(aggregateResult, preprocessOutput, downloadBtn, `${validFileCount} files processed`);
        processingProgress.style.display = 'none';
        // Pagination will be handled by displayResults/renderPaginatedResults
        
        // Show data explorer and action buttons (in tab4 context)
        if (window.showDataExplorerAndButtons) showDataExplorerAndButtons(aggregateResult, downloadBtn, preprocessOutput);
        
    } catch (err) {
        preprocessOutput.textContent = 'Error processing files: ' + err.message;
        preprocessOutput.className = 'error';
        console.error(err);
        processingProgress.style.display = 'none';
    }
});

async function processMultipleFiles(files) {
    let aggregateResult = {
        patientCount: 0,
        conditionCount: 0,
        observationCount: 0,
        medicationCount: 0,
        encounterCount: 0,
        procedureCount: 0,
        allergyCount: 0,
        resourcesByType: {},
        samplePatients: [],
        sampleConditions: [],
        sampleObservations: [],
        sampleMedications: [],
        sampleEncounters: [],
        sampleProcedures: [],
        sampleAllergies: [],
        bundles: []  // Store original bundles for import
    };
    
    // Count total files to process (excluding directories)
    let totalFiles = 0;
    let processedFiles = 0;
    try {
        for (const file of files) {
            try {
                const entry = file.webkitGetAsEntry?.();
                if (entry && entry.isDirectory) continue;
            } catch (e) {
                // If we can't check, proceed anyway
            }
            totalFiles++;
        }
    } catch (e) {
        totalFiles = files.length;
    }
    
    // Process each file
    for (const file of files) {
        // Filter out directory entries (belt and braces)
        try {
            const entry = file.webkitGetAsEntry?.();
            if (entry && entry.isDirectory) {
                console.warn(`Skipping directory: ${file.name}`);
                continue;
            }
        } catch (e) {
            // If we can't check, proceed anyway
        }
        
        if (file.name.toLowerCase().endsWith('.csv') && file.size > BIG_CSV_BYTES) {
            try {
                await streamCsvBatches(file, async (resources) => {
                    aggregateResult = aggregateResults(aggregateResult, processFhirData(resources));
                }, 5000, (b, t) => {
                    const pd = document.getElementById('progressDetails');
                    if (pd) pd.textContent = `${file.name}: ${(b / 1048576).toFixed(0)} / ${(t / 1048576).toFixed(0)} MB streamed`;
                });
                (aggregateResult.streamFiles = aggregateResult.streamFiles || []).push(file);
            } catch (e) {
                console.warn(`Error streaming CSV ${file.name}: ${e.message}`);
            }
            processedFiles++;
            continue;
        }
        
        let content;
        try {
            content = await readFileAsText(file);
        } catch (err) {
            console.warn(`Could not read file ${file.name}: ${err.message}`);
            continue;
        }
        
        let jsonData;
        const fileType = file.name.toLowerCase();
        
        // Detect file type and parse accordingly
        if (fileType.endsWith('.json')) {
            try {
                jsonData = JSON.parse(content);
            } catch (e) {
                console.warn(`Invalid JSON in file ${file.name}: ${e.message}`);
                continue;
            }
        } else if (fileType.endsWith('.ndjson')) {
            // Parse NDJSON: each line is a JSON object
            try {
                const lines = content.trim().split('\n').filter(line => line.trim().length > 0);
                jsonData = lines.map(line => JSON.parse(line));
            } catch (e) {
                console.warn(`Invalid NDJSON in file ${file.name}: ${e.message}`);
                continue;
            }
        } else if (fileType.endsWith('.csv')) {
            // Parse Synthea CSV format
            try {
                jsonData = parseSyntheaCsv(file, content);
            } catch (e) {
                console.warn(`Error parsing CSV file ${file.name}: ${e.message}`);
                continue;
            }
        } else {
            // Try to parse as JSON anyway
            try {
                jsonData = JSON.parse(content);
            } catch (e) {
                console.warn(`Skipping file ${file.name}: Not valid JSON`);
                continue;
            }
        }
        
        // Process the data and aggregate results
        const fileResult = processFhirData(jsonData);
        fileResult.bundle = jsonData;  // Store original bundle
        aggregateResult = aggregateResults(aggregateResult, fileResult);
        
        // Update progress
        processedFiles++;
        const progressPercent = Math.round((processedFiles / totalFiles) * 100);
        const progressBar = document.getElementById('progressBar');
        const progressDetails = document.getElementById('progressDetails');
        const processingStatus = document.getElementById('processingStatus');
        
        if (progressBar) progressBar.style.width = `${progressPercent}%`;
        if (progressDetails) progressDetails.textContent = `${processedFiles}/${totalFiles} files processed`;
        if (processingStatus) processingStatus.textContent = `Processing file ${processedFiles} of ${totalFiles}...`;
    }
    
    return aggregateResult;
}

function readFileAsText(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsText(file);
    });
}

function aggregateResults(agg, fileResult) {
    agg.patientCount += fileResult.patientCount;
    agg.conditionCount += fileResult.conditionCount;
    agg.observationCount += fileResult.observationCount;
    agg.medicationCount += fileResult.medicationCount;
    agg.encounterCount += fileResult.encounterCount;
    agg.procedureCount += fileResult.procedureCount;
    agg.allergyCount += fileResult.allergyCount;
    
    // Aggregate resource type breakdown
    for (const [type, count] of Object.entries(fileResult.resourcesByType)) {
        agg.resourcesByType[type] = (agg.resourcesByType[type] || 0) + count;
    }
    
    // Add sample patients (up to 1000 total)
    if (agg.samplePatients.length < 1000 && fileResult.samplePatients) {
        const needed = 1000 - agg.samplePatients.length;
        agg.samplePatients.push(...fileResult.samplePatients.slice(0, needed));
    }
    
    // Add sample conditions (up to 1000 total)
    if (agg.sampleConditions.length < 1000 && fileResult.sampleConditions) {
        const needed = 1000 - agg.sampleConditions.length;
        agg.sampleConditions.push(...fileResult.sampleConditions.slice(0, needed));
    }
    
    // Add sample observations (up to 1000 total)
    if (agg.sampleObservations.length < 1000 && fileResult.sampleObservations) {
        const needed = 1000 - agg.sampleObservations.length;
        agg.sampleObservations.push(...fileResult.sampleObservations.slice(0, needed));
    }
    
    // Add sample medications (up to 1000 total)
    if (agg.sampleMedications.length < 1000 && fileResult.sampleMedications) {
        const needed = 1000 - agg.sampleMedications.length;
        agg.sampleMedications.push(...fileResult.sampleMedications.slice(0, needed));
    }
    
    // Add sample encounters (up to 1000 total)
    if (agg.sampleEncounters.length < 1000 && fileResult.sampleEncounters) {
        const needed = 1000 - agg.sampleEncounters.length;
        agg.sampleEncounters.push(...fileResult.sampleEncounters.slice(0, needed));
    }
    
    // Add sample procedures (up to 1000 total)
    if (agg.sampleProcedures.length < 1000 && fileResult.sampleProcedures) {
        const needed = 1000 - agg.sampleProcedures.length;
        agg.sampleProcedures.push(...fileResult.sampleProcedures.slice(0, needed));
    }
    
    // Add sample allergies (up to 1000 total)
    if (agg.sampleAllergies.length < 1000 && fileResult.sampleAllergies) {
        const needed = 1000 - agg.sampleAllergies.length;
        agg.sampleAllergies.push(...fileResult.sampleAllergies.slice(0, needed));
    }
    
    // Preserve bundles array - concatenate from fileResult
    if (fileResult.bundle) {
        agg.bundles.push(fileResult.bundle);
    }
    
    return agg;
}

function processFhirData(data) {
    const result = {
        patientCount: 0,
        conditionCount: 0,
        observationCount: 0,
        medicationCount: 0,
        encounterCount: 0,
        procedureCount: 0,
        allergyCount: 0,
        resourcesByType: {},
        samplePatients: [],
        sampleConditions: [],
        sampleObservations: [],
        sampleMedications: [],
        sampleEncounters: [],
        sampleProcedures: [],
        sampleAllergies: []
    };
    
    // Helper to increment counters
    const increment = (type) => {
        result.resourcesByType[type] = (result.resourcesByType[type] || 0) + 1;
    };
    
    // Function to process a single resource
    const processResource = (resource) => {
        if (!resource || !resource.resourceType) return;
        const type = resource.resourceType;
        increment(type);
        
        // Count specific types
        switch(type) {
            case 'Patient':
                result.patientCount++;
                // Keep sample patients (up to 1000 total)
                if (result.samplePatients.length < 1000) {
                    result.samplePatients.push({
                        id: resource.id,
                        name: resource.name?.[0]?.given?.[0] + ' ' + resource.name?.[0]?.family || 'Unknown',
                        gender: resource.gender,
                        birthDate: resource.birthDate
                    });
                }
                break;
            case 'Condition':
                result.conditionCount++;
                // Keep sample conditions with coded data (up to 1000 total)
                if (result.sampleConditions.length < 1000) {
                    const code = resource.code?.coding?.[0];
                    result.sampleConditions.push({
                        id: resource.id,
                        code: code?.code || 'unknown',
                        codeSystem: code?.system || 'unknown',
                        display: code?.display || resource.code?.text || 'No description',
                        patientId: resource.subject?.reference?.replace(/^urn:uuid:|^Patient\//, '') || 'unknown'
                    });
                }
                break;
            case 'Observation':
                result.observationCount++;
                // Keep sample observations with coded data (up to 1000 total)
                if (result.sampleObservations.length < 1000) {
                    const code = resource.code?.coding?.[0];
                    let value = resource.valueQuantity?.value || resource.valueString || null;
                    let unit = resource.valueQuantity?.unit || null;
                    result.sampleObservations.push({
                        id: resource.id,
                        code: code?.code || 'unknown',
                        codeSystem: code?.system || 'unknown',
                        display: code?.display || resource.code?.text || 'No description',
                        value: value,
                        unit: unit,
                        patientId: resource.subject?.reference?.replace(/^urn:uuid:|^Patient\//, '') || 'unknown',
                        effectiveDate: resource.effectiveDateTime || resource.issued || null
                    });
                }
                break;
            case 'MedicationStatement':
            case 'MedicationRequest':
                result.medicationCount++;
                // Keep sample medications with coded data (up to 1000 total)
                if (result.sampleMedications.length < 1000) {
                    const code = resource.medicationCodeableConcept?.coding?.[0];
                    result.sampleMedications.push({
                        id: resource.id,
                        code: code?.code || 'unknown',
                        codeSystem: code?.system || 'unknown',
                        display: code?.display || resource.medicationCodeableConcept?.text || 'No description',
                        patientId: resource.subject?.reference?.replace(/^urn:uuid:|^Patient\//, '') || 'unknown',
                        prescribedDate: resource.effectiveDateTime || resource.authoredOn || null
                    });
                }
                break;
            case 'Encounter':
                result.encounterCount++;
                // Keep sample encounters with coded data (up to 1000 total)
                if (result.sampleEncounters.length < 1000) {
                    const type = resource.type?.[0]?.coding?.[0];
                    result.sampleEncounters.push({
                        id: resource.id,
                        type: type?.code || 'unknown',
                        codeSystem: type?.system || 'unknown',
                        display: type?.display || resource.type?.[0]?.text || 'No description',
                        patientId: resource.subject?.reference?.replace(/^urn:uuid:|^Patient\//, '') || 'unknown',
                        startDate: resource.period?.start || resource.start || 'N/A'
                    });
                }
                break;
            case 'Procedure':
                result.procedureCount++;
                // Keep sample procedures with coded data (up to 1000 total)
                if (result.sampleProcedures.length < 1000) {
                    const code = resource.code?.coding?.[0];
                    result.sampleProcedures.push({
                        id: resource.id,
                        code: code?.code || 'unknown',
                        codeSystem: code?.system || 'unknown',
                        display: code?.display || resource.code?.text || 'No description',
                        patientId: resource.subject?.reference?.replace(/^urn:uuid:|^Patient\//, '') || 'unknown',
                        performedDate: resource.performedDateTime || resource.performedPeriod?.start || 'N/A'
                    });
                }
                break;
            case 'AllergyIntolerance':
                result.allergyCount++;
                // Keep sample allergies with coded data (up to 1000 total)
                if (result.sampleAllergies.length < 1000) {
                    const code = resource.code?.coding?.[0];
                    result.sampleAllergies.push({
                        id: resource.id,
                        code: code?.code || 'unknown',
                        codeSystem: code?.system || 'unknown',
                        display: code?.display || resource.code?.text || 'No description',
                        patientId: resource.patient?.reference?.replace(/^urn:uuid:|^Patient\//, '') || 'unknown',
                        reaction: resource.reaction?.[0]?.manifestation?.[0]?.coding?.[0]?.display || 'Not specified',
                        onsetDate: resource.onsetDateTime || resource.onsetPeriod?.start || 'N/A'
                    });
                }
                break;
            default:
                // Other resource types
                break;
        }
    };
    
    // Process based on data structure
    if (Array.isArray(data)) {
        // Array of resources
        data.forEach(processResource);
    } else if (data && data.resourceType === 'Bundle' && Array.isArray(data.entry)) {
        // FHIR Bundle
        data.entry.forEach(entry => {
            if (entry && entry.resource) {
                processResource(entry.resource);
            }
        });
    } else if (data && data.resourceType) {
        // Single resource
        processResource(data);
    } else if (typeof data === 'object' && data !== null) {
        // Might be an object with resources nested - try to find any resourceType fields
        // For simplicity, we'll just treat it as a single resource if it has resourceType
        if (data.resourceType) {
            processResource(data);
        } else {
            // Try to detect if it's a collection of resources in known properties
            const possibleCollections = ['patient', 'condition', 'observation', 'medicationStatement', 'encounter', 'procedure', 'allergyIntolerance'];
            possibleCollections.forEach(collection => {
                if (Array.isArray(data[collection])) {
                    data[collection].forEach(item => {
                        if (item && item.resourceType) {
                            processResource(item);
                        }
                    });
                }
            });
        }
    }
    
    return result;
}

function parseCsvRow(row, headers) {
    const fields = {};
    let current = '';
    let inQuotes = false;
    let pos = 0;
    for (let i = 0; i < row.length; i++) {
        const char = row[i];
        if (char === '"') {
            inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
            fields[headers[pos]] = current.trim();
            current = '';
            pos++;
        } else {
            current += char;
        }
    }
    fields[headers[pos]] = current.trim();
    return fields;
}

function generateId() {
    return 'syn-' + Math.random().toString(36).substr(2, 9);
}

const BIG_CSV_BYTES = 100 * 1024 * 1024; // CSV files above this are streamed, never fully loaded into memory

async function streamCsvBatches(file, onBatch, batchRows = 5000, onProgress) {
    const reader = file.stream().getReader();
    const dec = new TextDecoder('utf-8');
    let header = null, carry = '', scanFrom = 0, inQ = false, rows = [], bytes = 0;
    const flush = async () => {
        if (!rows.length) return;
        const r = rows; rows = [];
        await onBatch(parseSyntheaCsv(file, header + '\n' + r.join('\n')));
    };
    const takeLine = async (line) => {
        if (line.endsWith('\r')) line = line.slice(0, -1);
        if (header === null) { header = line.replace(/^\uFEFF/, ''); return; }
        if (!line.trim()) return;
        rows.push(line);
        if (rows.length >= batchRows) await flush();
    };
    const feed = async (text) => {
        carry += text;
        let start = 0;
        for (let i = scanFrom; i < carry.length; i++) {
            const c = carry.charCodeAt(i);
            if (c === 34) inQ = !inQ;
            else if (c === 10 && !inQ) { const line = carry.slice(start, i); start = i + 1; await takeLine(line); }
        }
        carry = carry.slice(start);
        scanFrom = carry.length;
    };
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        await feed(dec.decode(value, { stream: true }));
        if (onProgress) onProgress(bytes, file.size);
    }
    await feed(dec.decode());
    if (carry.trim()) await takeLine(carry);
    await flush();
}

function parseSyntheaCsv(file, content) {
    const fileName = file.name.toLowerCase();
    const lines = content.trim().split('\n');
    if (lines.length < 2) return [];
    
    const headers = lines[0].split(',').map(h => h.trim());
    const rows = lines.slice(1).filter(l => l.trim());
    
    const resources = [];
    
    try {
        if (fileName.includes('patient')) {
            rows.forEach(row => {
                const fields = parseCsvRow(row, headers);
                resources.push({
                    resourceType: 'Patient',
                    id: fields.Id || generateId(),
                    name: [{
                        text: `${fields.FIRST || ''} ${fields.LAST || ''}`.trim(),
                        family: fields.LAST || '',
                        given: [fields.FIRST || '']
                    }],
                    gender: fields.GENDER === 'M' ? 'male' : (fields.GENDER === 'F' ? 'female' : 'unknown'),
                    birthDate: fields.BIRTHDATE,
                    address: [{
                        text: `${fields.ADDRESS || ''}, ${fields.CITY || ''}, ${fields.STATE || ''} ${fields.ZIP || ''}`.trim()
                    }]
                });
            });
        } else if (fileName.includes('condition')) {
            rows.forEach(row => {
                const fields = parseCsvRow(row, headers);
                resources.push({
                    resourceType: 'Condition',
                    id: generateId(),
                    code: {
                        coding: [{
                            system: 'http://snomed.info/sct',
                            code: fields.CODE,
                            display: fields.DESCRIPTION
                        }],
                        text: fields.DESCRIPTION
                    },
                    subject: { reference: `Patient/${fields.PATIENT}` },
                    encounter: fields.ENCOUNTER ? { reference: `Encounter/${fields.ENCOUNTER}` } : undefined,
                    recordedDate: fields.START,
                    onsetDateTime: fields.START
                });
            });
        } else if (fileName.includes('observation')) {
            rows.forEach(row => {
                const fields = parseCsvRow(row, headers);
                resources.push({
                    resourceType: 'Observation',
                    id: generateId(),
                    code: {
                        coding: [{
                            system: 'http://loinc.org',
                            code: fields.CODE,
                            display: fields.DESCRIPTION
                        }],
                        text: fields.DESCRIPTION
                    },
                    subject: { reference: `Patient/${fields.PATIENT}` },
                    effectiveDateTime: fields.DATE,
                    valueQuantity: fields.VALUE ? { value: parseFloat(fields.VALUE), unit: fields.UNITS } : null
                });
            });
        } else if (fileName.includes('medication')) {
            rows.forEach(row => {
                const fields = parseCsvRow(row, headers);
                resources.push({
                    resourceType: 'MedicationStatement',
                    id: generateId(),
                    medicationCodeableConcept: {
                        coding: [{
                            system: 'http://www.nlm.nih.gov/research/umls/rxnorm',
                            code: fields.CODE,
                            display: fields.DESCRIPTION
                        }],
                        text: fields.DESCRIPTION
                    },
                    subject: { reference: `Patient/${fields.PATIENT}` },
                    effectiveDateTime: fields.START
                });
            });
        } else if (fileName.includes('encounter')) {
            rows.forEach(row => {
                const fields = parseCsvRow(row, headers);
                resources.push({
                    resourceType: 'Encounter',
                    id: fields.Id || generateId(),
                    status: 'finished',
                    class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: fields.ENCOUNTERCLASS },
                    type: [{
                        coding: [{
                            system: 'http://snomed.info/sct',
                            code: fields.CODE,
                            display: fields.DESCRIPTION
                        }]
                    }],
                    subject: { reference: `Patient/${fields.PATIENT}` },
                    period: {
                        start: fields.START,
                        end: fields.STOP
                    }
                });
            });
        } else if (fileName.includes('procedure')) {
            rows.forEach(row => {
                const fields = parseCsvRow(row, headers);
                resources.push({
                    resourceType: 'Procedure',
                    id: generateId(),
                    code: {
                        coding: [{
                            system: 'http://snomed.info/sct',
                            code: fields.CODE,
                            display: fields.DESCRIPTION
                        }],
                        text: fields.DESCRIPTION
                    },
                    subject: { reference: `Patient/${fields.PATIENT}` },
                    performedDateTime: fields.DATE
                });
            });
        } else if (fileName.includes('organization')) {
            rows.forEach(row => {
                const f = parseCsvRow(row, headers);
                resources.push({
                    resourceType: 'Organization',
                    id: f.Id || generateId(),
                    name: f.NAME,
                    address: [{ line: [f.ADDRESS || ''], city: f.CITY, state: f.STATE, postalCode: f.ZIP }],
                    telecom: f.PHONE ? [{ system: 'phone', value: f.PHONE }] : undefined
                });
            });
        } else if (fileName.includes('allergy')) {
            rows.forEach(row => {
                const fields = parseCsvRow(row, headers);
                resources.push({
                    resourceType: 'AllergyIntolerance',
                    id: generateId(),
                    clinicalStatus: {
                        coding: [{
                            system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical',
                            code: 'active'
                        }]
                    },
                    code: {
                        coding: [{
                            system: 'http://snomed.info/sct',
                            code: fields.CODE,
                            display: fields.DESCRIPTION
                        }]
                    },
                    patient: { reference: `Patient/${fields.PATIENT}` }
                });
            });
        }
    } catch (e) {
        console.warn(`Error parsing CSV file ${file.name}: ${e.message}`);
    }
    
    return resources;
}
