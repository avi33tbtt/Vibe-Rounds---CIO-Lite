'use strict';
// Processing results, paging and download. Taken from VibeRounds-Clinical-Analytics-App (index.html).

let paginationState = {
    currentPage: 1,
    itemsPerPage: 10,
    totalPages: 1,
    sampleData: {}
};

function escapeHtml(text) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return String(text).replace(/[&<>"']/g, m => map[m]);
}

const escapeValues = row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === null || v === undefined ? v : escapeHtml(v)]));

function downloadJson(base, payload) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function displayResults(result, outputDiv, downloadBtn, originalFileName) {
    // Store result data for pagination
    paginationState.sampleData = {
        patients: result.samplePatients || [],
        conditions: result.sampleConditions || [],
        observations: result.sampleObservations || [],
        medications: result.sampleMedications || [],
        encounters: result.sampleEncounters || [],
        procedures: result.sampleProcedures || [],
        allergies: result.sampleAllergies || []
    };
    
    // Calculate total pages based on the largest sample array
    const maxSampleSize = Math.max(
        paginationState.sampleData.patients.length,
        paginationState.sampleData.conditions.length,
        paginationState.sampleData.observations.length,
        paginationState.sampleData.medications.length,
        paginationState.sampleData.encounters.length,
        paginationState.sampleData.procedures.length,
        paginationState.sampleData.allergies.length
    );
    
    paginationState.totalPages = Math.max(1, Math.ceil(maxSampleSize / paginationState.itemsPerPage));
    paginationState.currentPage = 1; // Reset to first page
    
    // Create a summary JSON for download
    const summaryJSON = {
        originalFileName: originalFileName,
        processedAt: new Date().toISOString(),
        counts: {
            patients: result.patientCount,
            conditions: result.conditionCount,
            observations: result.observationCount,
            medications: result.medicationCount,
            encounters: result.encounterCount,
            procedures: result.procedureCount,
            allergies: result.allergyCount
        },
        resourcesByType: result.resourcesByType,
        samplePatients: result.samplePatients,
        sampleConditions: result.sampleConditions,
        sampleObservations: result.sampleObservations,
        sampleMedications: result.sampleMedications,
        sampleEncounters: result.sampleEncounters,
        sampleProcedures: result.sampleProcedures,
        sampleAllergies: result.sampleAllergies
    };
    
    // Generate summary and resource breakdown (non-paginated)
    let html = `<h3>Processing Results</h3>`;
    html += `<p><strong>Original file:</strong> ${escapeHtml(originalFileName)}</p>`;
    
    html += `<div class="preprocess-summary">`;
    html += `<div class="summary-card"><h4>Patients</h4><div class="value">${result.patientCount}</div></div>`;
    html += `<div class="summary-card"><h4>Conditions</h4><div class="value">${result.conditionCount}</div></div>`;
    html += `<div class="summary-card"><h4>Observations</h4><div class="value">${result.observationCount}</div></div>`;
    html += `<div class="summary-card"><h4>Medications</h4><div class="value">${result.medicationCount}</div></div>`;
    html += `<div class="summary-card"><h4>Encounters</h4><div class="value">${result.encounterCount}</div></div>`;
    html += `<div class="summary-card"><h4>Procedures</h4><div class="value">${result.procedureCount}</div></div>`;
    html += `<div class="summary-card"><h4>Allergies</h4><div class="value">${result.allergyCount}</div></div>`;
    html += `</div>`;
    
    html += `<h4>Resource Type Breakdown</h4>`;
    html += `<ul>`;
    for (const [type, count] of Object.entries(result.resourcesByType)) {
        html += `<li><strong>${escapeHtml(type)}</strong>: ${count}</li>`;
    }
    html += `</ul>`;
    
    // Add paginated sample data container
    html += `<div id="paginatedSampleData"></div>`;
    
    outputDiv.innerHTML = html;
    downloadBtn.style.display = 'inline-block';
    downloadBtn.onclick = () => {
        downloadJson('fhir-summary', summaryJSON);
    };
    
    // Render the paginated sample data
    renderPaginatedResults();
    
    return summaryJSON;
}

function renderPaginatedResults() {
    const container = document.getElementById('paginatedSampleData');
    if (!container) return;
    
    let html = '';
    
    // Helper function to get paginated items
    const getPaginatedItems = (array) => {
        const start = (paginationState.currentPage - 1) * paginationState.itemsPerPage;
        const end = start + paginationState.itemsPerPage;
        return array.slice(start, end);
    };
    
    // Helper function to render a table
    const renderTable = (title, headers, rows, rowRenderer) => {
        if (rows.length === 0) return '';
        let tableHtml = `<h4>${title}</h4>`;
        tableHtml += `<table style="width:100%; border-collapse:collapse; margin-bottom:20px;"><thead><tr>`;
        headers.forEach(header => {
            tableHtml += `<th>${header}</th>`;
        });
        tableHtml += `</tr></thead><tbody>`;
        rows.forEach(row => {
            // file contents are untrusted: every value is escaped before it becomes HTML
            tableHtml += `<tr>${rowRenderer(escapeValues(row))}</tr>`;
        });
        tableHtml += `</tbody></table>`;
        return tableHtml;
    };
    
    // Render each sample type if it has data
    const paginatedPatients = getPaginatedItems(paginationState.sampleData.patients);
    if (paginatedPatients.length > 0) {
        html += renderTable(
            'Sample Patients',
            ['ID', 'Name', 'Gender', 'Birth Date'],
            paginatedPatients,
            p => `<td>${p.id}</td><td>${p.name}</td><td>${p.gender}</td><td>${p.birthDate}</td>`
        );
    }
    
    const paginatedConditions = getPaginatedItems(paginationState.sampleData.conditions);
    if (paginatedConditions.length > 0) {
        html += renderTable(
            'Sample Conditions (with coded data)',
            ['ID', 'Code', 'Code System', 'Description', 'Patient ID'],
            paginatedConditions,
            c => `<td>${c.id}</td><td>${c.code}</td><td>${c.codeSystem}</td><td>${c.display}</td><td>${c.patientId}</td>`
        );
    }
    
    const paginatedObservations = getPaginatedItems(paginationState.sampleData.observations);
    if (paginatedObservations.length > 0) {
        html += renderTable(
            'Sample Observations (with coded data)',
            ['ID', 'Code', 'Code System', 'Description', 'Value', 'Unit', 'Patient ID', 'Effective Date'],
            paginatedObservations,
            o => `<td>${o.id}</td><td>${o.code}</td><td>${o.codeSystem}</td><td>${o.display}</td><td>${o.value !== null ? o.value : 'N/A'}</td><td>${o.unit || 'N/A'}</td><td>${o.patientId}</td><td>${o.effectiveDate || 'N/A'}</td>`
        );
    }
    
    const paginatedMedications = getPaginatedItems(paginationState.sampleData.medications);
    if (paginatedMedications.length > 0) {
        html += renderTable(
            'Sample Medications (with coded data)',
            ['ID', 'Code', 'Code System', 'Description', 'Patient ID', 'Prescribed Date'],
            paginatedMedications,
            m => `<td>${m.id}</td><td>${m.code}</td><td>${m.codeSystem}</td><td>${m.display}</td><td>${m.patientId}</td><td>${m.prescribedDate || 'N/A'}</td>`
        );
    }
    
    // Add remaining sample types (encounters, procedures, allergies) without coded data for simplicity
    const paginatedEncounters = getPaginatedItems(paginationState.sampleData.encounters);
    if (paginatedEncounters.length > 0) {
        html += renderTable(
            'Sample Encounters',
            ['ID', 'Type', 'Patient ID', 'Date'],
            paginatedEncounters,
            e => `<td>${e.id}</td><td>${e.type || 'N/A'}</td><td>${e.patientId}</td><td>${e.startDate || 'N/A'}</td>`
        );
    }
    
    const paginatedProcedures = getPaginatedItems(paginationState.sampleData.procedures);
    if (paginatedProcedures.length > 0) {
        html += renderTable(
            'Sample Procedures',
            ['ID', 'Code', 'Description', 'Patient ID', 'Date'],
            paginatedProcedures,
            p => `<td>${p.id}</td><td>${p.code || 'N/A'}</td><td>${p.display || 'N/A'}</td><td>${p.patientId}</td><td>${p.performedDate || 'N/A'}</td>`
        );
    }
    
    const paginatedAllergies = getPaginatedItems(paginationState.sampleData.allergies);
    if (paginatedAllergies.length > 0) {
        html += renderTable(
            'Sample Allergies',
            ['ID', 'Code', 'Description', 'Patient ID', 'Reaction'],
            paginatedAllergies,
            a => `<td>${a.id}</td><td>${a.code || 'N/A'}</td><td>${a.display || 'N/A'}</td><td>${a.patientId}</td><td>${a.reaction || 'N/A'}</td>`
        );
    }
    
    container.innerHTML = html;
    
    // Update page info
    if (pageInfo) {
        pageInfo.textContent = `Page ${paginationState.currentPage} of ${paginationState.totalPages}`;
    }
    
    // Show/hide pagination buttons based on whether we have multiple pages
    if (paginationState.totalPages > 1) {
        preprocessPagination.style.display = 'flex';
        prevPageBtn.style.display = 'inline-block';
        nextPageBtn.style.display = 'inline-block';
    } else {
        preprocessPagination.style.display = 'none';
    }
}

document.getElementById('prevPageBtn').addEventListener('click', () => {
    if (paginationState.currentPage > 1) {
        paginationState.currentPage--;
        renderPaginatedResults();
    }
});

document.getElementById('nextPageBtn').addEventListener('click', () => {
    if (paginationState.currentPage < paginationState.totalPages) {
        paginationState.currentPage++;
        renderPaginatedResults();
    }
});
