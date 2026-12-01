const pages = ['overview', 'hotspots', 'reports', 'drones', 'cleanup'];
const labels = { overview: 'Overview', hotspots: 'Hotspot map', reports: 'Reports', drones: 'Drone inspections', cleanup: 'Cleanup tracker' };
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function showPage(name) {
  if (!pages.includes(name)) name = 'overview';
  $$('.page').forEach(page => page.classList.remove('active-page'));
  $(`#${name}-page`).classList.add('active-page');
  $$('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.page === name));
  $('#crumb').textContent = labels[name];
  window.scrollTo({ top: 0, behavior: 'smooth' });
  history.replaceState(null, '', `#${name}`);
  if (name === 'hotspots') setTimeout(initPlaceMap, 100);
}

$$('[data-page]').forEach(button => button.addEventListener('click', () => showPage(button.dataset.page)));
const toastEl = $('#toast');
let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3100);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Could not save the change. Please try again.');
  return body;
}

let placeMap;
let placeMarker;
let currentPlace = [20, 0];
function initPlaceMap() {
  if (placeMap || !window.L) return;
  placeMap = L.map('world-map', { scrollWheelZoom: false }).setView(currentPlace, 2);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(placeMap);
  placeMarker = L.marker([19.076, 72.878]).addTo(placeMap).bindPopup('Demo hotspot · illustrative risk score: 86/100');
  placeMap.setView([19.076, 72.878], 11);
  setTimeout(() => placeMap.invalidateSize(), 100);
}
async function searchPlace(query) {
  const result = $('#place-results');
  result.classList.remove('error');
  result.textContent = 'Searching for the place…';
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('Place search is temporarily unavailable.');
    const matches = await response.json();
    if (!matches.length) throw new Error('No matching place found. Try a nearby city or landmark.');
    const match = matches[0];
    currentPlace = [Number(match.lat), Number(match.lon)];
    initPlaceMap();
    placeMap.setView(currentPlace, 14, { animate: true });
    placeMarker.setLatLng(currentPlace).bindPopup('Selected location · demo hotspot data').openPopup();
    $('#place-caption b').textContent = match.name || query;
    $('#place-caption small').textContent = match.display_name;
    result.textContent = `Showing ${match.display_name}. Hotspot scores and reports remain illustrative demo data.`;
    setTimeout(() => placeMap.invalidateSize(), 100);
  } catch (error) { result.textContent = error.message; result.classList.add('error'); }
}
$('#place-search').addEventListener('submit', event => { event.preventDefault(); searchPlace($('#place-query').value.trim()); });

const photo = $('#photo');
photo.addEventListener('change', () => { $('#photo-name').textContent = photo.files[0] ? `Selected: ${photo.files[0].name}` : ''; });
function addReportRow(report) {
  const score = Number(report.score) || Math.min(98, 22 + (Number(report.severity) || 3) * 11 + 12);
  const row = document.createElement('tr');
  row.dataset.status = report.status || 'Reported';
  const scoreClass = score >= 70 ? 'high-text' : score >= 50 ? 'mid-text' : 'low-text';
  const statusClass = row.dataset.status === 'Assigned' ? 'assigned' : 'reported';
  row.innerHTML = `<td><b>${escapeHtml(report.location)}</b><small>${escapeHtml(report.waterway || 'Drone inspection')} · ${report.source === 'drone_review' ? 'Human-reviewed drone result' : 'Community report'}</small></td><td>${new Date(report.createdAt || Date.now()).toLocaleString()}</td><td>${escapeHtml(report.litter || 'Mixed plastic')}</td><td><span class="table-risk ${scoreClass}">${score} ${score >= 70 ? 'High' : score >= 50 ? 'Med' : 'Low'}</span></td><td><span class="status ${statusClass}">${row.dataset.status === 'Assigned' ? '↗ Assigned' : '◷ Reported'}</span></td><td><button class="row-menu" aria-label="Row options">···</button></td>`;
  $('#tracker-body').prepend(row);
  $('#showing-count').textContent = $$('tr:not([hidden])', $('#tracker-body')).length;
}

async function loadSavedData() {
  try {
    const [savedReports, savedInspections] = await Promise.all([api('/api/reports'), api('/api/inspections')]);
    $('#report-total').textContent = 128 + savedReports.length;
    $('#review-count').textContent = 8 + savedReports.filter(report => report.status === 'Reported').length;
    [...savedReports].reverse().forEach(addReportRow);
    if (savedInspections.length) {
      const log = $('#inspection-log-list');
      log.replaceChildren();
      savedInspections.forEach(item => {
        const reviewed = item.reviewerDecision;
        const entry = document.createElement('div');
        entry.className = 'inspection-log-entry';
        entry.innerHTML = `<span class="log-check ${reviewed === 'waste_found' ? 'found' : 'clear'}">${reviewed === 'waste_found' ? '!' : reviewed === 'clear' ? '✓' : '◷'}</span><div><b>${escapeHtml(item.location)}</b><small>${escapeHtml(item.result)} · Simulated inspection · ${reviewed ? 'Human reviewed' : 'Needs review'}</small></div><time>${new Date(item.createdAt).toLocaleDateString()}</time>`;
        log.append(entry);
      });
    }
  } catch (error) { toast(`Saved records could not be loaded: ${error.message}`); }
}

$('#report-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const payload = { location: form.get('location').trim(), waterway: form.get('waterway'), litter: form.get('litter'), severity: Number(form.get('severity')), notes: form.get('notes') };
  try {
    const saved = await api('/api/reports', { method: 'POST', body: JSON.stringify(payload) });
    addReportRow(saved);
    $('#report-total').textContent = Number($('#report-total').textContent) + 1;
    $('#review-count').textContent = Number($('#review-count').textContent) + 1;
    event.currentTarget.reset();
    $('#photo-name').textContent = '';
    showPage('cleanup');
    toast('Report saved on this device and added to the tracker.');
  } catch (error) { toast(error.message); }
});

$('#status-filter').addEventListener('change', event => {
  let count = 0;
  $$('#tracker-body tr').forEach(row => {
    row.hidden = event.target.value !== 'all' && row.dataset.status !== event.target.value;
    if (!row.hidden) count++;
  });
  $('#showing-count').textContent = count;
});

let flightTimer;
let currentFlightLocation = '';
let currentInspectionId = null;
$('#start-flight').addEventListener('click', () => {
  if (flightTimer) return;
  currentFlightLocation = $('#flight-location').value;
  currentInspectionId = null;
  $('#inspection-empty').hidden = true;
  $('#inspection-result').hidden = true;
  $('#inspection-status').className = 'status assigned';
  $('#inspection-status').textContent = '↗ Flight in progress';
  $('#flight-progress').hidden = false;
  const button = $('#start-flight');
  button.disabled = true;
  button.textContent = '⌁ Inspection in progress';
  let progress = 0;
  const messages = ['Launching demo drone…', 'Scanning the selected waterway…', 'Capturing a sample image…', 'Preparing results for human review…'];
  flightTimer = setInterval(async () => {
    progress = Math.min(100, progress + 20);
    $('#flight-percent').textContent = `${progress}%`;
    $('#flight-bar').style.width = `${progress}%`;
    $('#flight-message').textContent = messages[Math.min(3, Math.floor(progress / 25))];
    if (progress !== 100) return;
    clearInterval(flightTimer);
    flightTimer = null;
    try {
      const saved = await api('/api/inspections', { method: 'POST', body: JSON.stringify({ location: currentFlightLocation }) });
      currentInspectionId = saved._id;
      button.disabled = false;
      button.textContent = '⌁ Start another demo inspection';
      $('#inspection-result').hidden = false;
      $('#inspection-status').className = 'status reported';
      $('#inspection-status').textContent = '◷ Needs human review';
      toast('Demo inspection saved on this device. Review its simulated result.');
    } catch (error) {
      $('#inspection-empty').hidden = false;
      $('#inspection-status').textContent = 'Save failed';
      button.disabled = false;
      button.textContent = '⌁ Try inspection again';
      toast(error.message);
    }
  }, 450);
});

async function finishReview(wasteFound) {
  if (!currentInspectionId) return toast('Start an inspection first so its result can be saved.');
  try {
    await api(`/api/inspections/${encodeURIComponent(currentInspectionId)}/review`, { method: 'PATCH', body: JSON.stringify({ wasteFound }) });
    const status = wasteFound ? 'Needs cleanup' : 'Area clear';
    $('#inspection-status').className = wasteFound ? 'status assigned' : 'status verified';
    $('#inspection-status').textContent = wasteFound ? '✓ Human review · waste found' : '✓ Human review · clear';
    $('#waste-finding').textContent = wasteFound ? 'Waste confirmed by reviewer' : 'No visible waste confirmed';
    $('#waste-detail').textContent = wasteFound ? 'Reviewer confirmed the sample litter cluster. Send a cleanup team to inspect the site.' : 'Reviewer marked this sample area clear. Continue routine monitoring.';
    const entry = document.createElement('div');
    entry.className = 'inspection-log-entry';
    entry.innerHTML = `<span class="log-check ${wasteFound ? 'found' : 'clear'}">${wasteFound ? '!' : '✓'}</span><div><b>${escapeHtml(currentFlightLocation)}</b><small>${status} · Simulated flight · Human reviewed</small></div><time>Just now</time>`;
    const log = $('#inspection-log-list');
    if ($('.log-empty', log)) log.replaceChildren();
    log.prepend(entry);
    if (wasteFound) {
      const savedReports = await api('/api/reports');
      $('#report-total').textContent = 128 + savedReports.length;
      savedReports.filter(report => report.source === 'drone_review' && String(report.inspectionId) === String(currentInspectionId)).forEach(addReportRow);
    }
    toast(wasteFound ? 'Review saved on this device. Cleanup queue updated.' : 'Review saved on this device. Location marked clear.');
  } catch (error) { toast(error.message); }
}
$('#confirm-waste').addEventListener('click', () => finishReview(true));
$('#mark-clear').addEventListener('click', () => finishReview(false));

if (location.hash) showPage(location.hash.slice(1));
loadSavedData();
