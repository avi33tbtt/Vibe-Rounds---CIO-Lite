'use strict';
// Patient data explorer: toolbar, patients, conditions, observations, medications. Taken from VibeRounds-Clinical-Analytics-App (index.html).

let explorerState = {
    data: null,
    filteredPatients: [],
    filteredConditions: [],
    filteredObservations: [],
    filteredMedications: [],
    filteredEncounters: [],
    filteredProcedures: [],
    filteredAllergies: []
};

function showDataExplorerAndButtons(result, downloadBtn, outputDiv) {
    currentResult = result;
    currentDownloadBtn = downloadBtn;
    currentOutputDiv = outputDiv;

    // Store all processable data in explorer state
    explorerState.data = result;
    explorerState.filteredPatients = result.samplePatients || [];
    explorerState.filteredConditions = result.sampleConditions || [];
    explorerState.filteredObservations = result.sampleObservations || [];
    explorerState.filteredMedications = result.sampleMedications || [];
    explorerState.filteredEncounters = result.sampleEncounters || [];
    explorerState.filteredProcedures = result.sampleProcedures || [];
    explorerState.filteredAllergies = result.sampleAllergies || [];

    const explorerSection = document.getElementById('dataExplorerSection');
    explorerSection.style.display = 'block';
    
    // Show action buttons
    downloadBtn.style.display = 'inline-block';
    if (window.showImportButton) showImportButton(outputDiv);
    const exploreBtn = document.getElementById('exploreDataBtn');
    if (exploreBtn) exploreBtn.style.display = 'inline-block';
    const download2 = document.getElementById('downloadBtn2');
    download2.style.display = 'inline-block';
    download2.onclick = () => downloadBtn.click();

    // Wire up the view selector and search on first show
    if (!explorerState.initialized) {
        explorerState.initialized = true;
        document.getElementById('explorerView').addEventListener('change', renderExplorer);
        document.getElementById('explorerSearch').addEventListener('input', renderExplorer);
        document.getElementById('closePatientDetailBtn').addEventListener('click', closePatientDetail);
        // Patient rows: no inline handlers, so an id from a file is never run as script
        document.getElementById('explorerContent').addEventListener('click', e => {
            const row = e.target.closest('tr[data-patient]');
            if (row) showPatientDetail(row.dataset.patient);
        });
        // Toggle explorer section with the explore button
        const exploreBtn = document.getElementById('exploreDataBtn');
        if (exploreBtn) {
            exploreBtn.addEventListener('click', () => {
                const section = document.getElementById('dataExplorerSection');
                const isVisible = section.style.display === 'block';
                section.style.display = isVisible ? 'none' : 'block';
                exploreBtn.textContent = isVisible ? 'Explore Data' : 'Hide Data Explorer';
            });
        }
        renderExplorer();
    } else {
        renderExplorer();
    }
}

function refreshExplorerCounts() {
    const data = explorerState.data;
    const view = document.getElementById('explorerView').value;
    const countSpan = document.getElementById('explorerCount');
    let total = 0, shown = 0;

    const collections = {
        patients: data.samplePatients || [],
        conditions: data.sampleConditions || [],
        observations: data.sampleObservations || [],
        medications: data.sampleMedications || [],
        encounters: data.sampleEncounters || [],
        procedures: data.sampleProcedures || [],
        allergies: data.sampleAllergies || []
    };
    total = collections[view]?.length || 0;

    const term = document.getElementById('explorerSearch').value.toLowerCase().trim();
    if (term) {
        shown = (collections[view] || []).filter(item =>
            Object.values(item).some(v =>
                v !== null && v !== undefined && String(v).toLowerCase().includes(term)
            )
        ).length;
    } else {
        shown = total;
    }

    countSpan.textContent = total === shown
        ? `${shown} item${shown !== 1 ? 's' : ''} shown`
        : `${shown} of ${total} items shown`;
}

function renderExplorer() {
    if (!explorerState.data) return;
    const data = explorerState.data;
    const view = document.getElementById('explorerView').value;
    const contentDiv = document.getElementById('explorerContent');
    const searchTerm = document.getElementById('explorerSearch').value.toLowerCase().trim();
    let html = '';

    refreshExplorerCounts();

    switch (view) {
        case 'patients':
            html = renderPatients(data, searchTerm);
            break;
        case 'conditions':
            html = renderConditions(data, searchTerm);
            break;
        case 'observations':
            html = renderObservations(data, searchTerm);
            break;
        case 'medications':
            html = renderMedications(data, searchTerm);
            break;
        case 'encounters':
            html = window.renderEncounters ? renderEncounters(data, searchTerm) : '';
            break;
        case 'procedures':
            html = window.renderProcedures ? renderProcedures(data, searchTerm) : '';
            break;
        case 'allergies':
            html = window.renderAllergies ? renderAllergies(data, searchTerm) : '';
            break;
        case 'timeline':
            html = window.renderTimeline ? renderTimeline(data, searchTerm) : '';
            break;
    }

    contentDiv.innerHTML = html;
}

function renderPatients(data, term) {
    const patients = (data.samplePatients || []).filter(p =>
        Object.values(p).some(v => String(v).toLowerCase().includes(term))
    );
    if (patients.length === 0) return '<p class="info" style="padding:10px;">No patients available.</p>';
    let html = '<table><thead><tr><th>Patient</th><th>Gender</th><th>Birth Date</th></tr></thead><tbody>';
    patients.forEach(p => {
        html += `<tr data-patient="${escapeHtml(p.id)}">
            <td>${escapeHtml(p.name)}</td>
            <td>${escapeHtml(p.gender || 'Unknown')}</td>
            <td>${escapeHtml(p.birthDate || 'Unknown')}</td>
        </tr>`;
    });
    html += '</tbody></table>';
    return html;
}

function renderConditions(data, term) {
    const conditions = (data.sampleConditions || []).filter(c =>
        Object.values(c).some(v => String(v).toLowerCase().includes(term))
    );
    if (conditions.length === 0) return '<p class="info" style="padding:10px;">No conditions available.</p>';
    let html = '<table><thead><tr><th>Code</th><th>Code System</th><th>Description</th><th>Patient ID</th></tr></thead><tbody>';
    conditions.forEach(c => {
        html += `<tr><td><code>${escapeHtml(c.code)}</code></td>
            <td>${escapeHtml(c.codeSystem)}</td>
            <td>${escapeHtml(c.display)}</td>
            <td>${escapeHtml(c.patientId)}</td></tr>`;
    });
    html += '</tbody></table>';
    return html;
}

function renderObservations(data, term) {
    const obs = (data.sampleObservations || []).filter(o =>
        Object.values(o).some(v => String(v).toLowerCase().includes(term))
    );
    if (obs.length === 0) return '<p class="info" style="padding:10px;">No observations available.</p>';
    let html = '<table><thead><tr><th>Code</th><th>Code System</th><th>Description</th><th>Value</th><th>Unit</th><th>Patient ID</th><th>Effective Date</th></tr></thead><tbody>';
    obs.forEach(o => {
        html += `<tr><td><code>${escapeHtml(o.code)}</code></td>
            <td>${escapeHtml(o.codeSystem)}</td>
            <td>${escapeHtml(o.display)}</td>
            <td>${o.value !== null && o.value !== undefined ? escapeHtml(o.value) : 'N/A'}</td>
            <td>${escapeHtml(o.unit || 'N/A')}</td>
            <td>${escapeHtml(o.patientId)}</td>
            <td>${escapeHtml(o.effectiveDate || 'N/A')}</td></tr>`;
    });
    html += '</tbody></table>';
    return html;
}

function renderMedications(data, term) {
    const meds = (data.sampleMedications || []).filter(m =>
        Object.values(m).some(v => String(v).toLowerCase().includes(term))
    );
    if (meds.length === 0) return '<p class="info" style="padding:10px;">No medications available.</p>';
    let html = '<table><thead><tr><th>Code</th><th>Code System</th><th>Description</th><th>Patient ID</th><th>Prescribed Date</th></tr></thead><tbody>';
    meds.forEach(m => {
        html += `<tr><td><code>${escapeHtml(m.code)}</code></td>
            <td>${escapeHtml(m.codeSystem)}</td>
            <td>${escapeHtml(m.display)}</td>
            <td>${escapeHtml(m.patientId)}</td>
            <td>${escapeHtml(m.prescribedDate || 'N/A')}</td></tr>`;
    });
    html += '</tbody></table>';
    return html;
}
