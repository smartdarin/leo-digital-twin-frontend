// frontend/js/ai.js
(function () {
  // Modal elements
  const modal = document.getElementById('aiModal');
  const ui = {
    mode: document.getElementById('aiMode'),
    score: document.getElementById('aiScore'),
    label: document.getElementById('aiLabel'),
    conf: document.getElementById('aiConf'),
    bar: document.getElementById('aiBar'),
    reason: document.getElementById('aiReason'),
    factors: document.getElementById('aiFactors'),
    addMarker: document.getElementById('aiAddMarker'),
    copy: document.getElementById('aiCopy'),
    close: document.getElementById('aiClose')
  };

  let lastPayload = null;

  // If UI is on 8080, direct API to 5000; otherwise use same-origin
    const API = window.API_BASE;

  function labelColor(label) {
    if (!label) return { bg:'#2a3444', fg:'#cfe3ff' };
    const L = String(label).toLowerCase();
    if (L === 'high') return { bg:'#44222a', fg:'#ff9bb0' };
    if (L === 'medium') return { bg:'#3a321f', fg:'#ffd27a' };
    return { bg:'#1f2e1f', fg:'#9be27d' }; // low
  }

  function showModal(payload) {
    lastPayload = payload || {};
    const { mode, score, label, confidence, factors, rationale } = lastPayload;

    if (!modal || !ui.mode || !ui.score || !ui.label || !ui.conf || !ui.bar || !ui.reason || !ui.factors) {
      console.warn("AI modal elements missing in index.html");
      return;
    }

    ui.mode.textContent = mode || '—';
    ui.score.textContent = Number(score ?? 0).toFixed(2);

    const colors = labelColor(label);
    ui.label.textContent = String(label || '—').toUpperCase();
    ui.label.style.background = colors.bg;
    ui.label.style.color = colors.fg;

    ui.conf.textContent = `${Math.round((confidence ?? 0) * 100)}%`;
    ui.bar.style.width = `${Math.round((score ?? 0) * 100)}%`;

    ui.reason.textContent = rationale || 'Prediction based on local environmental factors.';

    ui.factors.innerHTML = '';
    (factors || []).slice(0, 6).forEach(f => {
      const li = document.createElement('li');
      li.style.background = '#16202c';
      li.style.border = '1px solid #223044';
      li.style.borderRadius = '6px';
      li.style.padding = '6px 8px';
      const name = f?.name ?? 'factor';
      const value = f?.value ?? '--';
      const weight = Number(f?.weight ?? 0);
      const sign = weight > 0 ? '+' : '';
      li.textContent = `${name}: ${value} (${sign}${weight.toFixed(2)})`;
      ui.factors.appendChild(li);
    });

    modal.style.display = 'block';
  }

  function hideModal() { if (modal) modal.style.display = 'none'; }

  // Single, consolidated click handler with loading UI
  const btn = document.getElementById('ai-btn');
  if (btn) {
    btn.addEventListener('click', async () => {
      btn.classList.add('loading');
      document.querySelector('.ai-bar')?.classList.add('loading');
      try {
        const center =
          (window.appMap?.getCenter?.() ||
           window.map?.getCenter?.() ||
           { lat: 40.7128, lng: -74.0060 });
        const lat = Number(center.lat);
        const lon = Number(center.lng);
        const mode = String(
          window.currentMode ||
          window.leoApp?.state?.mode ||
          'wildfire'
        ).toLowerCase();

      const res = await fetch(
  `${API}/ai/predict?lat=${lat}&lon=${lon}&mode=${encodeURIComponent(mode)}`,
  { headers: { 'Accept': 'application/json' } }
);

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        showModal(data);
      } catch (e) {
        console.error('AI predict failed', e);
        showModal({
          mode: (window.currentMode || 'wildfire'),
          score: 0.24, label: 'low', confidence: 0.85,
          rationale: 'Fallback demo prediction.',
          factors: [
            { name:'temperature', value:'17.1°C', weight: 0.10 },
            { name:'humidity', value:'60.8%', weight: -0.12 },
            { name:'wind', value:'11 km/h', weight: 0.08 },
          ],
          lat: 40.7128, lon: -74.0060, timestamp: new Date().toISOString()
        });
      } finally {
        btn.classList.remove('loading');
        document.querySelector('.ai-bar')?.classList.remove('loading');
      }
    });
  }

  // Add marker from last prediction
  ui.addMarker?.addEventListener('click', () => {
    if (!lastPayload) return;
    const map = window.appMap || window.map;
    if (!map) return;

    const { lat, lon, label, score } = lastPayload;
    const lvl = String(label || 'low').toLowerCase();
    const color = lvl === 'high' ? '#f44336' : (lvl === 'medium' ? '#ff9800' : '#4caf50');

    const m = L.circleMarker([Number(lat), Number(lon)], {
      radius: 9, color: '#fff', weight: 2, fillColor: color, fillOpacity: 0.85
    }).addTo(map);
    m.bindPopup(`<strong>AI ${lvl.toUpperCase()}</strong><br>Score: ${Number(score ?? 0).toFixed(2)}`);
    hideModal();
  });

  // Copy JSON
  ui.copy?.addEventListener('click', async () => {
    if (!lastPayload) return;
    await navigator.clipboard.writeText(JSON.stringify(lastPayload, null, 2));
    ui.copy.textContent = 'Copied';
    setTimeout(() => ui.copy.textContent = 'Copy JSON', 1200);
  });

  // Close behavior
  ui.close?.addEventListener('click', hideModal);
  modal?.addEventListener('click', (e) => { if (e.target === modal) hideModal(); });
})();
