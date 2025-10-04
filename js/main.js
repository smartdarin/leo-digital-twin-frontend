// Main Application Controller
class LEODigitalTwin {
    constructor() {
        this.apiBaseUrl = 'https://leo-digital-twin-backend.onrender.com/api';
        this.currentMode = 'wildfire';
        this.refreshInterval = 15000; // 15 seconds
        this.map = null;
        this.markers = [];
        this.spreadLayers = [];
        this.init();
    }
    
async init() {
  try {
    const resetOn = localStorage.getItem('leo:resetOnLoad') === '1';

    if (typeof window.initializeMap === 'function') {
      this.map = window.initializeMap();
    } else {
      console.warn('initializeMap is not available');
    }

    // Bind once
    this.setupEventListeners();

    // Skip initial fetches in reset mode
    if (!resetOn) {
      await this.refreshData();
      await this.updateSatelliteStatus();
      await this.updateBusinessMetrics();
    }

    this.startPeriodicUpdates();
    console.log('LEO Digital Twin initialized successfully');
  } catch (error) {
    console.error('Failed to initialize application:', error);
  }
}

    
    setupEventListeners() {
        // Mode switching buttons
        document.querySelectorAll('.mode-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                const mode = btn.dataset.mode;
                this.switchMode(mode);
            });
        });
        
        // Refresh button
        document.getElementById('refresh-data')?.addEventListener('click', () => {
            this.refreshData();
        });
        
        // Toggle predictions button
        document.getElementById('toggle-predictions')?.addEventListener('click', () => {
            this.togglePredictions();
        });
        
        const toggleBtn = document.getElementById('toggle-spread');
if (toggleBtn) {
  toggleBtn.addEventListener('click', () => {
    if (!this.map) return;
    const anyVisible = Array.isArray(this.spreadLayers) &&
                       this.spreadLayers.some(l => this.map.hasLayer(l));
    if (anyVisible) {
      this.spreadLayers.forEach(l => this.map.removeLayer(l));
    } else {
      const [lat, lon] = this.getCurrentCoords();
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        this.loadSpreadForecast(lat, lon);
      }
    }
  });
}


        // Map click events
        if (this.map) {
            this.map.on('click', (e) => {
                this.handleMapClick(e.latlng);
            });
        }
    }
    
    
    setFactorLabelsForMode(mode) {
  const l1 = document.querySelector('.factor:nth-child(1) .factor-label');
  const l2 = document.querySelector('.factor:nth-child(2) .factor-label');
  const l3 = document.querySelector('.factor:nth-child(3) .factor-label');
  if (!l1 || !l2 || !l3) return;

  if (mode === 'wildfire') {
    l1.textContent = 'Temperature';
    l2.textContent = 'Humidity';
    l3.textContent = 'Wind Speed';
  } else if (mode === 'flood') {
    l1.textContent = 'Precipitation';
    l2.textContent = 'Soil Moisture';
    l3.textContent = 'River Level';
  } else if (mode === 'crops') {
    l1.textContent = 'Yield Prediction';
    l2.textContent = 'Growth Stage';
    l3.textContent = 'Irrigation Needed';
  }
}

setFactorUnitsForMode(mode) {
  // Optional: update small unit badges/spans if present
  // Assumes each factor row has a .factor-unit span at the right side
  const u1 = document.querySelector('.factor:nth-child(1) .factor-unit');
  const u2 = document.querySelector('.factor:nth-child(2) .factor-unit');
  const u3 = document.querySelector('.factor:nth-child(3) .factor-unit');
  if (!u1 || !u2 || !u3) return;

  if (mode === 'wildfire') {
    u1.textContent = '°C';
    u2.textContent = '%';
    u3.textContent = 'km/h';
  } else if (mode === 'flood') {
    u1.textContent = 'mm';
    u2.textContent = '%';
    u3.textContent = 'm';
  } else if (mode === 'crops') {
    u1.textContent = '%';
    u2.textContent = '';   // plain text stage
    u3.textContent = '';   // Yes/No
  }
 
  } // end setupEventListeners
  

async switchMode(mode) {
  this.currentMode = mode;

  document.querySelectorAll('.mode-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelector(`[data-mode="${mode}"]`).classList.add('active');

  const titles = {
    wildfire: 'Wildfire Risk Analysis',
    flood: 'Flood Monitoring',
    crops: 'Crop Health Assessment'
  };
  document.getElementById('panel-title').textContent = titles[mode];

  // Ensure labels/units match the mode immediately
  this.setFactorLabelsForMode(mode);
  this.setFactorUnitsForMode(mode);

  this.clearMapMarkers();
  await this.refreshData();
}

    async refreshData() {
        try {
            document.getElementById('refresh-data').innerHTML = '<div class="loading"></div>';
            
            switch (this.currentMode) {
                case 'wildfire':
                    await this.loadWildfireData();
                    break;
                case 'flood':
                    await this.loadFloodData();
                    break;
                case 'crops':
                    await this.loadCropData();
                    break;
            }
            
            this.updateLastUpdateTime();
            document.getElementById('refresh-data').innerHTML = '<i class="fas fa-sync-alt"></i> Refresh Data';
            
        } catch (error) {
            console.error('Failed to refresh data:', error);
            document.getElementById('refresh-data').innerHTML = '<i class="fas fa-sync-alt"></i> Refresh Data';
        }
    }
    
    getCurrentCoords() {
  const latEl = document.getElementById('lat');
  const lonEl = document.getElementById('lon');
  let lat = Number(latEl?.value);
  let lon = Number(lonEl?.value);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    const sLat = Number(localStorage.getItem('leo_lat'));
    const sLon = Number(localStorage.getItem('leo_lon'));
    if (Number.isFinite(sLat) && Number.isFinite(sLon)) { lat = sLat; lon = sLon; }
  }
  return [lat, lon];
}


   async loadWildfireData() {
  const [lat, lon] = this.getCurrentCoords();
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

  // Optional: small neighborhood grid for nearby markers
  const ring = [
    { lat, lon, name: 'Selected' },
    { lat: lat + 0.5, lon, name: 'N' },
    { lat: lat - 0.5, lon, name: 'S' },
    { lat, lon: lon + 0.5, name: 'E' },
    { lat, lon: lon - 0.5, name: 'W' }
  ];

  this.clearMapMarkers?.();

  for (const loc of ring) {
    try {
      const r = await fetch(`${this.apiBaseUrl}/wildfire-risk?lat=${loc.lat}&lon=${loc.lon}`);
      const j = await r.json();
      if (j.status === 'success') this.addWildfireMarker(loc, j.data);
    } catch (e) { console.error('Wildfire fetch failed', e); }
  }

  await this.updateWildfirePanel({ lat, lon });
}

async updateWildfirePanel(location) {
  try {
    // Ensure correct labels/units in case of fast mode flips or late responses
    this.setFactorLabelsForMode('wildfire');
    this.setFactorUnitsForMode('wildfire');

    const r = await fetch(`${this.apiBaseUrl}/wildfire-risk?lat=${location.lat}&lon=${location.lon}`);
    const j = await r.json();
    if (j.status !== 'success') return;
    const d = j.data;

    const riskLevel = document.getElementById('risk-level');
    const riskScore = document.getElementById('risk-score');

    riskLevel.textContent = (d.risk_level || 'low').toUpperCase();
    riskLevel.className = `risk-level ${d.risk_level || 'low'}`;
    riskScore.textContent = Math.round((d.risk_score || 0) * 100).toString();

    try {
  await Promise.all([
    this.loadSpreadForecast(location.lat, location.lon),
    this.loadTriage(location.lat, location.lon),
    this.loadTasking(location.lat, location.lon)
  ]);
} catch (e2) {
  console.warn('Secondary panel fetch failed', e2);
}
// Replace the three factor lines with this block
const f = d.factors || {};
document.getElementById('temperature').textContent = `${f.temperature ?? '--'}`;
document.getElementById('humidity').textContent    = `${f.humidity ?? '--'}`;
document.getElementById('wind-speed').textContent  = `${f.wind_speed ?? '--'}`;

const confEl = document.getElementById('confidence-score');
if (confEl) {
  confEl.textContent = Math.round((d.prediction_confidence || 0) * 100).toString();
  if (Array.isArray(d.confidence_meta)) confEl.title = d.confidence_meta.join(' · ');
}

  } catch (e) { console.error('Failed to update wildfire panel:', e); }
}

    
   async loadFloodData() {
  const [lat, lon] = this.getCurrentCoords();
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

  const ring = [
    { lat, lon, name: 'Selected' },
    { lat: lat + 0.5, lon, name: 'N' },
    { lat: lat - 0.5, lon, name: 'S' },
    { lat, lon: lon + 0.5, name: 'E' },
    { lat, lon: lon - 0.5, name: 'W' }
  ];

  this.clearMapMarkers?.();

  for (const loc of ring) {
    try {
      const r = await fetch(`${this.apiBaseUrl}/flood-risk?lat=${loc.lat}&lon=${loc.lon}`);
      const j = await r.json();
      if (j.status === 'success') this.addFloodMarker(loc, j.data);
    } catch (e) { console.error('Flood fetch failed', e); }
  }

  await this.updateFloodPanel({ lat, lon });
}

async updateFloodPanel(location) {
  try {
    this.setFactorLabelsForMode('flood');
    this.setFactorUnitsForMode('flood');

    const r = await fetch(`${this.apiBaseUrl}/flood-risk?lat=${location.lat}&lon=${location.lon}`);
    const j = await r.json();
    if (j.status !== 'success') return;
    const d = j.data;

    document.getElementById('risk-level').textContent = (d.risk_level || 'low').toUpperCase();
    document.getElementById('risk-level').className = `risk-level ${d.risk_level || 'low'}`;
    document.getElementById('risk-score').textContent =
      Math.round((d.flood_probability || 0) * 100).toString();

    document.getElementById('temperature').textContent = `${d.factors?.precipitation_24h ?? '—'}`;
    const sm = d.factors?.soil_moisture;
    document.getElementById('humidity').textContent = sm == null ? '—' : `${Math.round(Number(sm) * 100)}`;
    document.getElementById('wind-speed').textContent = `${d.factors?.river_level ?? '—'}`;
  } catch (e) { console.error('Failed to update flood panel:', e); }
}


    
    async loadCropData() {
  const [lat, lon] = this.getCurrentCoords();
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

  const ring = [
    { lat, lon, name: 'Selected' },
    { lat: lat + 0.5, lon, name: 'N' },
    { lat: lat - 0.5, lon, name: 'S' },
    { lat, lon: lon + 0.5, name: 'E' },
    { lat, lon: lon - 0.5, name: 'W' }
  ];

  this.clearMapMarkers?.();

  for (const loc of ring) {
    try {
      const r = await fetch(`${this.apiBaseUrl}/crop-health?lat=${loc.lat}&lon=${loc.lon}`);
      const j = await r.json();
      if (j.status === 'success') this.addCropMarker(loc, j.data);
    } catch (e) { console.error('Crop fetch failed', e); }
  }

  await this.updateCropPanel({ lat, lon });
}

async updateCropPanel(location) {
  try {
    this.setFactorLabelsForMode('crops');
    this.setFactorUnitsForMode('crops');

    const r = await fetch(`${this.apiBaseUrl}/crop-health?lat=${location.lat}&lon=${location.lon}`);
    const j = await r.json();
    if (j.status !== 'success') return;
    const d = j.data;

    const status = (d.health_status || 'good').toLowerCase();
    document.getElementById('risk-level').textContent = status.toUpperCase();
    document.getElementById('risk-level').className =
      `risk-level ${status === 'excellent' ? 'low' : status === 'good' ? 'medium' : 'high'}`;
    document.getElementById('risk-score').textContent = (d.ndvi ?? 0).toFixed(2);

    document.getElementById('temperature').textContent = `${d.yield_prediction ?? '—'}`;
    document.getElementById('humidity').textContent = d.growth_stage ?? '—';
    document.getElementById('wind-speed').textContent = (d.irrigation_needed ? 'Yes' : 'No');
  } catch (e) { console.error('Failed to update crop panel:', e); }
}


    
    

     clearMapMarkers() {
  if (!this.map) return;
  this.markers.forEach(m => this.map.removeLayer(m));
  this.markers = [];
}
addWildfireMarker(loc, data) {
  if (!this.map) return;
  const m = L.marker([loc.lat, loc.lon]).addTo(this.map)
    .bindPopup(`<strong>${loc.name||'Location'}</strong><br>Risk: ${data.risk_level.toUpperCase()}`);
  this.markers.push(m);
}
addFloodMarker(loc, data) {
  if (!this.map) return;
  const m = L.marker([loc.lat, loc.lon]).addTo(this.map)
    .bindPopup(`<strong>${loc.name||'Location'}</strong><br>Flood: ${(data.flood_probability*100).toFixed(0)}%`);
  this.markers.push(m);
}
addCropMarker(loc, data) {
  if (!this.map) return;
  const m = L.marker([loc.lat, loc.lon]).addTo(this.map)
    .bindPopup(`<strong>${loc.name||'Location'}</strong><br>NDVI: ${data.ndvi?.toFixed(2)}`);
  this.markers.push(m);
}

    
    async updateSatelliteStatus() {
        try {
            const response = await fetch(`${this.apiBaseUrl}/satellite-status`);
            const data = await response.json();
            
            if (data.status === 'success') {
                document.getElementById('satellite-count').textContent = `${data.operational} Satellites Online`;
                
                // Update indicator color based on constellation health
                const indicator = document.getElementById('satellite-indicator');
                if (data.constellation_health === 'optimal') {
                    indicator.style.color = '#4caf50';
                } else if (data.constellation_health === 'degraded') {
                    indicator.style.color = '#ff9800';
                } else {
                    indicator.style.color = '#f44336';
                }
            }
        } catch (error) {
            console.error('Failed to update satellite status:', error);
        }
    }
    
    async updateBusinessMetrics() {
        try {
            const response = await fetch(`${this.apiBaseUrl}/cost-savings`);
            const data = await response.json();
            
            if (data.status === 'success') {
                // Format large numbers
                const formatMoney = (amount) => {
                    if (amount >= 1e9) return `$${(amount / 1e9).toFixed(1)}B`;
                    if (amount >= 1e6) return `$${(amount / 1e6).toFixed(1)}M`;
                    return `$${amount.toLocaleString()}`;
                };
                
                document.getElementById('annual-savings').textContent = formatMoney(data.total_annual_savings);
                
                // Simulate other metrics
                document.getElementById('incidents-prevented').textContent = Math.floor(Math.random() * 50 + 200);
                document.getElementById('accuracy-rate').textContent = `${(85 + Math.random() * 10).toFixed(0)}%`;
            }
        } catch (error) {
            console.error('Failed to update business metrics:', error);
        }
    }
    
    updateLastUpdateTime() {
        const now = new Date();
        document.getElementById('last-update-time').textContent = now.toLocaleTimeString();
    }
    
    startPeriodicUpdates() {
        setInterval(() => {
            this.updateSatelliteStatus();
            this.updateBusinessMetrics();
            this.updateLastUpdateTime();
        }, this.refreshInterval);
    }
    
    togglePredictions() {
        // Toggle AI prediction visualization
        console.log('Toggling AI predictions...');
        // Implementation would show/hide prediction overlays
    }
    
    handleMapClick(latlng) {
        console.log('Map clicked at:', latlng);
        // Load data for clicked location
        this.loadLocationData(latlng.lat, latlng.lng);
    }
    
async loadSpreadForecast(lat, lon) {
  if (!this.map) return;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

  // Clear previous
  this.spreadLayers.forEach(l => this.map.removeLayer(l));
  this.spreadLayers = [];

  // Build new spread API url
  const mode = this.currentMode || 'wildfire';
  let url = `${this.apiBaseUrl}/spread/${mode}?lat=${lat}&lon=${lon}`;
  if (mode === 'wildfire') {
    const h = document.getElementById('wf-horizon')?.value || '3h';
    const w = document.getElementById('wf-wind')?.value || 20;
    const m = document.getElementById('wf-moisture')?.value || 'normal';
    url += `&h=${encodeURIComponent(h)}&w=${encodeURIComponent(w)}&m=${encodeURIComponent(m)}`;
  }

  try {
    const fc = await (await fetch(url)).json(); // FeatureCollection with meta
    if (!fc || fc.type !== 'FeatureCollection') return;

    // Simple style by mode/horizon
    const style = (props) => {
      if (mode !== 'wildfire') return { color:'#2b79c2', weight:2, fillOpacity:0.2 };
      const h = (props?.horizon || '3h').replace('h','')*1;
      const col = h<=3 ? '#2ecc71' : (h<=6 ? '#f39c12' : '#e74c3c');
      return { color: col, weight: 2, fillOpacity: 0.15 };
    };

    // Render features
    const layer = L.geoJSON(fc, {
      style: (feat) => style(feat?.properties),
      onEachFeature: (feat, lyr) => {
        const hz = feat?.properties?.horizon || '—';
        lyr.bindPopup(`Spread ~${hz}`);
      }
    }).addTo(this.map);
    this.spreadLayers.push(layer);

    // Update KPI strip if present
    const meta = fc.meta || {};
    document.getElementById('kpi-area') && (document.getElementById('kpi-area').textContent = `${meta.area_km2 ?? '—'} km²`);
    document.getElementById('kpi-pop') && (document.getElementById('kpi-pop').textContent = `${meta.pop_exposed ?? '—'}`);
    document.getElementById('kpi-assets') && (document.getElementById('kpi-assets').textContent = `${meta.assets_exposed ?? '—'}`);
    document.getElementById('kpi-delta') && (document.getElementById('kpi-delta').textContent = `${meta.delta ?? '—'}`);
  } catch (e) {
    console.warn('Spread fetch failed', e);
  }
}

async loadTriage(lat, lon) {
  try {
    const url = `${this.apiBaseUrl}/triage?lat=${lat}&lon=${lon}`;
    const r = await fetch(url);
    if (!r.ok) return; // avoid parsing HTML 404
    const j = await r.json();
    if (j.status !== 'success') return;
    const list = document.getElementById('triage-list');
    if (!list) return;
    list.innerHTML = '';
    for (const it of (j.items || [])) {
      const row = document.createElement('div');
      row.className = 'triage-item';
      row.innerHTML = `<div class="t-head"><span class="t-name">${it.name||'Loc'}</span><span class="t-score">${Math.round((it.priority||0)*100)}%</span></div><div class="t-tags">${(it.tags||[]).join(' · ')}</div>`;
      row.onclick = () => { this.map && this.map.setView([it.lat, it.lon], 9); };
      list.appendChild(row);
    }
  } catch (e) { console.warn('Triage fetch failed', e); }
}


async loadTasking(lat, lon) {
  try {
    const r = await fetch(`${this.apiBaseUrl}/tasking?lat=${lat}&lon=${lon}`);
    const j = await r.json();
    if (j.status !== 'success') return;
    const card = document.getElementById('tasking-card');
    if (!card) return;
    card.innerHTML = `
      <div class="tasking-line"><span>Platform:</span> ${j.platform}</div>
      <div class="tasking-line"><span>ETA:</span> ${j.eta}</div>
      <div class="tasking-line"><span>Cloud risk:</span> ${Math.round(j.cloud_risk*100)}%</div>
      <div class="tasking-note">${j.note||''}</div>
    `;
  } catch (e) { console.warn('Tasking fetch failed', e); }
}

    async loadLocationData(lat, lon) {
        // Load data for specific coordinates based on current mode
        const location = { lat, lon, name: 'Selected Location' };
        
        switch (this.currentMode) {
            case 'wildfire':
                await this.updateWildfirePanel(location);
                break;
            case 'flood':
                await this.updateFloodPanel(location);
                break;
            case 'crops':
                await this.updateCropPanel(location);
                break;
        }
    }
}

// Optional helper: keep this function if needed by other scripts
function applyResetIfEnabled() {
  const on = localStorage.getItem('leo:resetOnLoad') === '1';
  const box = document.getElementById('resetOnLoad');
  if (box) box.checked = on;

  if (on) {
    localStorage.removeItem('leo:lastCoords');
    localStorage.removeItem('leo:lastMode');
    localStorage.removeItem('leo:lastSpread');
    localStorage.removeItem('leo_lat');
    localStorage.removeItem('leo_lon');
    sessionStorage.clear?.();

    window.__mapController?.clearMarkers?.();
    window.__mapController?.removeSpreadCones?.();
    window.spreadLayerGroup?.clearLayers?.();

    if (document.getElementById('lat')) document.getElementById('lat').value = '';
    if (document.getElementById('lon')) document.getElementById('lon').value = '';
  }
}

// Bind only the checkbox persistence (no map init here)
document.addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('resetOnLoad');
  if (box) {
    box.addEventListener('change', (e) => {
      localStorage.setItem('leo:resetOnLoad', e.target.checked ? '1' : '0');
    });
  }
});

document.addEventListener('DOMContentLoaded', () => {
  const resetBtn = document.getElementById('resetBtn');
  resetBtn?.addEventListener('click', () => {
    const latEl = document.getElementById('lat');
    const lonEl = document.getElementById('lon');

    if (latEl) latEl.value = '0';
    if (lonEl) lonEl.value = '0';

    localStorage.setItem('leo_lat', '0');
    localStorage.setItem('leo_lon', '0');
    localStorage.removeItem('leo:lastCoords');
    localStorage.removeItem('leo:lastSpread');
    sessionStorage.clear?.();

    const app = window.leoApp;
    app?.clearMapMarkers?.();
    if (app?.map && Array.isArray(app.spreadLayers)) {
      app.spreadLayers.forEach(l => app.map.removeLayer(l));
      app.spreadLayers = [];
    }
    app?.map?.setView?.([0, 0], 2);
  });
});


// Optional “Run” enhancements guarded by reset
(function(){
  const runBtn = document.getElementById('runBtn');
  runBtn?.addEventListener('click', async ()=>{
    try{
      // existing run logic...
    } finally {
      if (localStorage.getItem('leo:resetOnLoad') !== '1') {
        window.updateSpreadFromLive?.();
      }
    }
  });

  window.addEventListener('load', ()=>{
    if (localStorage.getItem('leo:resetOnLoad') !== '1') {
      window.updateSpreadFromLive?.();
    }
  });
})();



// Single app bootstrap (map init happens inside LEODigitalTwin.init)
document.addEventListener('DOMContentLoaded', () => {
  window.leoApp = new LEODigitalTwin();
  applyResetIfEnabled(); // optional: run once after class constructs/initializes map
});
