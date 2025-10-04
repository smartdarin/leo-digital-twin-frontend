// js/map.js — unified Leaflet map + leoApp integration

// Spread layer group must exist before any function uses it
const spreadLayerGroup = L.layerGroup();
function ensureSpreadLayer(map){
  if (!map.hasLayer(spreadLayerGroup)) spreadLayerGroup.addTo(map);
  return spreadLayerGroup;
}

class MapController {
  constructor(containerId) {
    this.containerId = containerId;
    this.map = null;
    this.markers = [];
    this.spreadLayer = null;
    this.spreadPrevView = null;
    this.defaultIcon = null;
    this.initializeMap();
  }

  initializeMap() {
    // Create Leaflet map once
    this.map = L.map(this.containerId, {
      center: [39.8283, -98.5795], // CONUS center
      zoom: 4,
      zoomControl: true,
      attributionControl: false
    });

    // Dark basemap
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '©OpenStreetMap, ©CartoDB',
      subdomains: 'abcd',
      maxZoom: 19
    }).addTo(this.map);

    // Reliable CDN marker assets
    this.defaultIcon = L.icon({
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
      iconSize: [25, 41],
      iconAnchor: [12, 41],
      popupAnchor: [1, -34],
      shadowSize: [41, 41]
    });

    // Simple click marker using defaultIcon
    this.addSimpleMarker = (lat, lon, label = 'Selected') => {
      const m = L.marker([lat, lon], { icon: this.defaultIcon }).addTo(this.map)
        .bindPopup(`<div>${label}</div>`);
      this.markers.push(m);
      return m;
    };

    // Expose for other modules
    window.map = this.map;

    // UI
    this.addLegend();

    // Click-to-drop marker + trigger data load (safe even if leoApp absent)
    this.map.on('click', async (e) => {
      const { lat, lng } = e.latlng;
      try {
        await window.leoApp?.loadLocationData?.(lat, lng);
      } finally {
        this.addSimpleMarker(lat, lng, 'Selected');
      }
    });

    return this.map;
  }

  addLegend() {
    const legend = L.control({ position: 'bottomleft' });
    legend.onAdd = function () {
      const div = L.DomUtil.create('div', 'legend');
      div.innerHTML = `
        <div class="legend-content">
          <h4>Risk Levels</h4>
          <div class="legend-item"><span class="legend-color high-risk"></span>High Risk</div>
          <div class="legend-item"><span class="legend-color medium-risk"></span>Medium Risk</div>
          <div class="legend-item"><span class="legend-color low-risk"></span>Low Risk</div>
        </div>`;
      return div;
    };
    legend.addTo(this.map);

    const style = document.createElement('style');
    style.textContent = `
      .legend { background: rgba(26,35,50,.9); border:1px solid #2a3441; border-radius:8px; padding:1rem; color:#fff; font-size:.9rem; }
      .legend-content h4 { margin:0 0 .5rem 0; color:#4fc3f7; }
      .legend-item { display:flex; align-items:center; gap:.5rem; margin-bottom:.25rem; }
      .legend-color { width:12px; height:12px; border-radius:50%; }
      .legend-color.high-risk { background:#f44336; }
      .legend-color.medium-risk { background:#ff9800; }
      .legend-color.low-risk { background:#4caf50; }
      .satellite-icon { background:none!important; border:none!important; text-align:center; font-size:16px; }
    `;
    document.head.appendChild(style);
  }

  // Spread overlay controls
  addSpreadCones(geojson, styleOverride = null) {
    this.removeSpreadCones();

    const c = this.map.getCenter();
    this.spreadPrevView = { center: [c.lat, c.lng], zoom: this.map.getZoom() };

    const styleFn = () => Object.assign({
      color: '#ff9800',
      weight: 2,
      fillColor: '#ff9800',
      fillOpacity: 0.18
    }, styleOverride || {});

    this.spreadLayer = L.geoJSON(geojson, { style: styleFn }).addTo(this.map);
    const b = this.spreadLayer.getBounds();
    if (b.isValid()) this.map.fitBounds(b.pad(0.2));
  }

  removeSpreadCones() {
    if (this.spreadLayer) {
      this.map.removeLayer(this.spreadLayer);
      this.spreadLayer = null;
    }
    if (this.spreadPrevView) {
      const { center, zoom } = this.spreadPrevView;
      this.map.setView(center, zoom, { animate: true });
      this.spreadPrevView = null;
    }
  }

  hasSpreadCones() {
    return !!this.spreadLayer;
  }

  // Marker helpers
  clearMarkers() {
    this.markers.forEach(m => this.map.removeLayer(m));
    this.markers = [];
  }

  addWildfireMarker(loc, data) {
    const m = L.marker([loc.lat, loc.lon], { icon: this.defaultIcon }).addTo(this.map)
      .bindPopup(`<strong>${loc.name||'Location'}</strong><br>Risk: ${data.risk_level.toUpperCase()}`);
    this.markers.push(m); return m;
  }

  addFloodMarker(loc, data) {
    const m = L.marker([loc.lat, loc.lon], { icon: this.defaultIcon }).addTo(this.map)
      .bindPopup(`<strong>${loc.name||'Location'}</strong><br>Flood: ${(data.flood_probability*100).toFixed(0)}%`);
    this.markers.push(m); return m;
  }

  addCropMarker(loc, data) {
    const m = L.marker([loc.lat, loc.lon], { icon: this.defaultIcon }).addTo(this.map)
      .bindPopup(`<strong>${loc.name||'Location'}</strong><br>NDVI: ${data.ndvi?.toFixed(2)}`);
    this.markers.push(m); return m;
  }

  // Optional: show sample satellite coverage
  addSatelliteCoverage() {
    const areas = [
      { center:[40,-100], radius:500000 },
      { center:[35,-110], radius:500000 },
      { center:[45,-90],  radius:500000 },
      { center:[30,-120], radius:500000 }
    ];
    const satSVG = `
      <svg viewBox="0 0 24 24" width="20" height="20" xmlns="http://www.w3.org/2000/svg">
        <path fill="#4fc3f7" d="M14.1 10.5l-1.6 1.6 3.4 3.4 1.6-1.6-3.4-3.4zm5.2-2.4l-3.4-3.4c-.4-.4-1-.4-1.4 0l-2 2 3.4 3.4 2-2c.4-.4.4-1 0-1.4zM9.3 12.9l-5.9 5.9c-.3.3-.4.7-.3 1.1l.3 1.5 1.5.3c.4.1.8 0 1.1-.3l5.9-5.9-2.6-2.6zM12 7.8L9.9 9.9l3.4 3.4 2.1-2.1L12 7.8z"/>
      </svg>
    `;
    const satIcon = L.divIcon({
      html: satSVG,
      className: 'satellite-icon',
      iconSize: [20, 20]
    });

    areas.forEach((a, i) => {
      L.circle(a.center, {
        radius: a.radius,
        color: '#4fc3f7',
        weight: 1,
        opacity: .3,
        fillColor: '#4fc3f7',
        fillOpacity: .1
      }).addTo(this.map);

      const sat = L.marker(a.center, { icon: satIcon }).addTo(this.map);
      sat.bindPopup(`LEO Satellite ${i + 1}<br>Status: Operational`);
    });
  }
}

// REMOVE the broken local assets override entirely (kept here as comment for reference):
// L.Icon.Default.mergeOptions({
//   iconUrl: '/assets/leaflet/marker-icon.png',
//   iconRetinaUrl: '/assets/leaflet/marker-icon-2x.png',
//   shadowUrl: '/assets/leaflet/marker-shadow.png'
// });

// Single initializer for the app to call
function initializeMap() {
  const ctl = new MapController('earth-map');
  ctl.addSatelliteCoverage();
  window.__mapController = ctl;
  return ctl.map;
}

// Utility: rectangle from directional radii (km)
function kmToDegLat(km){ return km / 110.574; }
function kmToDegLon(km, lat){ return km / (111.320 * Math.cos(lat * Math.PI / 180)); }

function rectFromRadii(lat, lon, r){
  const dN = kmToDegLat(r.N), dS = kmToDegLat(r.S);
  const dE = kmToDegLon(r.E, lat), dW = kmToDegLon(r.W, lat);
  return [
    [lat + dN, lon - dW],
    [lat + dN, lon + dE],
    [lat - dS, lon + dE],
    [lat - dS, lon - dW],
    [lat + dN, lon - dW],
  ];
}

function drawSpread(map, lat, lon, r_dir_km){
  if (!r_dir_km || ['N','E','S','W'].some(k => typeof r_dir_km[k] !== 'number')) {
    console.warn('Invalid spread radii payload', r_dir_km);
    return; // or fall back to addSpreadCones if you have GeoJSON
  }

  ensureSpreadLayer(map).clearLayers();
  const inner = { N:r_dir_km.N*0.4, E:r_dir_km.E*0.4, S:r_dir_km.S*0.4, W:r_dir_km.W*0.4 };
  const mid   = { N:r_dir_km.N*0.7, E:r_dir_km.E*0.7, S:r_dir_km.S*0.7, W:r_dir_km.W*0.7 };
  const outer = r_dir_km;

  L.polygon(rectFromRadii(lat, lon, outer), { color:'#ff9800', weight:2, fillOpacity:0.08 });
  L.polygon(rectFromRadii(lat, lon, mid),   { color:'#ffb300', weight:2, fillOpacity:0.10 });
  L.polygon(rectFromRadii(lat, lon, inner), { color:'#4caf50', weight:2, fillOpacity:0.12 });
}


// Expose helpers to window
window.drawSpread = drawSpread;
window.initializeMap = initializeMap;

// Defer wiring of leoApp methods until leoApp and controller exist
window.addEventListener('DOMContentLoaded', () => {
  const wire = () => {
    if (!window.leoApp || !window.__mapController) { setTimeout(wire, 50); return; }
    const C = window.leoApp.constructor?.prototype;
    if (!C) return;

    if (!C.addSpreadCones) {
      C.addSpreadCones = function(geojson, style) { return window.__mapController.addSpreadCones(geojson, style); };
      C.removeSpreadCones = function() { return window.__mapController.removeSpreadCones(); };
      C.hasSpreadCones = function() { return window.__mapController.hasSpreadCones(); };

      C.clearMapMarkers = function() { return window.__mapController.clearMarkers(); };
      C.addWildfireMarker = function(loc, d) { return window.__mapController.addWildfireMarker(loc, d); };
      C.addFloodMarker = function(loc, d) { return window.__mapController.addFloodMarker(loc, d); };
      C.addCropMarker = function(loc, d) { return window.__mapController.addCropMarker(loc, d); };
    }
  };
  wire();
});
