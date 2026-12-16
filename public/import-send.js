'use strict';
// Sends the processed files to the database in chunks. Taken from VibeRounds-Clinical-Analytics-App (index.html).

function showImportButton() {
    const importBtn = document.getElementById('importToDbBtn');
    importBtn.style.display = 'inline-block';
    importBtn.onclick = () => {
        if (!window.dataAttested()) alert('Please tick the data confirmation at the top of this tab.');
        else if (currentResult) importFhirData(currentResult);
        else alert('No data to import. Please process files first.');
    };
}

    async function importFhirData(result) {
        const importBtn = document.getElementById('importToDbBtn');
        if (!importBtn) return;
        
        // Ask for batch/cohort/population dataset name
        const batchName = prompt('Enter a name for this data batch / cohort / population dataset:', `Import_${new Date().toISOString().slice(0,10)}`);
        if (batchName === null || batchName.trim() === '') {
            alert('Import cancelled: No batch name provided.');
            return;
        }
        
        // Use the same batch ID for all bundles in this import
        const batchId = batchName.trim();
        
        importBtn.disabled = true;
        importBtn.textContent = 'Importing...';
        try {
            // Import all bundles sequentially
            let totalImported = {
                patients: 0,
                conditions: 0,
                observations: 0,
                medications: 0,
                encounters: 0,
                procedures: 0,
                allergies: 0
            };
            let successfulImports = 0;
            
            const CHUNK = 5000; // entries per request keeps each request small and each transaction short
            let skipped = 0, failedChunks = [], organizations = 0;
            const sendEntries = async (entries, label) => {
                for (let off = 0; off < entries.length; off += CHUNK) {
                    const part = { resourceType: 'Bundle', type: 'collection', entry: entries.slice(off, off + CHUNK) };
                    try {
                        const response = await fetch('/api/import-fhir', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ bundle: part, batchId: batchId })
                        });
                        // 403 from app.js: no correct import password. Stop, so it is not asked again for every chunk.
                        if (response.status === 403) { const stop = new Error('Import password not accepted.'); stop.stop = true; throw stop; }
                        let data = null;
                        try { data = await response.json(); } catch (e) {}
                        if (!response.ok || !data || !data.success) {
                            throw new Error((data && (data.details || data.error)) || `HTTP ${response.status}`);
                        }
                        for (const k of Object.keys(totalImported)) totalImported[k] += data.imported[k] || 0;
                        organizations += data.imported.organizations || 0;
                        skipped += data.imported.skipped || 0;
                        successfulImports++;
                    } catch (err) {
                        if (err.stop) throw err;
                        console.error(`Import failed for ${label}, entries ${off}-${off + CHUNK}:`, err);
                        failedChunks.push(`${label} @${off}: ${err.message}`);
                    }
                }
            };
            for (let i = 0; i < result.bundles.length; i++) {
                const raw = result.bundles[i];
                let entries = Array.isArray(raw) ? raw.map(r => (r && r.resource) ? r : { resource: r })
                            : (raw && Array.isArray(raw.entry)) ? raw.entry
                            : (raw && raw.resourceType) ? [{ resource: raw }] : [];
                entries = entries.filter(e => e && e.resource && e.resource.resourceType);
                if (!entries.length) continue;
                importBtn.textContent = `Importing file ${i + 1}/${result.bundles.length}...`;
                await sendEntries(entries, `file ${i + 1}`);
            }
            // Large CSV files: stream from disk again and import batch by batch
            for (const f of (result.streamFiles || [])) {
                await streamCsvBatches(f, async (resources) => {
                    await sendEntries(resources.map(r => ({ resource: r })), f.name);
                }, 5000, (b, t) => { importBtn.textContent = `Importing ${f.name}: ${(b / 1048576).toFixed(0)}/${(t / 1048576).toFixed(0)} MB`; });
            }
            if (failedChunks.length) console.warn('Failed chunks:', failedChunks);
            window.lastImportReport = { skipped, failedChunks, organizations };
            if (successfulImports > 0 && window.checkDatabase) window.checkDatabase();
            
            alert(`Import finished.\n${successfulImports} chunks imported, ${failedChunks.length} failed, ${skipped} resources skipped (invalid data), ${organizations} organizations.\n${failedChunks.slice(0,3).join('\n')}\nTotal: ${totalImported.patients} patients, ${totalImported.conditions} conditions, ${totalImported.observations} observations imported.`);
        } catch (err) {
            console.error('Import error:', err);
            alert(`Import failed: ${err.message}`);
        } finally {
            importBtn.disabled = false;
            importBtn.textContent = 'Import to Database';
        }
    }
