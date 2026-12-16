'use strict';
// Tab switching; the last open tab is remembered
(function () {
  const tabs = [...document.querySelectorAll('.tab')];
  function show(id) {
    if (!tabs.some(t => t.dataset.tab === id)) id = tabs[0].dataset.tab;
    tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === id));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === id));
    try { localStorage.setItem('activeTab', id); } catch (e) {}
  }
  tabs.forEach(t => t.addEventListener('click', () => show(t.dataset.tab)));
  let saved = null;
  try { saved = localStorage.getItem('activeTab'); } catch (e) {}
  show(saved);
})();
