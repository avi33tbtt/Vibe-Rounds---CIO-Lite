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

// Encounters, procedures, allergies, timeline and patient detail
function renderEncounters(data, term) {
    const enc = (data.sampleEncounters || []).filter(e =>
        Object.values(e).some(v => String(v).toLowerCase().includes(term))
    );
    if (enc.length === 0) return '<p class="info" style="padding:10px;">No encounters available.</p>';
    let html = '<table><thead><tr><th>Type</th><th>Description</th><th>Patient ID</th><th>Start Date</th></tr></thead><tbody>';
    enc.forEach(e => {
        html += `<tr><td>${escapeHtml(e.type || 'N/A')}</td>
            <td>${escapeHtml(e.display || 'No description')}</td>
            <td>${escapeHtml(e.patientId)}</td>
            <td>${escapeHtml(e.startDate || 'N/A')}</td></tr>`;
    });
    html += '</tbody></table>';
    return html;
}

function renderProcedures(data, term) {
    const procs = (data.sampleProcedures || []).filter(p =>
        Object.values(p).some(v => String(v).toLowerCase().includes(term))
    );
    if (procs.length === 0) return '<p class="info" style="padding:10px;">No procedures available.</p>';
    let html = '<table><thead><tr><th>Code</th><th>Code System</th><th>Description</th><th>Patient ID</th><th>Performed Date</th></tr></thead><tbody>';
    procs.forEach(p => {
        html += `<tr><td><code>${escapeHtml(p.code)}</code></td>
            <td>${escapeHtml(p.codeSystem)}</td>
            <td>${escapeHtml(p.display)}</td>
            <td>${escapeHtml(p.patientId)}</td>
            <td>${escapeHtml(p.performedDate || 'N/A')}</td></tr>`;
    });
    html += '</tbody></table>';
    return html;
}

function renderAllergies(data, term) {
    const algs = (data.sampleAllergies || []).filter(a =>
        Object.values(a).some(v => String(v).toLowerCase().includes(term))
    );
    if (algs.length === 0) return '<p class="info" style="padding:10px;">No allergies available.</p>';
    let html = '<table><thead><tr><th>Code</th><th>Code System</th><th>Description</th><th>Reaction</th><th>Patient ID</th></tr></thead><tbody>';
    algs.forEach(a => {
        html += `<tr><td><code>${escapeHtml(a.code)}</code></td>
            <td>${escapeHtml(a.codeSystem)}</td>
            <td>${escapeHtml(a.display)}</td>
            <td>${escapeHtml(a.reaction || 'Not specified')}</td>
            <td>${escapeHtml(a.patientId)}</td></tr>`;
    });
    html += '</tbody></table>';
    return html;
}

function renderTimeline(data, term) {
    let patients = (data.samplePatients || []).filter(p =>
        Object.values(p).some(v => String(v).toLowerCase().includes(term))
    );
    // a search that is exactly one patient's id shows only that patient
    const exact = patients.filter(p => String(p.id).toLowerCase() === term);
    if (exact.length) patients = exact;
    if (patients.length === 0) return '<p class="info" style="padding:10px;">No patients available to view timeline.</p>';
    let html = '';
    patients.forEach(p => {
        const conditions = (data.sampleConditions || []).filter(c => c.patientId === p.id);
        const obs = (data.sampleObservations || []).filter(o => o.patientId === p.id);
        const meds = (data.sampleMedications || []).filter(m => m.patientId === p.id);
        const encs = (data.sampleEncounters || []).filter(e => e.patientId === p.id);
        const procs = (data.sampleProcedures || []).filter(pr => pr.patientId === p.id);
        const algs = (data.sampleAllergies || []).filter(a => a.patientId === p.id);

        const allEvents = [
            ...conditions.map(c => ({ date: c.effectiveDate || 'Unknown', type: 'condition', label: `Condition: ${c.display} (${c.code}/${c.codeSystem})`, detail: c })),
            ...obs.map(o => ({ date: o.effectiveDate || 'Unknown', type: 'observation', label: `Observation: ${o.display} (${o.code}/${o.codeSystem}) = ${o.value} ${o.unit || ''}`, detail: o })),
            ...meds.map(m => ({ date: m.prescribedDate || 'Unknown', type: 'medication', label: `Medication: ${m.display} (${m.code}/${m.codeSystem})`, detail: m })),
            ...encs.map(e => ({ date: e.startDate || 'Unknown', type: 'encounter', label: `Encounter: ${e.display || e.type}`, detail: e })),
            ...procs.map(pr => ({ date: pr.performedDate || 'Unknown', type: 'procedure', label: `Procedure: ${pr.display} (${pr.code}/${pr.codeSystem})`, detail: pr })),
            ...algs.map(a => ({ date: a.onsetDate || 'Unknown', type: 'allergy', label: `Allergy: ${a.display} (${a.code}/${a.codeSystem})`, detail: a }))
        ].sort((a, b) => (a.date > b.date) ? 1 : (a.date < b.date) ? -1 : 0);

        html += `<div style="margin-bottom:20px; border-left:3px solid #2196F3; padding-left:15px;">
            <h4 style="margin:0 0 10px 0; color:#2196F3;">${escapeHtml(p.name)}${p.gender ? ' (' + escapeHtml(p.gender) + ')' : ''}</h4>
            <div style="margin-bottom:8px;"><strong>Patient ID:</strong> ${escapeHtml(p.id)} ${p.birthDate ? ' | <strong>Birth Date:</strong> ' + escapeHtml(p.birthDate) : ''}</div>
            <div style="margin-bottom:8px;"><strong>Conditions:</strong> ${conditions.length}</div>
            <div style="margin-bottom:8px;"><strong>Observations:</strong> ${obs.length}</div>
            <div style="margin-bottom:8px;"><strong>Medications:</strong> ${meds.length}</div>
            <div style="margin-bottom:8px;"><strong>Encounters:</strong> ${encs.length}</div>
            <div style="margin-bottom:8px;"><strong>Procedures:</strong> ${procs.length}</div>
            <div style="margin-bottom:8px;"><strong>Allergies:</strong> ${algs.length}</div>
            <div><strong>Clinical Timeline (${allEvents.length} events)</strong></div>
            <ul style="margin:5px 0; padding-left:20px;">`;
        allEvents.forEach(ev => {
            html += `<li style="margin-bottom:4px;"><span style="color:#666; font-size:12px;">[${escapeHtml(ev.date)}]</span> ${escapeHtml(ev.label)}</li>`;
        });
        html += `</ul></div>`;
    });
    return html;
}

function showPatientDetail(patientId) {
    if (!explorerState.data) return;
    const data = explorerState.data;
    const patients = data.samplePatients || [];
    const patient = patients.find(p => p.id === patientId);
    if (!patient) return;

    const detailSection = document.getElementById('patientDetailSection');
    const detailTitle = document.getElementById('patientDetailTitle');
    const detailContent = document.getElementById('patientDetailContent');

    detailTitle.textContent = `Patient Details: ${patient.name}`;
    detailContent.innerHTML = `
        <div style="display:flex; flex-wrap:wrap; gap:15px; margin-bottom:15px;">
            <div style="flex:1; min-width:180px;"><strong>Patient ID:</strong><br>${escapeHtml(patient.id)}</div>
            <div style="flex:1; min-width:180px;"><strong>Name:</strong><br>${escapeHtml(patient.name)}</div>
            <div style="flex:1; min-width:180px;"><strong>Gender:</strong><br>${escapeHtml(patient.gender || 'Unknown')}</div>
            <div style="flex:1; min-width:180px;"><strong>Birth Date:</strong><br>${escapeHtml(patient.birthDate || 'Unknown')}</div>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:15px; margin-bottom:15px;">
            <div style="flex:1; min-width:180px;"><strong>Conditions:</strong><br>${(data.sampleConditions || []).filter(c => c.patientId === patient.id).length}</div>
            <div style="flex:1; min-width:180px;"><strong>Observations:</strong><br>${(data.sampleObservations || []).filter(o => o.patientId === patient.id).length}</div>
            <div style="flex:1; min-width:180px;"><strong>Medications:</strong><br>${(data.sampleMedications || []).filter(m => m.patientId === patient.id).length}</div>
            <div style="flex:1; min-width:180px;"><strong>Encounters:</strong><br>${(data.sampleEncounters || []).filter(e => e.patientId === patient.id).length}</div>
            <div style="flex:1; min-width:180px;"><strong>Procedures:</strong><br>${(data.sampleProcedures || []).filter(pr => pr.patientId === patient.id).length}</div>
            <div style="flex:1; min-width:180px;"><strong>Allergies:</strong><br>${(data.sampleAllergies || []).filter(a => a.patientId === patient.id).length}</div>
        </div>
        <button type="button" id="viewTimelineBtn" class="btn-primary">View ${escapeHtml(patient.name)} in Timeline</button>
    `;
    document.getElementById('viewTimelineBtn').onclick = () => {
        document.getElementById('explorerView').value = 'timeline';
        document.getElementById('explorerSearch').value = String(patient.id);
        renderExplorer();
        detailSection.style.display = 'none';
    };
    detailSection.style.display = 'block';
    // Scroll into view
    detailSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function closePatientDetail() {
    document.getElementById('patientDetailSection').style.display = 'none';
}
