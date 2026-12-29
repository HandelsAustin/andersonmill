// Corporate + manager dashboards, store detail panel, trend analytics.
// Extracted from index.html — no logic changes.

function calcStoreTrend(store) {
  const runs = (store.storeEvents || []).filter(ev => ev.type === 'run_completed');
  if (runs.length < 3) return null; // insufficient history for a reliable signal

  // Split chronologically: runs are stored oldest-first (append order)
  const half      = Math.floor(runs.length / 2);
  const older     = runs.slice(0, half);
  const recent    = runs.slice(half);

  const avg = arr => arr.reduce((sum, ev) => sum + (ev.buckets || 0), 0) / arr.length;
  const olderAvg  = avg(older);
  const recentAvg = avg(recent);

  // Edge case: if olderAvg is zero, any positive recent output is an improvement
  if (olderAvg === 0) return recentAvg > 0 ? 'up' : null;

  const ratio = recentAvg / olderAvg;
  if (ratio >= 1.10) return 'up';     // ≥10% improvement
  if (ratio <= 0.90) return 'down';   // ≥10% decline
  return 'stable';
}

// Returns a compact inline trend badge element, or null if trend is null.
function _renderTrendBadge(trend) {
  if (!trend) return null;
  const MAP = {
    up:     { arrow: '↑', label: 'Trending up', color: 'var(--c-ok-text)', bg: 'rgba(34,160,90,0.12)',   border: 'var(--c-ok-line)' },
    down:   { arrow: '↓', label: 'Declining',   color: 'var(--c-danger-text)', bg: 'rgba(215,38,39,0.10)',   border: 'var(--c-danger-line)' },
    stable: { arrow: '→', label: 'Stable',       color: 'var(--c-muted)', bg: 'rgba(90,122,154,0.12)', border: 'var(--c-line)' },
  };
  const { arrow, label, color, bg, border } = MAP[trend] || MAP.stable;
  const badge = document.createElement('span');
  badge.title = label;
  badge.style.cssText = `display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:5px;background:${bg};border:1px solid ${border};font-size:11px;font-family:var(--f-body);color:${color};white-space:nowrap;flex-shrink:0;`;
  badge.innerHTML = `<span style="font-size:12px;line-height:1;font-weight:700;">${arrow}</span><span>${label}</span>`;
  return badge;
}

// ── STORE DETAIL VIEW ────────────────────────────────────────────────────────
// Inline accordion panel that expands below a clicked store card or alert row.
// Only one panel open at a time. Zero additional Firestore reads — all data
// comes from the loadOrgStores() result already held in memory.

let _activeDetailAnchor = null; // currently expanded card/row

function showStoreDetail(store, anchorEl) {
  // Toggle: if this anchor is already open, collapse it
  if (_activeDetailAnchor === anchorEl) {
    _closeStoreDetail(anchorEl);
    return;
  }
  // Close any previously open panel
  if (_activeDetailAnchor) _closeStoreDetail(_activeDetailAnchor);

  const panel = _buildStoreDetailPanel(store, anchorEl);
  anchorEl.insertAdjacentElement('afterend', panel);
  anchorEl.dataset.detailOpen = 'true';
  // Rotate the card chevron if present
  const chevron = anchorEl.querySelector('.store-card-chevron');
  if (chevron) chevron.style.transform = 'rotate(90deg)';
  _activeDetailAnchor = anchorEl;
  // Scroll the panel into view so it's always visible, even when card is near the bottom
  setTimeout(() => panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
}

function _closeStoreDetail(anchorEl) {
  const next = anchorEl.nextElementSibling;
  if (next && next.dataset.storeDetailPanel) next.remove();
  anchorEl.dataset.detailOpen = '';
  const chevron = anchorEl.querySelector('.store-card-chevron');
  if (chevron) chevron.style.transform = '';
  _activeDetailAnchor = null;
}

// Returns a human-readable label for a storeEvents[] entry.
// When ev.by is present (signed-in user completed the action), appends muted attribution.
// Example: "Production run — 42 buckets made · by Sarah"
// The by field is optional — backward-compatible with pre-attribution events.
function _activityLabel(ev) {
  const attr = ev.by
    ? `<span style="color:var(--c-dim);font-size:11px;font-family:var(--f-body);"> · by ${ev.by}</span>`
    : '';
  const pending = ev.notSubmitted
    ? `<span style="color:var(--c-warn-text);font-size:11px;font-family:var(--f-body);"> · not submitted</span>`
    : '';
  if (ev.type === 'run_completed') {
    const b = ev.buckets || 0;
    return `Production run — ${b} bucket${b !== 1 ? 's' : ''} made${attr}${pending}`;
  }
  if (ev.type === 'novelties_completed') {
    const n = ev.items || 0;
    return `Novelties — ${n} made${attr}${pending}`;
  }
  return (ev.type || 'event').replace(/_/g, ' ') + attr + pending;
}

// ── DAILY-RECORD HISTORY ─────────────────────────────────────────────────────
// storeEvents[] on the store doc only gets an entry when someone finishes the
// Review & Submit step. But every Made tap is already saved in that day's
// runs/{date} (runMade/cateringMade) and noveltiesLog/{date} (items[].madeQty)
// doc, submitted or not. Without this, a store whose crew records what they
// make but skips the final Submit (or whose entry was lost to another device
// overwriting the list) shows an empty dashboard even though weeks of
// production are sitting in Firestore. This reads those daily records back
// and fills in any day storeEvents doesn't already cover.
const DASHBOARD_HISTORY_DAYS = 60;

function _noonOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}
function _nextDateStr(dateStr) {
  return new Date(_noonOf(dateStr) + 86400000).toLocaleDateString('en-CA');
}
const _sumValues = obj => Object.values(obj || {}).reduce((s, v) => s + (Number(v) || 0), 0);

async function _loadDailyHistory(orgId, storeId) {
  // Doc ids are YYYY-MM-DD, so an id range is a date range.
  const since = new Date(Date.now() - DASHBOARD_HISTORY_DAYS * 86400000).toLocaleDateString('en-CA');
  const read = async colRef => {
    const q = window._query(colRef, window._where(window._documentId(), '>=', since));
    return (await window._getDocs(q)).docs;
  };
  const [runDocs, novDocs] = await Promise.all([
    read(window.getStoreRunLogCollectionRef(orgId, storeId)),
    read(window.getStoreNoveltiesLogCollectionRef(orgId, storeId)),
  ]);
  const runs = runDocs.map(d => {
    const x = d.data();
    const flavors = Object.fromEntries(Object.entries(x.runMade || {}).filter(([, v]) => v > 0));
    const cateringFlavors = Object.fromEntries(Object.entries(x.cateringMade || {}).filter(([, v]) => v > 0));
    return { date: d.id, submitted: x.submitted === true, buckets: _sumValues(flavors), flavors, cateringBuckets: _sumValues(cateringFlavors), cateringFlavors };
  });
  const novelties = novDocs.map(d => {
    const x = d.data();
    const categories = {};
    let items = 0;
    (x.items || []).forEach(e => {
      const q = Number(e.madeQty) || 0;
      if (q > 0) { items += q; categories[e.category] = (categories[e.category] || 0) + q; }
    });
    return { date: d.id, submitted: x.submitted === true, items, categories };
  });
  return { runs, novelties };
}

// Returns storeEvents plus one derived event for every day that has made
// counts in its daily record but no matching storeEvents entry. A submitted
// day is matched one-to-one with an existing event dated that day or the next
// (a run calculated at close is often finished the following morning), so
// days that already show on the dashboard are never counted twice.
function _mergeDailyHistory(storeEvents, history) {
  const events = [...(storeEvents || [])];
  const claimed = new Set();
  const derived = [];
  const addFrom = (type, days, toEvent) => {
    [...days].sort((a, b) => a.date.localeCompare(b.date)).forEach(day => {
      const hasMade = type === 'run_completed' ? (day.buckets + day.cateringBuckets) > 0 : day.items > 0;
      if (day.submitted) {
        const next = _nextDateStr(day.date);
        const candidates = events
          .map((ev, i) => ({ ev, i, d: ev.at ? new Date(ev.at).toLocaleDateString('en-CA') : '' }))
          .filter(c => c.ev.type === type && !claimed.has(c.i) && (c.ev.runDate ? c.ev.runDate === day.date : (c.d === day.date || c.d === next)));
        const match = candidates.find(c => c.d === day.date || c.ev.runDate === day.date) || candidates[0];
        if (match) { claimed.add(match.i); return; }
      }
      if (hasMade) derived.push({ ...toEvent(day), at: _noonOf(day.date), runDate: day.date, derived: true, ...(day.submitted ? {} : { notSubmitted: true }) });
    });
  };
  addFrom('run_completed', history.runs, d => ({
    type: 'run_completed', buckets: d.buckets,
    ...(Object.keys(d.flavors).length ? { flavors: d.flavors } : {}),
    ...(d.cateringBuckets > 0 ? { cateringBuckets: d.cateringBuckets, cateringFlavors: d.cateringFlavors } : {}),
  }));
  addFrom('novelties_completed', history.novelties, d => ({ type: 'novelties_completed', items: d.items, categories: d.categories }));
  return [...events, ...derived].sort((a, b) => (a.at || 0) - (b.at || 0));
}

// Store doc + daily records → merged event list. Falls back to storeEvents
// alone if the daily records can't be read (offline, rules).
async function loadStoreHistoryEvents(orgId, storeId, storeEvents) {
  if (!window._firebaseReady || !window._getDocs || !window._where) return storeEvents || [];
  try {
    return _mergeDailyHistory(storeEvents, await _loadDailyHistory(orgId, storeId));
  } catch (e) {
    console.error('Daily history load error:', e);
    return storeEvents || [];
  }
}

// ── Region (lightweight — a free-text tag on the store doc, not a separate
// collection) ────────────────────────────────────────────────────────────────
function _renderStoreRegionDisplay(store, regionRow) {
  regionRow.innerHTML = '';
  const label = document.createElement('span');
  label.style.cssText = 'font-size:11px;color:var(--c-muted);font-family:var(--f-body);';
  label.textContent = store.region ? `Region: ${store.region}` : 'No region assigned';
  const editBtn = document.createElement('button');
  editBtn.textContent = '✎ Edit';
  editBtn.title = 'Edit region';
  editBtn.style.cssText = 'background:none;border:none;color:var(--c-accent-text);font-size:11px;cursor:pointer;padding:2px 4px;font-family:var(--f-body);';
  editBtn.onclick = () => _editStoreRegion(store, regionRow);
  regionRow.append(label, editBtn);
}

function _editStoreRegion(store, regionRow) {
  regionRow.innerHTML = '';
  const input = document.createElement('input');
  input.type = 'text';
  input.value = store.region || '';
  input.placeholder = 'Region (e.g. Pacific Northwest)';
  input.setAttribute('list', 'storeRegionOptions');
  _ensureRegionDatalist(); // shared with renderStoreForm() (js/store-org.js) — see appHelpers.js
  input.style.cssText = 'font-size:12px;padding:5px 8px;border-radius:6px;border:1px solid var(--c-line-accent);background:var(--c-bg);color:var(--c-text);width:170px;';
  const saveBtn = document.createElement('button');
  saveBtn.textContent = '✓ Save';
  saveBtn.style.cssText = 'background:none;border:1px solid var(--c-ok-text);color:var(--c-ok-text);font-size:11px;font-weight:700;cursor:pointer;padding:5px 8px;border-radius:5px;';
  saveBtn.onclick = async () => {
    const region = input.value.trim();
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    try {
      await window._setDoc(getStoreDocRef(window.getCurrentOrgId(), store.id), { region }, { merge: true });
      store.region = region;
      _renderStoreRegionDisplay(store, regionRow);
      showStatusMessage('✓ Region updated', 1800);
      if (typeof _refreshRegionChips === 'function') _refreshRegionChips();
    } catch (e) {
      console.error('Region update error:', e);
      showStatusMessage('⚠ Could not update region', 2500);
      saveBtn.disabled = false;
      saveBtn.textContent = '✓ Save';
    }
  };
  const cancelBtn = document.createElement('button');
  cancelBtn.textContent = 'Cancel';
  cancelBtn.style.cssText = 'background:none;border:none;color:var(--c-muted);font-size:11px;cursor:pointer;padding:5px 6px;';
  cancelBtn.onclick = () => _renderStoreRegionDisplay(store, regionRow);
  regionRow.append(input, saveBtn, cancelBtn);
  setTimeout(() => input.focus(), 10);
}

function _buildStoreDetailPanel(store, anchorEl) {
  const isActive     = storeIsActiveToday(store);
  const shortages    = storeShortagesCount(store);
  const buckets      = storeProductionToday(store);
  const flavors      = store.activeFlavors || [];
  const flavorCount  = flavors.length;
  const shortFlavors = flavors.filter(f => toMake(f) > 0);

  // Panel connects visually to anchor by overlapping its bottom border (margin-top: -1px)
  const panel = document.createElement('div');
  panel.dataset.storeDetailPanel = 'true';
  panel.style.cssText = 'border:1px solid var(--c-line);border-top:none;border-radius:0 0 10px 10px;background:var(--c-deep-5);padding:14px 16px 16px;margin-top:-1px;margin-bottom:2px;';

  // ── Header: store name + close button ──────────────────────────────────────
  const header = document.createElement('div');
  header.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:14px;';

  const titleBlock = document.createElement('div');
  titleBlock.innerHTML = `<div style="font-size:15px;font-weight:700;color:var(--c-text);">${_storeLabelFor(store)}</div><div style="font-size:10px;color:var(--c-dim);font-family:var(--f-body);margin-top:2px;letter-spacing:0.04em;">${store.id}</div>`;
  // Trend badge below name — only shown when ≥3 run_completed events exist
  const detailTrend = _renderTrendBadge(calcStoreTrend(store));
  if (detailTrend) {
    detailTrend.style.marginTop = '8px';
    titleBlock.appendChild(detailTrend);
  }
  // Region — editable inline (corporate-only surface, this whole panel already is).
  // `store` here is the same object reference held in window.APP_STATE.orgStores
  // (loadOrgStores()'s result), so mutating store.region also updates the region
  // filter/chips in renderMultiStoreOverview() without a full store-list reload.
  const regionRow = document.createElement('div');
  regionRow.style.cssText = 'display:flex;align-items:center;gap:6px;margin-top:8px;flex-wrap:wrap;';
  titleBlock.appendChild(regionRow);
  _renderStoreRegionDisplay(store, regionRow);

  const closeBtn = document.createElement('button');
  closeBtn.textContent = '×';
  closeBtn.style.cssText = 'background:none;border:none;color:var(--c-muted);font-size:22px;line-height:1;cursor:pointer;padding:0;min-width:36px;min-height:36px;display:flex;align-items:center;justify-content:center;flex-shrink:0;border-radius:6px;';
  closeBtn.title = 'Close';
  closeBtn.onclick = (e) => { e.stopPropagation(); _closeStoreDetail(anchorEl); };

  header.appendChild(titleBlock);
  header.appendChild(closeBtn);
  panel.appendChild(header);

  // ── Status row ─────────────────────────────────────────────────────────────
  const statusRow = document.createElement('div');
  statusRow.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:7px;background:rgba(255,255,255,0.04);border:1px solid var(--c-line);margin-bottom:14px;';
  const syncColor = _syncAgeColor(store.updatedAt);
  statusRow.innerHTML = `<span style="font-size:8px;color:${isActive ? 'var(--c-ok-text)' : 'var(--c-dim)'};">●</span><span style="font-size:13px;color:${isActive ? 'var(--c-text-soft)' : 'var(--c-muted)'};font-family:var(--f-body);">${isActive ? 'Active today' : 'No activity today'}</span><span style="font-size:11px;color:${syncColor};font-family:var(--f-body);margin-left:auto;">Last sync: ${relativeTime(store.updatedAt)}</span>`;
  panel.appendChild(statusRow);

  // ── Metrics row: production / flavors / shortages ───────────────────────────
  const metricsRow = document.createElement('div');
  metricsRow.style.cssText = 'display:flex;gap:1px;margin-bottom:14px;border-radius:8px;overflow:hidden;border:1px solid var(--c-line);';
  [
    { label: 'Made Today',     value: buckets      || '—', warn: false },
    { label: 'Active Flavors', value: flavorCount  || '—', warn: false },
    { label: 'Shortages',      value: shortages    || '—', warn: shortages > 0 },
  ].forEach(({ label, value, warn }, i) => {
    const cell = document.createElement('div');
    cell.style.cssText = `flex:1;padding:10px 8px;text-align:center;background:var(--c-surface-2);${i > 0 ? 'border-left:1px solid var(--c-line);' : ''}`;
    cell.innerHTML = `<div style="font-size:18px;font-weight:700;color:${warn ? 'var(--c-danger-text)' : 'var(--c-text)'};">${value}</div><div style="font-size:10px;color:var(--c-accent-text);font-family:var(--f-body);text-transform:uppercase;letter-spacing:0.04em;margin-top:4px;">${label}</div>`;
    metricsRow.appendChild(cell);
  });
  panel.appendChild(metricsRow);

  // ── Recent Activity feed ───────────────────────────────────────────────────
  // Sourced from store.storeEvents[] (written by writeRunSummary on run completion).
  // Falls back to a synthetic entry from lastRunAt/lastRunBuckets for stores that
  // completed runs before storeEvents was introduced — so no data is lost.
  {
    const activitySection = document.createElement('div');
    activitySection.style.cssText = 'margin-bottom:14px;';

    const actHeading = document.createElement('div');
    actHeading.style.cssText = 'font-size:10px;color:var(--c-accent-text);text-transform:uppercase;letter-spacing:0.08em;font-family:var(--f-body);margin-bottom:6px;font-weight:700;';
    actHeading.textContent = 'Recent Activity';
    activitySection.appendChild(actHeading);

    const rawEvents = store.storeEvents || [];
    // Backward-compat: if no storeEvents yet but lastRunAt exists, synthesize one entry
    const baseEvents = rawEvents.length === 0 && store.lastRunAt
      ? [{ type: 'run_completed', buckets: store.lastRunBuckets || 0, at: store.lastRunAt }]
      : rawEvents;
    const displayEvents = [...baseEvents].reverse().slice(0, 5); // newest first, max 5

    if (!displayEvents.length) {
      const emptyAct = document.createElement('div');
      emptyAct.style.cssText = 'font-size:12px;color:var(--c-dim);font-family:var(--f-body);padding:6px 0;';
      emptyAct.textContent = 'No production runs recorded yet.';
      activitySection.appendChild(emptyAct);
    } else {
      const actList = document.createElement('div');
      actList.style.cssText = 'display:grid;gap:4px;';
      displayEvents.forEach(ev => {
        const item = document.createElement('div');
        item.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 12px;border-radius:6px;background:var(--c-surface-2);border:1px solid var(--c-line);';
        item.innerHTML = `<span style="font-size:8px;color:var(--c-accent-text);flex-shrink:0;">●</span><span style="font-size:12px;color:var(--c-text-soft);flex:1;font-family:var(--f-body);">${_activityLabel(ev)}</span><span style="font-size:11px;color:var(--c-dim);font-family:var(--f-body);flex-shrink:0;white-space:nowrap;">${relativeTime(ev.at)}</span>`;
        actList.appendChild(item);
      });
      // If there are more than 5, hint that more exist
      if (baseEvents.length > 5) {
        const more = document.createElement('div');
        more.style.cssText = 'font-size:11px;color:var(--c-dim);font-family:var(--f-body);padding:4px 12px;';
        more.textContent = `+ ${baseEvents.length - 5} older entries`;
        actList.appendChild(more);
      }
      activitySection.appendChild(actList);
    }
    panel.appendChild(activitySection);
  }

  // ── Shortage detail list ────────────────────────────────────────────────────
  if (shortFlavors.length) {
    const shortSection = document.createElement('div');
    shortSection.style.cssText = 'margin-bottom:14px;';

    const shortHeading = document.createElement('div');
    shortHeading.style.cssText = 'font-size:10px;color:var(--c-danger-text);text-transform:uppercase;letter-spacing:0.08em;font-family:var(--f-body);margin-bottom:6px;font-weight:700;';
    shortHeading.textContent = `Flavors Short · ${shortFlavors.length}`;
    shortSection.appendChild(shortHeading);

    const shortList = document.createElement('div');
    shortList.style.cssText = 'display:grid;gap:4px;';
    shortFlavors.forEach(f => {
      const needed = toMake(f);
      const item = document.createElement('div');
      item.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:7px 12px;border-radius:6px;background:rgba(215,38,39,0.08);border:1px solid var(--c-danger-line);';
      item.innerHTML = `<span style="font-size:13px;color:var(--c-text);">${f.name || '—'}</span><div style="display:flex;align-items:center;gap:12px;">${f.type ? `<span style="font-size:10px;color:var(--c-muted);font-family:var(--f-body);">${f.type}</span>` : ''}<span style="font-size:13px;font-weight:700;color:var(--c-danger-text);">−${needed} needed</span></div>`;
      shortList.appendChild(item);
    });
    shortSection.appendChild(shortList);
    panel.appendChild(shortSection);
  }

  // ── Active flavor roster, grouped by type ──────────────────────────────────
  if (flavorCount > 0) {
    const rosterSection = document.createElement('div');

    const rosterHeading = document.createElement('div');
    rosterHeading.style.cssText = 'font-size:10px;color:var(--c-accent-text);text-transform:uppercase;letter-spacing:0.08em;font-family:var(--f-body);margin-bottom:6px;font-weight:700;';
    rosterHeading.textContent = `Active Flavors · ${flavorCount}`;
    rosterSection.appendChild(rosterHeading);

    const byType = { regular: [], TD: [], WO: [] };
    flavors.forEach(f => {
      const t = (f.type || '').toUpperCase();
      if (t === 'TD') byType.TD.push(f.name);
      else if (t === 'WO') byType.WO.push(f.name);
      else byType.regular.push(f.name);
    });

    [
      { key: 'regular', label: 'Regular',   color: 'var(--c-info-text)' },
      { key: 'TD',      label: 'Tear Down',  color: 'var(--c-danger-text)' },
      { key: 'WO',      label: 'Washout',  color: 'var(--c-accent-text)' },
    ].filter(({ key }) => byType[key].length).forEach(({ key, label, color }) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:flex-start;gap:8px;margin-bottom:4px;';
      row.innerHTML = `<span style="font-size:10px;color:${color};font-family:var(--f-body);font-weight:700;min-width:58px;padding-top:1px;flex-shrink:0;">${label}</span><span style="font-size:12px;color:var(--c-text-soft);font-family:var(--f-body);line-height:1.5;">${byType[key].join(', ')}</span>`;
      rosterSection.appendChild(row);
    });
    panel.appendChild(rosterSection);
  } else {
    const empty = document.createElement('div');
    empty.style.cssText = 'font-size:12px;color:var(--c-dim);font-family:var(--f-body);';
    empty.textContent = 'No active flavors configured for this store.';
    panel.appendChild(empty);
  }

  return panel;
}

// ── MULTI-STORE OVERVIEW ────────────────────────────────────────────────────
// Fetches full store docs (includes activeFlavors) and renders an operational
// summary for CORPORATE_ADMIN. Async — shows a loading state while fetching.
// Also drives the "Needs Attention" section (same data, no extra reads).
async function renderMultiStoreOverview(content) {
  const section = document.createElement('div');
  section.style.cssText = 'margin-top:20px;';

  const loadingEl = document.createElement('div');
  loadingEl.style.cssText = 'color:var(--c-muted);font-size:13px;font-family:var(--f-body);padding:8px 0;';
  loadingEl.textContent = 'Loading store data…';
  section.appendChild(loadingEl);

  content.appendChild(section);

  // Load store docs (updatedAt, lastRunDate, storeEvents, etc.), then hydrate
  // each with today's activeFlavors — that field lives in runs/{date}, not on
  // the store doc itself (moved there so a store's full run history doesn't
  // bloat the doc read on every app load), so it has to be fetched separately
  // per store. Without this, "Active Flavors"/"Shortages" here always read as
  // 0 regardless of a store's real state, since store.activeFlavors was never
  // actually a field the store doc had.
  let stores = [];
  try {
    stores = await loadOrgStores();
    const orgId = window.getCurrentOrgId();
    await Promise.all(stores.map(async store => {
      try {
        const snap = await window._getDoc(window.getStoreRunLogRef(todayStr(), orgId, store.id));
        store.activeFlavors = snap.exists() ? (snap.data().activeFlavors || []) : [];
      } catch (e) {
        store.activeFlavors = []; // offline/denied — falls back to "no data" for this store, not a hard failure
      }
      store.storeEvents = await loadStoreHistoryEvents(orgId, store.id, store.storeEvents);
    }));
  } catch (e) {
    loadingEl.textContent = 'Could not load store data. Check your connection.';
    return;
  }
  loadingEl.remove();

  if (!stores.length) {
    const empty = document.createElement('div');
    empty.style.cssText = 'color:var(--c-muted);font-size:13px;font-family:var(--f-body);';
    empty.textContent = 'No stores found in this org.';
    section.appendChild(empty);
    return;
  }

  // ── Store Overview heading ──
  const overviewHeading = document.createElement('div');
  overviewHeading.style.cssText = 'font-size:11px;color:var(--c-accent-text);text-transform:uppercase;letter-spacing:0.1em;font-family:var(--f-body);margin-bottom:12px;font-weight:700;';
  overviewHeading.textContent = 'Store Overview';
  section.appendChild(overviewHeading);

  // ── Region chips ── click one to scope everything below (aggregate chips,
  // store cards, Top Flavors) to that region; "All Regions" resets. Regions are
  // a free-text tag on the store doc (js/dashboard.js: _editStoreRegion()), so
  // this is purely a client-side grouping of `stores` — no extra Firestore
  // reads. Hidden entirely until there's more than one region in use, so a
  // single-region (or not-yet-tagged) org doesn't see an empty filter row.
  let _selectedRegion = null; // null = All Regions
  const regionChipsRow = document.createElement('div');
  regionChipsRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;';
  section.appendChild(regionChipsRow);

  const filteredWrap = document.createElement('div');
  section.appendChild(filteredWrap);
  const topFlavorsWrap = document.createElement('div');
  content.appendChild(topFlavorsWrap);

  function _regionGroups() {
    const groups = {};
    stores.forEach(s => {
      const key = s.region || 'Unassigned';
      (groups[key] = groups[key] || []).push(s);
    });
    return groups;
  }

  function _renderRegionChips() {
    regionChipsRow.innerHTML = '';
    const groups = Object.keys(_regionGroups());
    if (groups.length <= 1) return; // nothing meaningful to filter by yet
    const sorted = groups.sort((a, b) => a === 'Unassigned' ? 1 : b === 'Unassigned' ? -1 : a.localeCompare(b));
    const makeChip = (label, count, isActive) => {
      const chip = document.createElement('button');
      chip.style.cssText = `padding:6px 12px;border-radius:20px;font-size:12px;font-family:var(--f-body);cursor:pointer;border:1px solid ${isActive ? 'var(--c-line-accent)' : 'var(--c-line)'};background:${isActive ? 'var(--c-surface)' : 'var(--c-surface-2)'};color:${isActive ? 'var(--c-text)' : 'var(--c-muted)'};font-weight:${isActive ? '700' : '400'};`;
      chip.textContent = `${label} · ${count}`;
      chip.onclick = () => { _selectedRegion = (label === 'All Regions') ? null : label; _renderRegionChips(); _renderFiltered(); };
      regionChipsRow.appendChild(chip);
    };
    makeChip('All Regions', stores.length, _selectedRegion === null);
    sorted.forEach(name => makeChip(name, _regionGroups()[name].length, _selectedRegion === name));
  }
  // Exposed so _editStoreRegion() (store detail panel) can refresh chip counts
  // immediately after a region is renamed, without tearing down the store grid
  // (and any currently-open detail panel) underneath the admin mid-edit.
  window._refreshRegionChips = _renderRegionChips;

  function _renderFiltered() {
    filteredWrap.innerHTML = '';
    const scoped = _selectedRegion === null ? stores : stores.filter(s => (s.region || 'Unassigned') === _selectedRegion);

    // ── Aggregate summary ──
    const activeCount    = scoped.filter(s => storeIsActiveToday(s)).length;
    const totalShortages = scoped.reduce((n, s) => n + storeShortagesCount(s), 0);
    const totalBuckets   = scoped.reduce((n, s) => n + storeProductionToday(s), 0);

    const chips = document.createElement('div');
    chips.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px;';
    [
      { label: 'Active Today',      value: `${activeCount} / ${scoped.length}`, warn: false },
      { label: 'Shortages',         value: totalShortages || '—',               warn: totalShortages > 0 },
      { label: 'Buckets Made Today',value: totalBuckets   || '—',               warn: false },
    ].forEach(({ label, value, warn }) => {
      const chip = document.createElement('div');
      chip.style.cssText = `flex:1;min-width:110px;padding:10px 14px;border-radius:10px;border:1px solid ${warn ? 'var(--c-red)' : 'var(--c-line)'};background:${warn ? 'rgba(215,38,39,0.12)' : 'var(--c-surface-2)'};`;
      chip.innerHTML = `<div style="font-size:10px;color:var(--c-accent-text);font-family:var(--f-body);letter-spacing:0.06em;text-transform:uppercase;margin-bottom:6px;">${label}</div><div style="font-size:20px;font-weight:700;color:${warn ? 'var(--c-danger-text)' : 'var(--c-text)'};">${value}</div>`;
      chips.appendChild(chip);
    });
    filteredWrap.appendChild(chips);

    // ── Per-store cards ──
    const storeGrid = document.createElement('div');
    storeGrid.style.cssText = 'display:grid;gap:8px;';

    scoped.forEach(store => {
      const isActive    = storeIsActiveToday(store);
      const shortages   = storeShortagesCount(store);
      const buckets     = storeProductionToday(store);
      const flavorCount = (store.activeFlavors || []).length;
      const lastActive  = relativeTime(store.updatedAt);

      const card = document.createElement('div');
      card.style.cssText = `display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:14px 16px;border-radius:10px;border:1px solid ${isActive ? 'var(--c-ok-line)' : 'var(--c-line)'};background:${isActive ? 'rgba(34,160,90,0.07)' : 'var(--c-surface-2)'};cursor:pointer;`;
      card.title = 'Tap to view store details';
      card.onclick = () => showStoreDetail(store, card);

      // Left: name + status
      const nameBlock = document.createElement('div');
      nameBlock.style.cssText = 'flex:1;min-width:140px;';
      const cardSyncColor = _syncAgeColor(store.updatedAt);
      const regionTag = store.region ? `<span style="font-size:10px;color:var(--c-dim);font-family:var(--f-body);">· ${store.region}</span>` : '';
      nameBlock.innerHTML = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><span style="font-size:8px;color:${isActive ? 'var(--c-ok-text)' : 'var(--c-dim)'};">●</span><span style="font-size:14px;font-weight:700;color:var(--c-text);">${_storeLabelFor(store)}</span><span style="font-size:10px;color:var(--c-muted);font-family:var(--f-body);">${isActive ? 'Active' : 'Inactive'}</span>${regionTag}</div><div style="font-size:11px;color:${cardSyncColor};margin-top:4px;font-family:var(--f-body);padding-left:16px;">last updated ${lastActive}</div>`;
      card.appendChild(nameBlock);

      // Right: metric pills + expand indicator
      const metrics = document.createElement('div');
      metrics.style.cssText = 'display:flex;gap:16px;flex-shrink:0;align-items:center;';
      [
        { label: 'Flavors',    value: flavorCount,           warn: false },
        { label: 'Shortages',  value: shortages || '—',      warn: shortages > 0 },
        { label: 'Made Today', value: buckets   || '—',      warn: false },
      ].forEach(({ label, value, warn }) => {
        const m = document.createElement('div');
        m.style.cssText = 'text-align:center;min-width:44px;';
        m.innerHTML = `<div style="font-size:16px;font-weight:700;color:${warn ? 'var(--c-danger-text)' : 'var(--c-text-soft)'};">${value}</div><div style="font-size:10px;color:var(--c-muted);font-family:var(--f-body);text-transform:uppercase;letter-spacing:0.04em;">${label}</div>`;
        metrics.appendChild(m);
      });
      // Trend badge — shown only when ≥3 run_completed events exist
      const cardTrend = _renderTrendBadge(calcStoreTrend(store));
      if (cardTrend) metrics.appendChild(cardTrend);
      // Expand chevron
      const chevron = document.createElement('span');
      chevron.className = 'store-card-chevron';
      chevron.style.cssText = 'font-size:16px;color:var(--c-dim);flex-shrink:0;padding-left:4px;transition:transform 0.15s;user-select:none;';
      chevron.textContent = '›';
      metrics.appendChild(chevron);
      card.appendChild(metrics);

      storeGrid.appendChild(card);
    });
    filteredWrap.appendChild(storeGrid);

    // ── Top Flavors — uses flavor data from storeEvents entries, scoped to the
    // selected region same as everything else above.
    topFlavorsWrap.innerHTML = '';
    renderTopFlavors(topFlavorsWrap, scoped);
  }

  _renderRegionChips();
  _renderFiltered();
}

function renderDashboardCard(title, value, note) {
  const card = document.createElement('div');
  card.style.cssText = 'border:1px solid var(--c-line);border-radius:10px;padding:14px;background:var(--c-surface-2);';
  card.innerHTML = `<div style="font-size:10px;color:var(--c-accent-text);text-transform:uppercase;letter-spacing:0.08em;font-family:var(--f-body);margin-bottom:6px;">${title}</div><div style="font-size:15px;color:var(--c-text);font-weight:700;word-break:break-word;overflow-wrap:anywhere;">${value}</div>${note ? `<div style="margin-top:6px;color:var(--c-muted);font-size:11px;font-family:var(--f-body);">${note}</div>` : ''}`;
  return card;
}

function renderTopFlavors(content, stores) {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const totals = {};
  let hasData = false;

  stores.forEach(store => {
    (store.storeEvents || []).forEach(ev => {
      if (ev.type !== 'run_completed' || !ev.flavors) return;
      if (ev.at < cutoff) return;
      hasData = true;
      Object.entries(ev.flavors).forEach(([name, count]) => {
        totals[name] = (totals[name] || 0) + count;
      });
    });
  });

  const section = document.createElement('div');
  section.style.cssText = 'border-top:1px solid var(--c-line);margin-top:16px;padding-top:16px;';

  const heading = document.createElement('div');
  heading.style.cssText = 'font-size:11px;color:var(--c-accent-text);text-transform:uppercase;letter-spacing:0.1em;font-family:var(--f-body);margin-bottom:10px;font-weight:700;';
  heading.textContent = 'Top Flavors — Last 30 Days';
  section.appendChild(heading);

  if (!hasData) {
    const empty = document.createElement('div');
    empty.style.cssText = 'font-size:12px;color:var(--c-dim);font-family:var(--f-body);padding:4px 0;';
    empty.textContent = 'Flavor tracking begins with the next completed run.';
    section.appendChild(empty);
    content.appendChild(section);
    return;
  }

  const sorted = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const medals = ['🥇', '🥈', '🥉'];
  const list = document.createElement('div');
  list.style.cssText = 'display:grid;gap:6px;';
  sorted.forEach(([name, count], i) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:8px;background:var(--c-surface-2);border:1px solid var(--c-line);';
    row.innerHTML = `<span style="font-size:16px;flex-shrink:0;">${medals[i]}</span><span style="flex:1;font-size:13px;color:var(--c-text);font-weight:600;">${name}</span><span style="font-size:12px;color:var(--c-accent-text);font-family:var(--f-body);white-space:nowrap;">${count} bucket${count !== 1 ? 's' : ''}</span>`;
    list.appendChild(row);
  });
  section.appendChild(list);
  content.appendChild(section);
}

function showCorporateDashboard() {
  const overlay = document.getElementById('dashboardOverlay');
  const content = document.getElementById('dashboardContent');
  if (!overlay || !content) return;
  const orgId    = window.getCurrentOrgId();
  const stores   = window.getOrgStores();
  const currentUser = window._auth && window._auth.currentUser;
  const userEmail   = currentUser?.email || 'Not signed in';
  const userRole    = window.getCurrentUserRole();
  const orgName     = _getOrgDisplayName();

  const currentStoreId    = window.getCurrentStoreId();
  const currentStoreLabel = currentStoreId
    ? _storeDisplayLabel(currentStoreId, stores.find(s => s.id === currentStoreId)?.label)
    : 'None selected';

  content.innerHTML = '';

  // Slim info bar: org name + signed-in user + role pill
  const infoBar = document.createElement('div');
  infoBar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 14px;background:rgba(255,255,255,0.04);border:1px solid var(--c-line);border-radius:8px;margin-bottom:14px;';
  infoBar.innerHTML = `
    <div style="min-width:0;flex:1;">
      <div style="font-size:12px;font-weight:700;color:var(--c-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${orgName}</div>
      <div style="font-size:11px;color:var(--c-muted);font-family:var(--f-body);margin-top:2px;overflow-wrap:anywhere;word-break:break-word;">${userEmail}</div>
    </div>
    <span style="font-size:10px;padding:3px 9px;border-radius:10px;background:var(--c-surface);border:1px solid var(--c-line-accent);color:var(--c-accent-text);font-family:var(--f-body);text-transform:uppercase;letter-spacing:0.06em;white-space:nowrap;flex-shrink:0;">${userRole.replace(/_/g, ' ')}</span>
  `;
  content.appendChild(infoBar);

  // Quick stats: store count + current store
  const stats = document.createElement('div');
  stats.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:10px;';
  stats.appendChild(renderDashboardCard('Locations', `${stores.length}`, null));
  stats.appendChild(renderDashboardCard('Current Store', currentStoreLabel, null));
  content.appendChild(stats);

  // Multi-store overview — async, loads store data and appends top flavors
  renderMultiStoreOverview(content);

  // Add Store panel — CORPORATE_ADMIN only
  if (userRole === window.ROLES.CORPORATE_ADMIN) {
    renderAddStoreSection(content);
  }

  window.logOrgEvent('dashboard_opened', { orgId, storeCount: stores.length });
  overlay.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeCorporateDashboard() {
  const overlay = document.getElementById('dashboardOverlay');
  if (overlay) overlay.classList.remove('open');
  document.body.style.overflow = '';
}

// ── DASHBOARD ROUTING ────────────────────────────────────────────────────────
function openDashboard() {
  if (userHasRole(ROLES.CORPORATE_ADMIN)) {
    // Corporate accounts are already personally authenticated — no PIN gate.
    showCorporateDashboard();
  } else {
    // Store-tier accounts share a login, so the PIN is what confirms "acting as manager."
    requireManager(showManagerDashboard);
  }
}

// ── MANAGER DASHBOARD ────────────────────────────────────────────────────────
function _renderMgrSection(title, noTopBorder) {
  const section = document.createElement('div');
  section.style.cssText = noTopBorder
    ? 'margin-top:14px;'
    : 'margin-top:16px;padding-top:16px;border-top:1px solid var(--c-line);';
  if (title) {
    const h = document.createElement('div');
    h.style.cssText = 'font-size:11px;color:var(--c-accent-text);text-transform:uppercase;letter-spacing:0.1em;font-family:var(--f-body);margin-bottom:10px;font-weight:700;';
    h.textContent = title;
    section.appendChild(h);
  }
  return section;
}

// Shared 2x2 metrics grid — used by both Today's Production and Production —
// Last 30 Days (same four metrics, different time window).
function _renderProductionGrid(metrics, columns = 2) {
  const grid = document.createElement('div');
  grid.style.cssText = `display:grid;grid-template-columns:repeat(${columns},1fr);gap:8px;`;
  metrics.forEach(({ label, value }) => {
    const cell = document.createElement('div');
    cell.style.cssText = 'background:var(--c-surface-2);border:1px solid var(--c-line);border-radius:8px;padding:12px 4px;text-align:center;';
    cell.innerHTML = `<div style="font-size:${columns > 2 ? 20 : 26}px;font-weight:700;color:var(--c-text);line-height:1;">${value}</div><div style="font-size:10px;color:var(--c-accent-text);text-transform:uppercase;letter-spacing:0.06em;font-family:var(--f-body);margin-top:5px;">${label}</div>`;
    grid.appendChild(cell);
  });
  return grid;
}

// Sums a novelties_completed event list's per-category made counts for one
// category (events written before category tracking existed just won't have
// a .categories field, so they contribute 0 — no crash, just no history).
function _sumNoveltyCategory(events, category) {
  return events.reduce((s, ev) => s + ((ev.categories && ev.categories[category]) || 0), 0);
}

let _mgrHistory = null;          // { storeId, history (raw daily records), loadedAt }
let _mgrHistoryLoading = false;

function showManagerDashboard() {
  const overlay = document.getElementById('managerDashboardOverlay');
  const content = document.getElementById('managerDashboardContent');
  if (!overlay || !content) return;

  const currentStoreId = window.getCurrentStoreId();
  const storeLabel = currentStoreId ? _storeDisplayLabel(currentStoreId, _storeDoc?.label) : 'Store';
  const today      = todayStr();
  const now        = Date.now();

  // storeEvents plus days recovered from the daily run/novelties records (see
  // loadStoreHistoryEvents()). First paint uses whatever is cached; the daily
  // records then load in the background and re-render this dashboard once.
  const sameStore = _mgrHistory && _mgrHistory.storeId === currentStoreId;
  const histFresh = sameStore && (now - _mgrHistory.loadedAt) < 60000;
  const events = sameStore && _mgrHistory.history ? _mergeDailyHistory(_storeEvents, _mgrHistory.history) : _storeEvents;
  if (!histFresh && !_mgrHistoryLoading && window._firebaseReady && window._getDocs && window._where) {
    _mgrHistoryLoading = true;
    _loadDailyHistory(window.getCurrentOrgId(), currentStoreId).then(history => {
      _mgrHistory = { storeId: currentStoreId, history, loadedAt: Date.now() };
    }).catch(e => {
      console.error('Daily history load error:', e);
      _mgrHistory = { storeId: currentStoreId, history: null, loadedAt: Date.now() };
    }).finally(() => {
      _mgrHistoryLoading = false;
      if (overlay.classList.contains('open') && window.getCurrentStoreId() === currentStoreId) showManagerDashboard();
    });
  }

  // Today's runs (from storeEvents)
  const todayRuns = events.filter(ev =>
    ev.type === 'run_completed' &&
    new Date(ev.at).toLocaleDateString('en-CA') === today
  );
  let bucketsToday = todayRuns.reduce((s, ev) => s + (ev.buckets || 0), 0);
  if (!bucketsToday && _storeDoc?.lastRunDate === today) {
    bucketsToday = _storeDoc.lastRunBuckets || 0; // fallback for pre-storeEvents stores
  }

  // Avg buckets per hour + total run duration (today's runs that have durationMs)
  const runsWithDur = todayRuns.filter(ev => ev.durationMs > 0);
  let avgBph = null;
  if (runsWithDur.length) {
    const tb = runsWithDur.reduce((s, ev) => s + (ev.buckets || 0), 0);
    const th = runsWithDur.reduce((s, ev) => s + ev.durationMs, 0) / 3600000;
    avgBph = th > 0 ? roundToHalf(tb / th) : null;
  }
  const durationTodayMs = todayRuns.reduce((s, ev) => s + (ev.durationMs || 0), 0);

  // Novelties made today, broken down by category (from novelties_completed storeEvents)
  const todayNoveltiesEvents = events.filter(ev =>
    ev.type === 'novelties_completed' &&
    new Date(ev.at).toLocaleDateString('en-CA') === today
  );
  const sandwichesToday = _sumNoveltyCategory(todayNoveltiesEvents, 'Ice Cream Sandwiches');
  const popsToday        = _sumNoveltyCategory(todayNoveltiesEvents, 'Handel Pops');
  const bananasToday     = _sumNoveltyCategory(todayNoveltiesEvents, 'Chocolate Bananas');

  // Last production activity
  const lastRun   = [...events].reverse().find(ev => ev.type === 'run_completed');
  const lastRunAt = lastRun?.at || _storeDoc?.lastRunAt || null;

  // Flavor analytics — last 30 days from storeEvents entries with flavor data
  const cutoff30 = now - 30 * 24 * 60 * 60 * 1000;
  const flavorTotals = {};
  events.filter(ev => ev.type === 'run_completed' && ev.at >= cutoff30 && ev.flavors).forEach(ev => {
    Object.entries(ev.flavors).forEach(([n, c]) => { flavorTotals[n] = (flavorTotals[n] || 0) + c; });
  });
  const flavorsSorted = Object.entries(flavorTotals).sort((a, b) => b[1] - a[1]);
  const top3          = flavorsSorted.slice(0, 3);
  const topNames      = new Set(top3.map(([n]) => n));
  const bottom3       = flavorsSorted.length > 3
    ? flavorsSorted.filter(([n]) => !topNames.has(n)).slice(-3).reverse()
    : [];

  // Production — Last 30 Days (same shape as Today's Production, summed over 30 days)
  const runsLast30       = events.filter(ev => ev.type === 'run_completed' && ev.at >= cutoff30);
  const bucketsLast30    = runsLast30.reduce((s, ev) => s + (ev.buckets || 0), 0);
  const runsWithDur30    = runsLast30.filter(ev => ev.durationMs > 0);
  let avgBph30 = null;
  if (runsWithDur30.length) {
    const tb30 = runsWithDur30.reduce((s, ev) => s + (ev.buckets || 0), 0);
    const th30 = runsWithDur30.reduce((s, ev) => s + ev.durationMs, 0) / 3600000;
    avgBph30 = th30 > 0 ? roundToHalf(tb30 / th30) : null;
  }
  const durationLast30Ms = runsLast30.reduce((s, ev) => s + (ev.durationMs || 0), 0);
  const noveltiesLast30Events = events.filter(ev => ev.type === 'novelties_completed' && ev.at >= cutoff30);
  const sandwichesLast30 = _sumNoveltyCategory(noveltiesLast30Events, 'Ice Cream Sandwiches');
  const popsLast30        = _sumNoveltyCategory(noveltiesLast30Events, 'Handel Pops');
  const bananasLast30     = _sumNoveltyCategory(noveltiesLast30Events, 'Chocolate Bananas');

  // 7-day trend
  const day7  = now - 7  * 24 * 60 * 60 * 1000;
  const day14 = now - 14 * 24 * 60 * 60 * 1000;
  const recent7 = events.filter(ev => ev.type === 'run_completed' && ev.at >= day7);
  const prev7   = events.filter(ev => ev.type === 'run_completed' && ev.at >= day14 && ev.at < day7);
  let trendPct = null, trendDir = 'flat';
  if (recent7.length >= 1 && prev7.length >= 1) {
    const rB = recent7.reduce((s, ev) => s + (ev.buckets || 0), 0);
    const pB = prev7.reduce((s, ev) => s + (ev.buckets || 0), 0);
    if (pB > 0) {
      trendPct = Math.round(((rB - pB) / pB) * 100);
      trendDir = trendPct > 0 ? 'up' : trendPct < 0 ? 'down' : 'flat';
    }
  }

  content.innerHTML = '';

  // ── Store header ──────────────────────────────────────────────────────────
  const hdr = document.createElement('div');
  hdr.style.cssText = 'margin-bottom:4px;';
  hdr.innerHTML = `<div style="font-size:17px;font-weight:700;color:var(--c-text);">${storeLabel}</div><div style="font-size:11px;color:var(--c-muted);font-family:var(--f-body);margin-top:3px;">${lastRunAt ? 'Last production ' + relativeTime(lastRunAt) : 'No production runs recorded yet'}</div>`;
  content.appendChild(hdr);

  // ── Current Inventory Value ───────────────────────────────────────────────
  // Moved here from the Admin tab (js/settings.js) 2026-09-13 — combines the
  // Order tab's own catalog value, the last completed Ice Cream Run (valued
  // via Admin's "Ice Cream Pricing"), and Admin's misc items list. Flavor
  // Order is deliberately excluded (js/flavor-order.js has no pricing).
  // _inventoryLog (Order tab on-hand data) only loads once that tab has been
  // opened this session — kick that off here too so this figure isn't stuck
  // at $0 if the dashboard is opened first; loadInventoryForDate() re-renders
  // this dashboard itself when it resolves.
  if (typeof _workingInventoryDate !== 'undefined' && !_workingInventoryDate && typeof loadInventoryForDate === 'function') {
    loadInventoryForDate(todayStr());
  }
  const civOrderValue = _orderListInventoryValue();
  const civIceCreamValue = _iceCreamInventoryValue();
  const civMiscValue = _miscInventoryValue();
  const civTotal = civOrderValue + civIceCreamValue + civMiscValue;
  const civSection = _renderMgrSection('Current Inventory Value', true);
  const civHeadline = document.createElement('div');
  civHeadline.style.cssText = 'font-size:26px;font-weight:700;color:var(--c-text);';
  civHeadline.textContent = `$${civTotal.toFixed(2)}`;
  civSection.appendChild(civHeadline);
  const civBreakdown = document.createElement('div');
  civBreakdown.style.cssText = 'font-size:11px;color:var(--c-muted);font-family:var(--f-body);margin-top:4px;';
  civBreakdown.innerHTML = `Order list: $${civOrderValue.toFixed(2)} &nbsp;·&nbsp; Ice Cream (last run): $${civIceCreamValue.toFixed(2)} &nbsp;·&nbsp; Misc items: $${civMiscValue.toFixed(2)}`;
  civSection.appendChild(civBreakdown);
  const civUnpriced = typeof _unpricedOnHandFlavors === 'function' ? _unpricedOnHandFlavors() : [];
  if (civUnpriced.length) {
    const civWarn = document.createElement('div');
    civWarn.style.cssText = 'font-size:11px;color:var(--c-warn-text);font-family:var(--f-body);margin-top:4px;';
    civWarn.textContent = `⚠ No price set for: ${civUnpriced.join(', ')} — set in Admin → Ice Cream Pricing.`;
    civSection.appendChild(civWarn);
  }
  content.appendChild(civSection);

  // ── Today's Production ───────────────────────────────────────────────────
  const prodSection = _renderMgrSection("Today’s Production", true);
  prodSection.appendChild(_renderProductionGrid([
    { label: 'Buckets Made',   value: bucketsToday || '—' },
    { label: 'Run Duration',   value: durationTodayMs > 0 ? fmtTime(durationTodayMs) : '—' },
    { label: 'Avg Bkts/Hr',    value: avgBph !== null ? avgBph : '—' },
    { label: 'Ice Cream Sandwiches', value: sandwichesToday || '—' },
    { label: 'Handel Pops',          value: popsToday        || '—' },
    { label: 'Bananas',              value: bananasToday     || '—' },
  ], 3));
  content.appendChild(prodSection);

  // ── Production — Last 30 Days ────────────────────────────────────────────
  const prod30Section = _renderMgrSection('Production — Last 30 Days');
  prod30Section.appendChild(_renderProductionGrid([
    { label: 'Buckets Made',   value: bucketsLast30 || '—' },
    { label: 'Run Duration',   value: durationLast30Ms > 0 ? fmtTime(durationLast30Ms) : '—' },
    { label: 'Avg Bkts/Hr',    value: avgBph30 !== null ? avgBph30 : '—' },
    { label: 'Ice Cream Sandwiches', value: sandwichesLast30 || '—' },
    { label: 'Handel Pops',          value: popsLast30        || '—' },
    { label: 'Bananas',              value: bananasLast30     || '—' },
  ], 3));
  content.appendChild(prod30Section);

  // ── 7-Day Trend ──────────────────────────────────────────────────────────
  const trendSection = _renderMgrSection('Production Trend · 7 Days');
  if (trendPct !== null) {
    const TMAP = {
      up:   { arrow: '↑', color: 'var(--c-ok-text)', pre: '+' },
      down: { arrow: '↓', color: 'var(--c-danger-text)', pre: '' },
      flat: { arrow: '→', color: 'var(--c-muted)', pre: '' },
    };
    const t = TMAP[trendDir];
    const tel = document.createElement('div');
    tel.style.cssText = `display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:8px;background:var(--c-surface-2);border:1px solid var(--c-line);`;
    tel.innerHTML = `<span style="font-size:28px;color:${t.color};font-weight:700;line-height:1;flex-shrink:0;">${t.arrow}</span><div><div style="font-size:17px;font-weight:700;color:${t.color};">${t.pre}${trendPct}% vs prior 7 days</div><div style="font-size:11px;color:var(--c-dim);font-family:var(--f-body);margin-top:2px;">Based on recent run history</div></div>`;
    trendSection.appendChild(tel);
  } else {
    const noTrend = document.createElement('div');
    noTrend.style.cssText = 'font-size:12px;color:var(--c-dim);font-family:var(--f-body);';
    noTrend.textContent = 'Requires 2 weeks of run history.';
    trendSection.appendChild(noTrend);
  }
  content.appendChild(trendSection);

  // ── Top Flavors ───────────────────────────────────────────────────────────
  const topSection = _renderMgrSection('Top Flavors — Last 30 Days');
  if (!top3.length) {
    const nfl = document.createElement('div');
    nfl.style.cssText = 'font-size:12px;color:var(--c-dim);font-family:var(--f-body);';
    nfl.textContent = 'Flavor tracking begins with the next completed run.';
    topSection.appendChild(nfl);
  } else {
    const medals = ['🥇', '🥈', '🥉'];
    top3.forEach(([name, count], i) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:7px;background:var(--c-surface-2);border:1px solid var(--c-line);margin-bottom:5px;';
      row.innerHTML = `<span style="font-size:16px;flex-shrink:0;">${medals[i]}</span><span style="flex:1;font-size:13px;color:var(--c-text);font-weight:600;">${name}</span><span style="font-size:12px;color:var(--c-accent-text);font-family:var(--f-body);white-space:nowrap;">${count} bucket${count !== 1 ? 's' : ''}</span>`;
      topSection.appendChild(row);
    });
  }
  content.appendChild(topSection);

  // ── Bottom Flavors ────────────────────────────────────────────────────────
  // Always rendered (even with no/insufficient data) so it's never silently
  // absent — matches Top Flavors' empty-state pattern above.
  const botSection = _renderMgrSection('Bottom Flavors — Last 30 Days');
  if (!bottom3.length) {
    const nfl = document.createElement('div');
    nfl.style.cssText = 'font-size:12px;color:var(--c-dim);font-family:var(--f-body);';
    nfl.textContent = flavorsSorted.length > 3
      ? 'Flavor tracking begins with the next completed run.'
      : 'Needs more than 3 distinct flavors tracked to show a meaningful bottom list.';
    botSection.appendChild(nfl);
  } else {
    bottom3.forEach(([name, count]) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 12px;border-radius:7px;background:var(--c-surface-2);border:1px solid var(--c-line);margin-bottom:5px;';
      row.innerHTML = `<span style="font-size:16px;flex-shrink:0;">🔻</span><span style="flex:1;font-size:13px;color:var(--c-text-soft);">${name}</span><span style="font-size:12px;color:var(--c-muted);font-family:var(--f-body);white-space:nowrap;">${count} bucket${count !== 1 ? 's' : ''}</span>`;
      botSection.appendChild(row);
    });
  }
  content.appendChild(botSection);

  // ── Store Status ──────────────────────────────────────────────────────────
  const statusSection = _renderMgrSection('Store Status');
  const isOnline = navigator.onLine;
  const statusRows = [
    { dot: isOnline ? 'var(--c-ok-text)' : 'var(--c-warn-text)', label: isOnline ? 'Online' : 'Offline — using local data', sub: _lastSyncAt ? 'Last sync ' + relativeTime(_lastSyncAt) : null },
  ];
  if (lastRunAt) statusRows.push({ dot: 'var(--c-accent-text)', label: 'Last production ' + relativeTime(lastRunAt), sub: null });
  const sList = document.createElement('div');
  sList.style.cssText = 'display:grid;gap:5px;';
  statusRows.forEach(({ dot, label, sub }) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:flex-start;gap:8px;padding:8px 12px;border-radius:7px;background:rgba(255,255,255,0.03);border:1px solid var(--c-line);';
    row.innerHTML = `<span style="font-size:8px;color:${dot};flex-shrink:0;margin-top:4px;">&#9679;</span><div><div style="font-size:13px;color:var(--c-text-soft);font-family:var(--f-body);">${label}</div>${sub ? `<div style="font-size:11px;color:var(--c-dim);font-family:var(--f-body);margin-top:1px;">${sub}</div>` : ''}</div>`;
    sList.appendChild(row);
  });
  statusSection.appendChild(sList);
  content.appendChild(statusSection);

  overlay.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeManagerDashboard() {
  const overlay = document.getElementById('managerDashboardOverlay');
  if (overlay) overlay.classList.remove('open');
  document.body.style.overflow = '';
}

