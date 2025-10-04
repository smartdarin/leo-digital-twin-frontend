// predictions.js
// Simple 24h forecast sparkline using Chart.js in #timeline-chart
window.renderTimeline = function(values){
  const el = document.getElementById('timeline-chart');
  el.innerHTML = '<canvas id="timelineCanvas"></canvas>';
  const ctx = document.getElementById('timelineCanvas').getContext('2d');
  const labels = Array.from({length: values.length}, (_,i)=>`${i}h`);
  new Chart(ctx, {
    type:'line',
    data:{ labels,
      datasets:[{ data: values, borderColor:'#4fc3f7', tension:0.3, fill:false }]
    },
    options:{ plugins:{ legend:{ display:false } },
      scales:{ x:{ display:false }, y:{ display:false } }
    }
  });
};
function kmToDegLat(km){ return km / 111.32; }
function kmToDegLon(km, lat){ return km / (111.32 * Math.cos(lat * Math.PI/180)); }

async function fetchSpread(lat, lon, horizonHrs){
  const API = window.API_BASE; // defined in index.html
  const url = `${API}/spread/wildfire?lat=${lat}&lon=${lon}&h=${horizonHrs}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`spread HTTP ${res.status}`);
  return res.json();
}


// Expose for main/dashboard
window.fetchSpread = fetchSpread;