// --- tiny utils ---
function fmt(val, suffix = '') {
  if (val === null || val === undefined || Number.isNaN(val)) return `--${suffix}`;
  return `${val}${suffix}`;
}
function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

// --- API bases ---
const API = window.API_BASE || 'http://localhost:5000/api';
const TASK_API = `${API}/tasking`;


// --- ensure leoApp exists early to avoid undefined errors ---
window.leoApp = window.leoApp || {};
if (!window.leoApp.addSpreadCones) {
  window.leoApp.addSpreadCones = (fc, style = {}) => {
    // Fallback renderer: draw first polygon so cones appear even if helper not implemented
    const ring = fc?.features?.[0]?.geometry?.coordinates?.[0];
    if (ring && window.map) {
      const latlngs = ring.map(([lng, lat]) => [lat, lng]);
      L.polygon(latlngs, Object.assign({ color: '#ff9800', weight: 2, fillOpacity: 0.2 }, style)).addTo(window.map);
    }
  };
}
if (!window.leoApp.hasSpreadCones) window.leoApp.hasSpreadCones = () => false;
if (!window.leoApp.removeSpreadCones) window.leoApp.removeSpreadCones = () => {};

// --- NOAA NWS curve (unchanged logic, stabilized headers) ---
async function fetchNwsCurve(lat, lon) {
  try {
    lat = Number(lat);
    lon = Number(lon);
    const pointsResp = await fetch(`https://api.weather.gov/points/${lat},${lon}`, {
      headers: { 'User-Agent': 'LEO-DTE/1.0 (contact@example.com)' }
    });
    if (!pointsResp.ok) return null;
    const points = await pointsResp.json();
    const grid = points.properties?.forecastGridData;
    if (!grid) return null;

    const gridResp = await fetch(grid, {
      headers: { 'Accept': 'application/geo+json', 'User-Agent': 'LEO-DTE/1.0 (contact@example.com)' }
    });
    if (!gridResp.ok) return null;
    const g = await gridResp.json();

    const p = g.properties || {};
    const rh = (p.relativeHumidity?.values || []).slice(0, 24).map(v => v.value);
    const wind = (p.windSpeed?.values || []).slice(0, 24).map(v => v.value);
    const precip = (p.quantitativePrecipitation?.values || []).slice(0, 24).map(v => v.value || 0);

    const curve = [];
    for (let i = 0; i < 24; i++) {
      const r = rh[i] ?? 50;
      const w = wind[i] ?? 10;
      const pr = precip[i] ?? 0;
      let s = 0;
      if (r < 30) s += 0.4 * (30 - Math.max(r, 10)) / 20;
      if (w > 20) s += 0.4 * Math.min((w - 20) / 30, 1);
      if (pr < 1) s += 0.2 * (1 - Math.max(pr, 0) / 1);
      curve.push(Math.max(0, Math.min(1, s)));
    }
    return curve;
  } catch (e) {
    console.warn('fetchNwsCurve error', e);
    return null;
  }
}

// frontend/js/dashboard.js inside updateSpreadFromLive after fetch
const windBadge = document.getElementById('wind-badge');
if (windBadge) windBadge.textContent = `↗ ${Math.round(data.wind_bearing_deg)}°`;


// --- tasking API helpers (unchanged) ---
async function submitTask(lat, lon, mode, confidence) {
  const r = await fetch(`${TASK_API}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat, lon, mode, confidence })
  });
  return r.json();
}
async function pollTask(id, onUpdate) {
  let tries = 0;
  const maxTries = 40;
  while (tries++ < maxTries) {
    const r = await fetch(`${TASK_API}/status?id=${encodeURIComponent(id)}`);
    const j = await r.json();
    onUpdate?.(j);
    if (j.status === 'done' || j.status === 'error') return j;
    await new Promise(res => setTimeout(res, 3000));
  }
  return { id, status: 'timeout' };
}

// frontend/js/dashboard.js (wire controls and triage update)
(function(){
  const triage = {
    selected: document.querySelector('#triage-list .selected-val') || null,
    N: document.querySelector('#triage-list .north .val'),
    E: document.querySelector('#triage-list .east .val'),
    S: document.querySelector('#triage-list .south .val'),
    W: document.querySelector('#triage-list .west .val'),
  };
  function setBar(dir, pct){
    const el = triage[dir];
    if(!el) return;
    el.textContent = `${pct}%`;
    const bar = el.closest('.bar');
    if(bar) bar.style.setProperty('--pct', pct);
  }
  async function updateSpreadFromLive(){
  try{
    const map = window.appMap || window.map;
    const c = map.getCenter();
    const lat = c.lat, lon = c.lng;

    const horizonSel = document.getElementById('wf-horizon');
    const h = (horizonSel?.value || '3h').replace('h','');

    // Fetch live spread
    const data = await window.fetchSpread(lat, lon, Number(h));

    // Optional demo fallback if live is missing critical fields
    const demo = {
      r_dir_km: { N: 6, E: 8, S: 4, W: 5 },
      w_dir_pct: { N: 20, E: 45, S: 15, W: 20 },
      wind_speed_kmph: 18,
      wind_bearing_deg: 110
    };
    const payload = (data && (data.r_dir_km || data.w_dir_pct)) ? data : demo;

    // Normalize radii payload for drawSpread
    const r = payload?.r_dir_km ?? payload?.radii ?? null;
    const r_dir_km = r ? {
      N: Number(r.N),
      E: Number(r.E),
      S: Number(r.S),
      W: Number(r.W),
    } : null;

    // Draw spread if valid
    if (r_dir_km && ['N','E','S','W'].every(k => Number.isFinite(r_dir_km[k]))) {
      window.drawSpread(map, lat, lon, r_dir_km);
    } else {
      console.warn('Spread radii missing/invalid; skipping draw', payload);
      // Optional: GeoJSON fallback if your API returns cones/footprints
      // if (payload?.geojson || payload?.features) window.addSpreadCones(map, payload.geojson || payload.features);
    }

    // Triage weights (guarded)
    const w = payload?.w_dir_pct;
    if (w && ['N','E','S','W'].every(k => Number.isFinite(Number(w[k])))) {
      setBar('E', Number(w.E));
      setBar('W', Number(w.W));
      setBar('N', Number(w.N));
      setBar('S', Number(w.S));

      const maxDir = Object.entries(w).sort((a,b)=>Number(b[1])-Number(a[1]))[0];
      if (triage?.selected) triage.selected.textContent = `${maxDir[1]}%`;
    } else {
      console.warn('Wind dir pct missing/invalid; skipping triage', payload);
    }

    // KPI wind display (guarded)
    const speed = Number(payload?.wind_speed_kmph);
    const bearing = Number(payload?.wind_bearing_deg);
    const kpi = document.getElementById('kpi-delta');
    if (kpi && Number.isFinite(speed) && Number.isFinite(bearing)) {
      kpi.textContent = `wind ${Math.round(speed)} km/h @ ${Math.round(bearing)}°`;
    }
  } catch(e){
    console.warn('Live spread unavailable; using demo footprint', e);
    // keep previous UI state or show a toast if desired
  }
}


  // Hook buttons and controls
  document.getElementById('toggle-spread')?.addEventListener('click', updateSpreadFromLive);
  document.getElementById('wf-horizon')?.addEventListener('change', updateSpreadFromLive);

  // Expose for Run button to call after predictions
  window.updateSpreadFromLive = updateSpreadFromLive;
})();


function bindTasking() {
  document.getElementById('task-now')?.addEventListener('click', async () => {
    const mode = document.getElementById('toggle-spread')?.dataset?.mode || 'wildfire';
    const lat = Number(document.getElementById('lat')?.value);
    const lon = Number(document.getElementById('lon')?.value);
    const conf = Number(document.getElementById('confidence-score')?.textContent) || 0;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return alert('Enter valid lat/lon first.');

    setText?.('task-status', 'Submitting…');
    try {
      const sub = await submitTask(lat, lon, mode, conf);
      setText?.('task-id', sub.id || '—');
      setText?.('task-status', sub.status || 'queued');
      const done = await pollTask(sub.id, u => {
        setText?.('task-status', `${u.status}${u.progress ? ` (${u.progress}%)` : ''}`);
      });
      setText?.('task-status', done.status);
      if (done.artifact) {
        const el = document.getElementById('task-artifact');
        if (el) {
          el.innerHTML = '';
          const img = new Image();
          img.src = done.artifact;
          img.style.maxWidth = '100%';
          el.appendChild(img);
        }
      }
      prependRecentTask(done);
    } catch (e) {
      console.error(e);
      setText?.('task-status', 'error');
    }
  });
}
function prependRecentTask(t) {
  const list = document.getElementById('recent-tasks');
  if (!list) return;
  const li = document.createElement('li');
  li.textContent = `#${t.id} • ${t.status}`;
  li.style.cursor = 'pointer';
  li.addEventListener('click', () => {
    if (t.center) window.map?.setView?.([t.center.lat, t.center.lon], 10);
  });
  list.prepend(li);
}
window.addEventListener('DOMContentLoaded', bindTasking);

// --- What‑If UI state + bindings ---
const whatIf = {
  wf: { horizon: '3h', wind: 20, moisture: 'normal' },
  fl: { rp: 10, tide: 0.0 }
};
function bindWhatIfControls() {
  document.getElementById('wf-horizon')?.addEventListener('change', e => {
    whatIf.wf.horizon = e.target.value;
    refreshSpreadIfVisible();
  });
  document.getElementById('wf-wind')?.addEventListener('input', e => {
    whatIf.wf.wind = Number(e.target.value);
    setText?.('wf-wind-val', `${whatIf.wf.wind} km/h`);
    refreshSpreadIfVisible();
  });
  document.getElementById('wf-moisture')?.addEventListener('change', e => {
    whatIf.wf.moisture = e.target.value;
    refreshSpreadIfVisible();
  });
  document.getElementById('fl-rp')?.addEventListener('change', e => {
    whatIf.fl.rp = Number(e.target.value);
    refreshSpreadIfVisible();
  });
  document.getElementById('fl-tide')?.addEventListener('input', e => {
    whatIf.fl.tide = Number(e.target.value);
    setText?.('fl-tide-val', `${whatIf.fl.tide.toFixed(2)} m`);
    refreshSpreadIfVisible();
  });
}
window.addEventListener('DOMContentLoaded', bindWhatIfControls);

async function refreshSpreadIfVisible() {
  const toggle = document.getElementById('toggle-spread');
  if (!toggle) return;
  const isOn = window.leoApp?.hasSpreadCones?.();
  if (!isOn) return;
  // Re-toggle to refresh overlay with new params
  toggle.dispatchEvent(new Event('click'));
  setTimeout(() => toggle.dispatchEvent(new Event('click')), 25);
}

// --- overlay style ---
function overlayStyleByMode(mode) {
  if (mode === 'flood') return { color: '#2b79c2', fillColor: '#2b79c2', fillOpacity: 0.25, weight: 1.5 };
  if (mode === 'crops') return { color: '#b58a00', fillColor: '#b58a00', fillOpacity: 0.2, weight: 1.5 };
  return { color: '#ff9800', fillColor: '#ff9800', fillOpacity: 0.18, weight: 2 };
}

// --- fetch wrapper ---
async function jget(u) {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${u} ${r.status}`);
  return r.json(); // returns parsed JSON directly
}

// --- coords persistence ---
function saveCoords(lat, lon) {
  localStorage.setItem('leo_lat', String(lat));
  localStorage.setItem('leo_lon', String(lon));
}
function restoreCoords() {
  const lat = Number(localStorage.getItem('leo_lat'));
  const lon = Number(localStorage.getItem('leo_lon'));
  return [Number.isFinite(lat) ? lat : null, Number.isFinite(lon) ? lon : null];
}

// --- predictions flow (unchanged core; validates coords) ---
async function runPredictions() {
  const latEl = document.getElementById('lat') || document.querySelector('input[name="lat"]');
  const lonEl = document.getElementById('lon') || document.querySelector('input[name="lon"]');
  let lat = Number(latEl?.value);
  let lon = Number(lonEl?.value);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    alert('Enter valid latitude and longitude, then press Run.');
    return;
  }

  saveCoords(lat, lon);
  setText?.('lat-display', lat.toFixed(4));
  setText?.('lon-display', lon.toFixed(4));

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    const latText = document.querySelector('#lat-display, .lat-display')?.textContent?.trim();
    const lonText = document.querySelector('#lon-display, .lon-display')?.textContent?.trim();
    const tLat = Number(latText);
    const tLon = Number(lonText);
    if (Number.isFinite(tLat) && Number.isFinite(tLon)) {
      lat = tLat; lon = tLon;
    }
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    alert('Please enter valid latitude and longitude.');
    return;
  }

  saveCoords(lat, lon);
  if (latEl) latEl.value = lat.toFixed(6);
  if (lonEl) lonEl.value = lon.toFixed(6);
  setText?.('lat-display', lat.toFixed(4));
  setText?.('lon-display', lon.toFixed(4));
  window.map?.setView?.([lat, lon], 8);
  if (window.updateMarker) window.updateMarker(lat, lon);

  try {
    const [wf, fl, ch] = await Promise.all([
      jget(`${API}/wildfire-risk?lat=${lat}&lon=${lon}`),
      jget(`${API}/flood-risk?lat=${lat}&lon=${lon}`),
      jget(`${API}/crop-health?lat=${lat}&lon=${lon}`)
    ]);

    const w = wf.data || {};
    setText('panel-title', 'Wildfire Risk Analysis');
    setText('risk-level', String(w.risk_level || 'LOW').toUpperCase());
    setText('risk-score', (Math.round(((w.risk_score || 0)) * 100) / 100).toString());
    setText('confidence-score', Math.round(((w.prediction_confidence || 0)) * 100).toString());
    setText('temperature', fmt(w.factors?.temperature, '°C'));
    setText('humidity', fmt(w.factors?.humidity, '%'));
    setText('wind-speed', fmt(w.factors?.wind_speed, ' km/h'));

    renderAlerts(w, fl.data, ch.data);
    setText('last-update-time', new Date().toLocaleTimeString());

    const curve = await fetchNwsCurve(lat, lon);
    if (Array.isArray(curve) && curve.length) window.renderTimeline?.(curve);
    else window.renderTimeline?.([]);
  } catch (e) {
    console.error('Prediction error', e);
  }
}

// --- alerts (unchanged) ---
function renderAlerts(w, f, c) {
  const box = document.getElementById('alerts-container');
  if (!box) return;
  box.innerHTML = '';
  if (w?.risk_level && w.risk_level !== 'low') {
    const el = document.createElement('div');
    el.className = w.risk_level === 'high' ? 'alert high-risk' : 'alert med-risk';
    el.innerHTML = `<i class="fas fa-fire"></i>
      <div><strong>Wildfire Risk: ${w.risk_level.toUpperCase()}</strong>
      <p>Confidence ${Math.round((w.prediction_confidence||0)*100)}% — Detections ${w.factors?.detections_24h ?? '—'}</p>
      <small>${new Date().toLocaleTimeString()}</small></div>`;
    box.appendChild(el);
  }
}

// --- buttons wiring ---
function wireButtons() {
  document.getElementById('runBtn')?.addEventListener('click', runPredictions);
  document.getElementById('toggle-predictions')?.addEventListener('click', runPredictions);
  document.getElementById('refresh-data')?.addEventListener('click', runPredictions);
  document.getElementById('locBtn')?.addEventListener('click', () => {
    if (!navigator.geolocation) return alert('Geolocation not supported.');
    navigator.geolocation.getCurrentPosition(pos => {
      const { latitude, longitude } = pos.coords;
      const latEl = document.getElementById('lat');
      const lonEl = document.getElementById('lon');
      if (latEl) latEl.value = latitude.toFixed(6);
      if (lonEl) lonEl.value = longitude.toFixed(6);
      runPredictions();
    }, err => console.warn('Geolocation failed', err));
  });
}

// --- KPI updater ---
function applyKpis(meta){
  if (!meta) return;
  setText('kpi-area', `${meta.area_km2} km²`);
  setText('kpi-pop', String(meta.pop_exposed));
  setText('kpi-assets', String(meta.assets_exposed));
  setText('kpi-delta', meta.delta);
}

// --- Toggle Spread handler (fixed URLs + safe coords + KPI) ---
document.getElementById('toggle-spread')?.addEventListener('click', async () => {
  if (!window.leoApp) return;

  // If layer exists, remove
  if (window.leoApp.hasSpreadCones()) {
    window.leoApp.removeSpreadCones();
    return;
  }

  // Coordinates from inputs or map center; never allow empty strings
  const latIn = Number(document.getElementById('lat')?.value);
  const lonIn = Number(document.getElementById('lon')?.value);
  const center = Number.isFinite(latIn) && Number.isFinite(lonIn)
    ? [latIn, lonIn]
    : [window.map?.getCenter()?.lat ?? 40.7128, window.map?.getCenter()?.lng ?? -74.0060];

  const mode = (document.getElementById('toggle-spread')?.dataset?.mode) || 'wildfire';
  const base = `${API}/spread/${mode}?lat=${center[0]}&lon=${center[1]}`;
  let url = base;

  if (mode === 'wildfire') {
    const { horizon, wind, moisture } = whatIf.wf;
    url = `${base}&h=${encodeURIComponent(horizon)}&w=${encodeURIComponent(wind)}&m=${encodeURIComponent(moisture)}`;
  } else if (mode === 'flood') {
    const { rp, tide } = whatIf.fl;
    url = `${base}&rp=${encodeURIComponent(rp)}&tide=${encodeURIComponent(tide)}`;
  }

  try {
    const fc = await jget(url);       // parsed JSON FeatureCollection
    if (!fc || !fc.type) {
      console.warn('Spread API returned invalid GeoJSON', fc);
      return;
    }
    applyKpis(fc.meta);               // update KPI strip from meta
    const style = overlayStyleByMode(mode);
    window.leoApp.addSpreadCones(fc, style);
  } catch (e) {
    console.error('Spread overlay fetch failed', e);
  }
});

// --- mode UI ---
function showControlsFor(mode){
  const wf = document.getElementById('wf-controls');
  const fl = document.getElementById('fl-controls');
  if (wf) wf.style.display = mode === 'wildfire' ? 'block' : 'none';
  if (fl) fl.style.display = mode === 'flood' ? 'block' : 'none';
}
document.querySelectorAll('.mode-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    const mode = btn.dataset.mode;
    document.getElementById('toggle-spread').dataset.mode = mode;
    showControlsFor(mode);
  });
});

// --- initial load ---
window.addEventListener('DOMContentLoaded', () => {
  const [sLat, sLon] = restoreCoords?.() ?? [null, null];
  if (Number.isFinite(sLat) && Number.isFinite(sLon)) {
    const latEl = document.getElementById('lat');
    const lonEl = document.getElementById('lon');
    if (latEl) latEl.value = sLat.toFixed(6);
    if (lonEl) lonEl.value = sLon.toFixed(6);
    setText?.('lat-display', sLat.toFixed(4));
    setText?.('lon-display', sLon.toFixed(4));
  }
  wireButtons();
  // Do not auto-run if inputs empty; runPredictions validates and prompts.
  const latOk = Number.isFinite(Number(document.getElementById('lat')?.value));
  const lonOk = Number.isFinite(Number(document.getElementById('lon')?.value));
  if (latOk && lonOk) runPredictions();
});
