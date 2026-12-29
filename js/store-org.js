// Org/store Firestore refs, load/save, org & store picker UI, store CRUD.
// Extracted from index.html — no logic changes.

let _saving = false;
let _noveltiesListSaved = false; // store doc has a `novelties` array at all — set in applyData(), read by js/novelties.js
let _unsubscribeSnapshot = null;
let _unsubscribeRunSnapshot = null;
let _workingRunDate = null; // which date's run is currently loaded/editable — defaults to today in loadAll()

// NOTE: getOrgDocRef/getStoreDocRef/getOrgMemberRef are provided by appHelpers.js
// (as window.getOrgDocRef etc.) and called bare throughout this file and others —
// do not redeclare them here as local wrappers. A top-level `function getOrgDocRef(){}`
// declaration overwrites window.getOrgDocRef (global function declarations bind to the
// global object), so a wrapper that calls `window.getOrgDocRef()` ends up calling itself
// and recurses infinitely. Bare `getOrgDocRef()` calls already resolve correctly to
// window.getOrgDocRef via the shared global scope once no local declaration shadows it.

async function loadOrgMetadata() {
  if (!window._firebaseReady) return;
  try {
    const ref = getOrgDocRef();
    const snap = await window._getDoc(ref);
    if (!snap.exists()) {
      await ensureOrgDoc();
      return;
    }
    const meta = snap.data();
    // The org doc is only ever created alongside its first store
    // (createOrgAndStore()), and — unlike the stores collection — is readable
    // by ANY org member regardless of role (`allow read: if isOrgMember();`,
    // no per-store scoping). That makes "org doc exists" a safe, role-
    // agnostic proxy for "this org has at least one store somewhere", which
    // showStorePicker() needs to tell a genuinely brand-new org (self-service
    // "create your first store" bootstrap) apart from an existing org this
    // account just isn't assigned to ("ask your manager for access") — a
    // STORE_MANAGER can no longer list the stores collection to figure that
    // out itself (see firestore.rules' `match /stores/{storeId}` comment).
    window._orgHasAnyStores = true;
    if (meta?.name) {
      document.title = `${meta.name} — Count & Run`;
      window._orgName = meta.name;
    }
    _orgCustomFlavors = meta?.customFlavors || [];
    _orgFlavorEdits = meta?.flavorEdits || {};
    _orgFlavorRemovals = meta?.flavorRemovals || [];
    _orgCustomNovelties = meta?.customNovelties || [];
    _orgNoveltyRemovals = meta?.noveltyRemovals || [];
    _orgDefaultFlavorPrices = meta?.defaultFlavorPrices || {};
  } catch (e) {
    console.error('Org metadata load error:', e);
  }
}

function _getOrgDisplayName() {
  return window._orgName || (window.DEFAULT_ORG_META && window.DEFAULT_ORG_META.name) || window.getCurrentOrgId();
}

// Roster/settings/novelties-catalog/inventory-catalog are persistent (store doc).
// activeFlavors/cateringItems are date-specific and live in runs/{date} instead —
// see _applyRunData()/loadRunForDate() below. applyData() re-derives category/type
// on the already-loaded activeFlavors in case the roster changed (e.g. another
// device edited it), but is not the source of activeFlavors itself.
// Applies corporate's org-wide edits (code/type changes) and removals to the
// combined MASTER_ROSTER + org custom-flavor list. Store-level legacy customAdded
// entries are intentionally left untouched by these — they're a separate,
// per-store mechanism predating org-wide flavor management.
function _applyOrgFlavorOverrides(list) {
  return list
    .filter(f => !_orgFlavorRemovals.includes(f.name))
    .map(f => {
      const edit = _orgFlavorEdits[f.name];
      return edit ? { ...f, ...edit } : f;
    });
}

// The company-wide master flavor list: built-in MASTER_ROSTER + corporate-added
// flavors, minus corporate removals, with corporate code/type edits applied.
// Only CORPORATE_ADMIN changes this; a store picks today's flavors from it.
function _masterFlavorList() {
  return _applyOrgFlavorOverrides([...MASTER_ROSTER, ..._orgCustomFlavors]);
}

// Legacy store-only flavors (a store doc's old `customAdded` field, from before
// flavor management moved to corporate) that haven't been promoted onto the
// master list yet. They stay visible to their own store only until a corporate
// account's next login promotes them — see _promoteStoreOnlyFlavors(). Anything
// already on the master list, or that corporate has removed, is dropped. (The
// old saver wrote EVERY non-built-in flavor here, org-added ones included, so
// this filter is what keeps a corporate removal from resurfacing via a store.)
function _pendingStoreOnlyFlavors(data) {
  const skip = new Set([...MASTER_ROSTER, ..._orgCustomFlavors].map(f => f.name.toLowerCase()));
  _orgFlavorRemovals.forEach(n => skip.add(String(n).toLowerCase()));
  return (data?.customAdded || []).filter(f => {
    const key = String(f?.name || '').trim().toLowerCase();
    if (!key || skip.has(key)) return false;
    skip.add(key);
    return true;
  });
}

// A store's flavor choices = the master list (+ any not-yet-promoted legacy
// store-only flavors). Stores can no longer hide master-list flavors on their
// own: the old per-store `removedNames` field is ignored and no longer written.
function _buildRoster(data) {
  return [..._masterFlavorList(), ..._pendingStoreOnlyFlavors(data)];
}

// Corporate-only, runs after loadOrgStores() lists every store: moves any legacy
// store-only flavors onto the org-wide master list, so corporate can see them
// and decide to keep or remove them. Idempotent — once promoted, a flavor is in
// customFlavors (or, if corporate later removes it, flavorRemovals) and is
// skipped on every later run. Re-reads the org doc first so it never writes a
// stale customFlavors list over one changed elsewhere.
async function _promoteStoreOnlyFlavors(stores) {
  if (!userHasRole(ROLES.CORPORATE_ADMIN) || !window._firebaseReady) return;
  try {
    const snap = await window._getDoc(getOrgDocRef());
    if (!snap.exists()) return;
    const meta = snap.data() || {};
    const orgCustom = meta.customFlavors || [];
    const removals  = meta.flavorRemovals || [];
    const known = new Set([...MASTER_ROSTER, ...orgCustom].map(f => f.name.toLowerCase()));
    removals.forEach(n => known.add(String(n).toLowerCase()));
    const promoted = [];
    (stores || []).forEach(store => (store.customAdded || []).forEach(f => {
      const name = String(f?.name || '').trim();
      const key = name.toLowerCase();
      if (!key || known.has(key)) return;
      known.add(key);
      promoted.push({ name, category: f.category || '99999', type: f.type || '' });
    }));
    if (!promoted.length) return;
    const merged = [...orgCustom, ...promoted];
    await window._setDoc(getOrgDocRef(), { customFlavors: merged }, { merge: true });
    _orgCustomFlavors  = merged;
    _orgFlavorRemovals = removals;
    _orgFlavorEdits    = meta.flavorEdits || {};
    roster = _buildRoster(_storeDoc);
    showStatusMessage(`✓ Moved ${promoted.length} store-only flavor${promoted.length !== 1 ? 's' : ''} onto the master list`, 3000);
  } catch (e) {
    console.error('Store-only flavor promotion error:', e);
  }
}

function applyData(data) {
  _storeDoc = data || null;
  roster = _buildRoster(data);
  activeFlavors = (activeFlavors || []).map(f => {
    const r = roster.find(x => x.name === f.name);
    return r ? { ...f, category: r.category, type: r.type } : f;
  }).filter(f => roster.find(x => x.name === f.name));
  _storeEvents = data?.storeEvents || [];
  _storeSettings = data?.settings || {};
  // The store's tracked novelties, limited to what's still on the master list
  // (a corporate removal drops it here). _noveltiesListSaved tells "this store
  // never set up its list" (seed it) apart from "the manager untracked everything".
  _noveltiesListSaved = Array.isArray(data?.novelties);
  novelties = typeof _filterToMasterNovelties === 'function'
    ? _filterToMasterNovelties(data?.novelties || [])
    : (data?.novelties || []);
  inventoryCatalog = data?.inventoryCatalog || [];
  _inventoryLastCountedAt = data?.inventoryLastCountedAt || null;
  tempEquipment = data?.tempEquipment || [];
  _managerPin = data?.managerPin || null;
  _storeCurrentFlavorList = data?.currentFlavorList || [];
  flavorPrices = data?.flavorPrices || {};
  miscInventoryItems = data?.miscInventoryItems || [];
  flavorOrderTargets = data?.flavorOrderTargets || {};
  locations = data?.locations || [];
  customSources = data?.customSources || [];
  if (typeof loadCabinetPref === 'function') loadCabinetPref(); // store-wide default may have just changed (switch, live sync)
}

function _applyRunData(runData) {
  const rd = runData || {};
  activeFlavors = (rd.activeFlavors || []).map(f => {
    const r = roster.find(x => x.name === f.name);
    return r ? { ...f, category: r.category, type: r.type } : f;
  }).filter(f => roster.find(x => x.name === f.name));
  _cateringItems = rd.cateringItems || [];
  runMade      = rd.runMade || {};
  runTearDowns = rd.runTearDowns || {};
  cateringMade = rd.cateringMade || {};
  // _totalBucketsMade has to be re-derived every time runMade is replaced from
  // Firestore — this function runs on initial load, on _resumeSavedRun(), AND
  // on every live runs/{date} snapshot (another device's edit). Without this,
  // _totalBucketsMade only ever tracked local setRunMade()/undoRunMade() calls
  // in THIS tab, so a resumed or cross-device-synced run could show "✓ made"
  // on every row while _totalBucketsMade silently sat at 0 — and
  // writeRunSummary()'s `if (_totalBucketsMade <= 0 && cateringMadeCount === 0)
  // return;` guard would then skip recording a real completed run entirely,
  // the exact bug already fixed twice for the two Done buttons.
  _totalBucketsMade = Object.values(runMade).reduce((s, v) => s + v, 0);
}

// See _makeCoalescedSaver() (appHelpers.js) for why this can't just be a plain
// async function — rapid target/dipping/holding edits (and Reset) each fire
// their own save, and without coalescing, an older-but-slower write can land
// after a newer one and silently overwrite it.
async function _saveAllOnce() {
  // The roster itself is no longer saved per store — it's the org-wide master
  // list (see _buildRoster()). The legacy `customAdded`/`removedNames` fields are
  // left as-is on existing store docs: customAdded is the source
  // _promoteStoreOnlyFlavors() reads, and removedNames is simply ignored.
  const rosterPayload = { updatedAt: Date.now() };
  // Today's flavor list + target numbers double as the persistent store-level default —
  // carried forward into any new day (loadRunForDate()) until a manager changes it again.
  // Only captured while editing *today*, so recalling/correcting a past date never
  // overwrites tomorrow's starting list.
  if ((_workingRunDate || todayStr()) === todayStr()) {
    rosterPayload.currentFlavorList = activeFlavors.map(f => {
      const entry = { name: f.name, target: f.target || 0 };
      if (f.cabinet != null) entry.cabinet = f.cabinet; // carry forward too, else it'd silently vanish each day while target survives
      return entry;
    });
  }
  // Note: submitted is never written here — only writeRunSummary() sets it, so
  // an in-progress run's regular autosaves never accidentally clear the flag.
  const runPayload = { activeFlavors, cateringItems: _cateringItems, runMade, runTearDowns, cateringMade, updatedAt: Date.now() };
  localStorage.setItem(window._STORAGE_KEYS.backup, JSON.stringify({ ...rosterPayload, ...runPayload }));
  if (!window._firebaseReady) { setSyncStatus('offline'); return; }
  setSyncStatus('saving');
  try {
    await window._setDoc(getStoreDocRef(), rosterPayload, { merge: true });
    await window._setDoc(window.getStoreRunLogRef(_workingRunDate || todayStr()), runPayload, { merge: true });
    setSyncStatus('saved');
  } catch(e) {
    console.error('Firestore save error:', e);
    setSyncStatus('error');
  }
}
const saveAll = _makeCoalescedSaver(_saveAllOnce, {
  onStart:  () => { _saving = true; },
  onSettle: () => { _saving = false; },
});

let _loadedForStoreId = null; // which store the Run/Novelties/Inventory "working date" state below is valid for
// True once applyData() has run with the CURRENT store's real data (from
// Firestore or the local backup fallback) at least once this session. Exists
// specifically to guard _seedNoveltiesIfEmpty() (js/novelties.js): the tab
// buttons have no loading gate at all, so a user tapping Novelties in the
// brief window before loadAll() below finishes would previously find
// `novelties` still at its initial empty value and read that as "this store
// has never set up its catalog" — seeding fresh defaults (parLevel 5 for
// everything) and IMMEDIATELY SAVING them, silently overwriting whatever
// real target numbers a manager had actually set, on every device watching
// this store's live listener. Reset false at the top of every loadAll() and
// set true right after applyData() actually runs.
let _storeDataLoaded = false;

async function loadAll() {
  _storeDataLoaded = false;
  // Reset the Run/Novelties/Inventory "working date" state — and re-establish
  // the Novelties listener — whenever either of two things happened, not just
  // a store switch:
  //  - The store actually changed (existing check).
  //  - A genuine sign-out happened since the last load (window._authDropped,
  //    set in index.html's onAuthStateChanged). A real sign-out makes every
  //    active Firestore listener start failing permission-denied (the rules
  //    require isOrgMember(), which a signed-out request can never satisfy) —
  //    unlike a token refresh, which onAuthStateChanged doesn't even fire for.
  //    The Run tab's listener already gets re-subscribed unconditionally by
  //    loadRunForDate() below on every loadAll() call, which is why "the
  //    flavor list stays saved" even on a device that keeps getting signed
  //    out — but Novelties/Inventory only (re)subscribe when their working
  //    date is unset, so without this they'd stay silently dead until the
  //    store itself happened to change too.
  // loadAll() can also re-run for reasons that are NEITHER of the above (e.g.
  // window.init() being called again while nothing actually changed) — in
  // that case skip the reset, so a manager reviewing a recalled past date
  // doesn't get silently bounced back to today by an unrelated event. On the
  // very first load there's nothing to compare against yet, so the store-id
  // check is naturally a no-op then (everything's null already).
  if (window._authDropped || (_loadedForStoreId !== null && _loadedForStoreId !== window.getCurrentStoreId())) {
    window._authDropped = false;
    _workingRunDate = null;
    if (typeof _unsubscribeNoveltiesSnapshot !== 'undefined' && _unsubscribeNoveltiesSnapshot) {
      _unsubscribeNoveltiesSnapshot();
      _unsubscribeNoveltiesSnapshot = null;
    }
    if (typeof _workingNoveltiesDate !== 'undefined')  _workingNoveltiesDate = null;
    if (typeof _workingInventoryDate !== 'undefined')  _workingInventoryDate = null;
  }
  _loadedForStoreId = window.getCurrentStoreId();
  if (_unsubscribeSnapshot) { _unsubscribeSnapshot(); _unsubscribeSnapshot = null; }
  if (!_workingRunDate) _workingRunDate = todayStr();
  let data = null;
  let backupParsed = null;
  if (window._firebaseReady) {
    await loadOrgMetadata();
    try {
      const ref = getStoreDocRef();
      const snap = await window._getDoc(ref);
      if (snap.exists()) { data = snap.data(); }
      setSyncStatus('loaded');
    } catch(e) {
      console.error('Firestore load error:', e);
      setSyncStatus('offline');
    }
  }
  if (!data) {
    try {
      const backup = localStorage.getItem(window._STORAGE_KEYS.backup);
      if (backup) { backupParsed = JSON.parse(backup); data = backupParsed; }
      if (!window._firebaseReady) setSyncStatus('offline');
    } catch(e) {}
  }
  applyData(data);
  _storeDataLoaded = true;
  await loadRunForDate(_workingRunDate, backupParsed);
  if (window._firebaseReady && window._onSnapshot) {
    try {
      const ref = getStoreDocRef();
      _unsubscribeSnapshot = window._onSnapshot(ref, snap => {
        if (_saving) return;
        applyData(snap.exists() ? snap.data() : null);
        if (snap.exists()) localStorage.setItem(window._STORAGE_KEYS.backup, JSON.stringify({ ...snap.data(), activeFlavors, cateringItems: _cateringItems }));
        setSyncStatus('loaded');
        renderTable();
        // applyData() also refreshes `novelties`/`inventoryCatalog` (Target,
        // par level, price, location/distributor order) with brand-new
        // array/object references — but an already-open Novelties or
        // Inventory tab builds its rows as closures over the *old* objects at
        // render time, so without re-rendering here a device sitting on
        // either tab kept showing stale catalog values from another device's
        // edit until something else forced a re-render (Made, Reset, CSV
        // import, or re-tapping the tab).
        if (document.getElementById('tabPanelNovelties')?.classList.contains('active') && typeof renderNoveltiesPage === 'function') {
          renderNoveltiesPage();
        }
        if (document.getElementById('tabPanelInventory')?.classList.contains('active') && typeof renderInventoryPage === 'function') {
          renderInventoryPage();
        }
      }, err => {
        console.error('Snapshot listener error:', err);
        setSyncStatus('error');
      });
    } catch(e) {
      console.error('Failed to start snapshot listener:', e);
    }
  }
}

// Loads (and live-subscribes to) a specific date's Ice Cream Run — this is what
// "recall a past day" switches to. offlineFallback is only used for *today* when
// Firestore is unreachable (the local backup is a single most-recent-day cache,
// not a full history, same limitation as before this feature existed).
// Brand-new day, nothing saved for it yet — start from the store's persistent
// flavor list/targets (set by a manager on a previous day) instead of blank.
// Only for *today*; a past date with no doc genuinely had no run, so it stays
// empty. Only kicks in when the doc doesn't exist AT ALL — a doc that exists
// with an empty activeFlavors[] means a manager genuinely cleared today's list,
// which must be left alone (that's a manual action, not a missing default).
function _seedTodayRunData(runData, date) {
  if (runData || date !== todayStr() || !_storeCurrentFlavorList.length) return runData;
  return { activeFlavors: _storeCurrentFlavorList.map(f => {
    const entry = { name: f.name, target: f.target || 0, dipping: 0, holding: 0 };
    if (f.cabinet != null) entry.cabinet = f.cabinet;
    return entry;
  }) };
}

async function loadRunForDate(date, offlineFallback) {
  _workingRunDate = date;
  if (_unsubscribeRunSnapshot) { _unsubscribeRunSnapshot(); _unsubscribeRunSnapshot = null; }
  let runData = null;
  if (window._firebaseReady) {
    try {
      const snap = await window._getDoc(window.getStoreRunLogRef(date));
      if (snap.exists()) runData = snap.data();
    } catch (e) {
      console.error('Run log load error:', e);
    }
  } else if (offlineFallback && date === todayStr()) {
    runData = offlineFallback;
  }
  runData = _seedTodayRunData(runData, date);
  _applyRunData(runData);
  renderTable();
  if (typeof _renderRunDatePicker === 'function') _renderRunDatePicker();
  if (window._firebaseReady && window._onSnapshot) {
    try {
      _unsubscribeRunSnapshot = window._onSnapshot(window.getStoreRunLogRef(date), snap => {
        if (_saving) return;
        // Same seeding as the initial load above — without this, the listener's
        // own first callback (which fires immediately with whatever the server
        // currently has) would report "doesn't exist" on any day nobody has
        // saved to yet and wipe the just-seeded list back to blank moments
        // after it appeared. This was the actual bug behind the flavor list
        // seeming to reset on sign-out/app-restart/another device — all of
        // those trigger a fresh loadRunForDate(), and on any day still
        // un-touched by anyone, the doc genuinely doesn't exist server-side
        // yet (it's only materialized by the first real save of the day).
        _applyRunData(_seedTodayRunData(snap.exists() ? snap.data() : null, date));
        renderTable();
      }, err => console.error('Run snapshot listener error:', err));
    } catch (e) {
      console.error('Failed to start run snapshot listener:', e);
    }
  }
}

// Lists recent Saved Runs — in-progress (unsubmitted) runs only. Doc IDs are
// already YYYY-MM-DD, so ordering by document id is a cheap, sortable "date
// list"; submitted runs are filtered out client-side (no rules/index needed).
async function listRecentRunDates(max = 60) {
  if (!window._firebaseReady || !window._getDocs || !window._query) return [];
  try {
    const q = window._query(window.getStoreRunLogCollectionRef(), window._orderBy('__name__', 'desc'), window._limit(max));
    const snap = await window._getDocs(q);
    return snap.docs.filter(d => d.data().submitted !== true).map(d => d.id);
  } catch (e) {
    console.error('List run dates error:', e);
    return [];
  }
}

// ── MULTI-STORE OVERVIEW HELPERS ────────────────────────────────────────────

// Returns today's date as YYYY-MM-DD (ISO, locale-stable via en-CA).
function todayStr() {
  return new Date().toLocaleDateString('en-CA');
}

// Store is "active today" if it was updated today OR a run was completed today.
function storeIsActiveToday(store) {
  const today = todayStr();
  if (store.lastRunDate === today) return true;
  if (store.updatedAt) return new Date(store.updatedAt).toLocaleDateString('en-CA') === today;
  return false;
}

// Count flavors currently short (need to make > 0 batches).
function storeShortagesCount(store) {
  return (store.activeFlavors || []).filter(f => toMake(f) > 0).length;
}

// Buckets made today (only if lastRunDate matches today).
function storeProductionToday(store) {
  const today = todayStr();
  const fromEvents = (store.storeEvents || [])
    .filter(ev => ev.type === 'run_completed' && ev.at && new Date(ev.at).toLocaleDateString('en-CA') === today)
    .reduce((s, ev) => s + (ev.buckets || 0), 0);
  if (fromEvents) return fromEvents;
  return store.lastRunDate === today ? (store.lastRunBuckets || 0) : 0;
}

// Human-readable relative time from a Unix timestamp.
function relativeTime(ts) {
  if (!ts) return 'Never';
  const diff  = Date.now() - ts;
  const mins  = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days  = Math.floor(diff / 86400000);
  if (mins < 1)   return 'Just now';
  if (mins < 60)  return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return `${days}d ago`;
}

// ── OPERATIONAL TREND INDICATORS ────────────────────────────────────────────
// Returns a color string for a sync-age timestamp:
//   < 1h  → muted blue  (#5a7a9a) — normal, no concern
//   1–4h  → amber       (#f0a500) — stale, worth noticing
//   > 4h  → red         (#ff8080) — alert, likely offline or disconnected
//   null/undefined → muted blue (safe fallback)
// Pure — no side effects. Used for colorizing sync timestamps in UI.
function _syncAgeColor(ts) {
  if (!ts) return 'var(--c-dim)';
  const ageMs = Date.now() - ts;
  if (ageMs > 4 * 60 * 60 * 1000) return 'var(--c-danger-text)'; // > 4h — alert
  if (ageMs > 1 * 60 * 60 * 1000) return 'var(--c-warn-text)'; // 1–4h — warning
  return 'var(--c-dim)'; // < 1h — normal
}

// Non-corporate accounts only ever see/select the store(s) in their own member doc
// (members/{uid}.stores[]) — corporate accounts see every store in the org.
function _scopedStores(allStores) {
  if (userHasRole(ROLES.CORPORATE_ADMIN)) return allStores;
  const allowed = new Set(window._userStores || []);
  return allStores.filter(s => allowed.has(s.id));
}

// The currently-selected store is cached per DEVICE (localStorage car_store_id),
// completely independent of which account is signed in — so on a shared device,
// signing out of one store's login and into a different one (e.g. Anderson Mill's
// credentials on a laptop last used for Tester Store) would silently keep showing
// whatever store was cached, since nothing previously re-checked it belonged to
// the account that just signed in. Call this right after loadCurrentUserRole()
// resolves (window._USER_ROLE/_userStores are current at that point) — from both
// signInManager() (auth.js) and the session-restore path (index.html's
// onAuthStateChanged), so it's covered whether this is a fresh sign-in or a
// persisted session picking back up.
function _reconcileStoreForSignedInUser() {
  if (userHasRole(ROLES.CORPORATE_ADMIN)) return; // any store is valid for corporate — keep whatever's cached
  const current = window.getCurrentStoreId();
  const allowed = window._userStores || [];
  if (current && allowed.includes(current)) return; // still valid for this account
  if (allowed.length === 1) {
    window.setStoreId(allowed[0]); // exactly one option for this account — just use it, no picker needed
  } else {
    window.setStoreId(undefined); // 0 or 2+ options — clear the stale pick and let the store picker decide
  }
}

// Re-derives the header's store-name text from a real Firestore label instead
// of the stale single-key car_store_label cache. car_store_label is a global
// (not per-store) cache — it only ever reflects whichever store last had its
// real label explicitly passed to _storeDisplayLabel(), so on a shared device
// where _reconcileStoreForSignedInUser() just switched the active store out
// from under a stale cached pick (e.g. this account's own store, after the
// device was last used signed into a DIFFERENT store), the header kept
// showing the previous store's name — the underlying store id was already
// correct, only the label display was stuck. bootstrap() (js/app-core.js)
// already re-derives the label this way for its own cold-start path via
// loadOrgStores(), but that fix lived ONLY there — a live interactive sign-in
// (signInManager(), js/auth.js) and the ordinary onAuthStateChanged session-
// restore path (index.html) never called it, so the header could stay wrong
// for the rest of the session. Call this right after every
// _reconcileStoreForSignedInUser() call (all three sites) so the header is
// authoritative regardless of which path resolved the store.
//
// A confirmed-loaded store with a genuinely blank/missing `label` field
// (found live 2026-09-13 — a store doc created without one) used to fall
// through to _storeDisplayLabel()'s "no freshLabel" branch, which prefers
// whatever's cached over a fresh id — so it kept showing a PREVIOUS store's
// name indefinitely, never self-healing, since there was never a real label
// to overwrite it with. Once the store is confirmed to exist, pass a
// title-cased fallback of its id as the "fresh" value instead of leaving it
// blank — wrong-but-plausible (e.g. "Anderson-Mill") beats confidently
// showing a DIFFERENT store's real name. Safe/no-op if no store is resolved
// yet, and best-effort if offline/permission-denied — on failure the header
// just keeps whatever it already had, same as before.
async function _refreshHeaderForCurrentStore() {
  const id = window.getCurrentStoreId();
  if (!id) return;
  try {
    await loadOrgStores();
    const store = findStoreById(id);
    if (store) _storeDisplayLabel(id, store.label || _titleCaseSlug(id));
  } catch (e) {
    console.error('Header store-label refresh error:', e);
  }
  _updateHeaderSub();
}

// CORPORATE_ADMIN lists the whole stores collection (firestore.rules: `allow
// list` is CORPORATE_ADMIN-only — see the comment on `match /stores/{storeId}`
// for why a collection-wide list can't be scoped per-account the way single-
// doc reads can). A STORE_MANAGER instead fetches its own stores[] one doc at
// a time via `get()`, which canAccessStore() already secures correctly; a
// missing/deleted store id is silently skipped (Promise.all + filter) rather
// than failing the whole load.
async function loadOrgStores() {
  if (!window._firebaseReady || !window._getDocs) return [];
  try {
    let stores;
    if (userHasRole(ROLES.CORPORATE_ADMIN)) {
      const coll = window.getOrgStoresCollectionRef();
      const snap = await window._getDocs(coll);
      window._orgHasAnyStores = snap.docs.length > 0; // distinguishes "brand new org" from "just not assigned to one yet"
      stores = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      _promoteStoreOnlyFlavors(stores); // fire-and-forget; see its comment
    } else {
      const ids = window._userStores || [];
      const docs = await Promise.all(ids.map(id => window._getDoc(getStoreDocRef(window.getCurrentOrgId(), id))));
      stores = docs.filter(d => d.exists()).map(d => ({ id: d.id, ...d.data() }));
      // A STORE_MANAGER can't list the collection, so it has no way to learn
      // whether the org has OTHER stores it just isn't assigned to — only
      // CORPORATE_ADMIN ever needs that distinction (showOrgSetupForm()'s
      // "brand new org" bootstrap), so leave it alone here rather than
      // guessing from this account's own scoped result.
    }
    const scoped = _scopedStores(stores);
    window.setOrgStores(scoped);
    return scoped;
  } catch (e) {
    console.error('Org store load error:', e);
    return [];
  }
}

async function showStorePicker(skipWelcomeBack = false) {
  const list = document.getElementById('storeList');
  list.innerHTML = '';
  document.getElementById('storeOverlay').classList.add('open');

  // Welcome-back: if returning to a known store, confirm before showing full list
  const savedId = window.getCurrentStoreId();
  const savedLabel = savedId ? _storeDisplayLabel(savedId) : null;
  if (!skipWelcomeBack && savedId && savedLabel) {
    _renderWelcomeBack(list, savedId, savedLabel);
    return;
  }

  // Close button — shown whenever a store is already selected (switching, not first pick)
  const _existingClose = document.getElementById('storeOverlayClose');
  if (_existingClose) _existingClose.remove();
  if (savedId) {
    const closeBtn = document.createElement('button');
    closeBtn.id = 'storeOverlayClose';
    closeBtn.textContent = '× Not now';
    closeBtn.title = 'Close store picker';
    closeBtn.style.cssText = 'position:absolute;top:16px;right:16px;background:none;border:none;color:var(--c-muted);font-size:14px;cursor:pointer;padding:8px 12px;border-radius:6px;font-family:var(--f-body);touch-action:manipulation;-webkit-tap-highlight-color:transparent;';
    closeBtn.onclick = () => { document.getElementById('storeOverlay').classList.remove('open'); };
    document.getElementById('storeOverlay').appendChild(closeBtn);
  }

  let stores = window.getOrgStores();
  if (!stores.length) {
    const loadingEl = document.createElement('div');
    loadingEl.style.cssText = 'text-align:center;color:var(--c-muted);font-size:14px;font-family:var(--f-body);padding:20px 0;';
    loadingEl.textContent = '⏳ Loading stores…';
    list.appendChild(loadingEl);
    stores = await loadOrgStores();
    list.innerHTML = '';
  }

  if (!stores.length) {
    if (!window._orgHasAnyStores) {
      // Genuinely brand-new org — bootstrap the first store (creator becomes CORPORATE_ADMIN).
      showOrgSetupForm(list);
    } else {
      // Org has stores, but this account isn't assigned to any of them yet.
      const p = document.createElement('p');
      p.style.cssText = 'color:var(--c-accent-text);font-size:13px;line-height:1.6;text-align:center;margin-bottom:20px;';
      p.textContent = "This account isn't assigned to any store yet. Ask your manager or corporate admin to grant access.";
      list.appendChild(p);
      const signOutBtn = document.createElement('button');
      signOutBtn.className = 'store-btn';
      signOutBtn.style.cssText = 'text-align:center;';
      signOutBtn.textContent = 'Sign In as a Different Account';
      signOutBtn.onclick = () => signOutUser();
      list.appendChild(signOutBtn);
    }
  } else {
    stores.forEach(store => {
      const btn = document.createElement('button');
      btn.className = 'store-btn';
      btn.textContent = _storeLabelFor(store);
      btn.onclick = () => selectStore(store.id);
      list.appendChild(btn);
    });
  }
}

function _renderWelcomeBack(list, savedId, savedLabel) {
  list.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'text-align:center;padding:8px 0;';

  const greeting = document.createElement('div');
  greeting.style.cssText = 'font-size:11px;color:var(--c-accent-text);font-family:var(--f-body);letter-spacing:0.1em;text-transform:uppercase;margin-bottom:10px;';
  greeting.textContent = 'Welcome back';
  wrap.appendChild(greeting);

  const storeName = document.createElement('div');
  storeName.style.cssText = 'font-size:24px;font-weight:700;color:var(--c-text);margin-bottom:28px;font-family:var(--f-display);font-size:32px;font-weight:400;letter-spacing:0.02em;';
  storeName.textContent = savedLabel;
  wrap.appendChild(storeName);

  const continueBtn = document.createElement('button');
  continueBtn.className = 'store-btn';
  continueBtn.style.cssText = 'text-align:center;background:var(--c-ok-bg);border-color:var(--c-line-accent);font-size:17px;padding:20px 24px;letter-spacing:0.04em;';
  continueBtn.textContent = 'Continue →';
  continueBtn.onclick = () => selectStore(savedId);
  wrap.appendChild(continueBtn);

  const switchBtn = document.createElement('button');
  switchBtn.style.cssText = 'margin-top:14px;display:block;width:100%;padding:12px;background:transparent;border:none;color:var(--c-muted);font-family:var(--f-body);font-size:13px;cursor:pointer;touch-action:manipulation;letter-spacing:0.04em;';
  switchBtn.textContent = 'Switch Store';
  switchBtn.onclick = () => showStorePicker(true);
  wrap.appendChild(switchBtn);

  list.appendChild(wrap);
}

// ── STORE FORM (shared helper) ──────────────────────────────────────────────
// Builds a store name/ID form inside `containerEl`.
// opts.submitLabel — button text (default '✓ Create Store')
// opts.onSuccess(storeId, storeLabel) — called after createOrgAndStore() resolves
// Returns { nameInput } so callers can auto-focus if needed.
function renderStoreForm(containerEl, opts) {
  const { submitLabel = '✓ Create Store', onSuccess, showRegion = false } = opts || {};
  const INPUT_STYLE = 'width:100%;padding:14px 12px;border-radius:10px;border:1.5px solid var(--c-line-accent);background:var(--c-bg);color:var(--c-text);font-family:var(--f-body);font-size:14px;';

  function toSlug(s) {
    return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  const wrap = document.createElement('div');
  wrap.style.cssText = 'width:100%;display:flex;flex-direction:column;gap:10px;';

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.placeholder = 'Store name (e.g. Boardman)';
  nameInput.style.cssText = INPUT_STYLE;
  wrap.appendChild(nameInput);

  const idInput = document.createElement('input');
  idInput.type = 'text';
  idInput.placeholder = 'Store ID (e.g. boardman)';
  idInput.style.cssText = INPUT_STYLE;
  wrap.appendChild(idInput);

  const hint = document.createElement('p');
  hint.style.cssText = 'font-size:11px;color:var(--c-muted);font-family:var(--f-body);margin-top:-4px;';
  hint.textContent = 'Store ID: lowercase, numbers, hyphens only. Auto-filled from store name.';
  wrap.appendChild(hint);

  // Region — optional, skipped for the very-first-store onboarding form (showRegion
  // defaults false there) since a brand-new org has nothing to group yet. A <datalist>
  // of every region already in use elsewhere in the org offers autocomplete without
  // forcing a fixed list — regions are just a free-text tag on the store doc.
  let regionInput = null;
  if (showRegion) {
    regionInput = document.createElement('input');
    regionInput.type = 'text';
    regionInput.placeholder = 'Region (optional, e.g. Pacific Northwest)';
    regionInput.style.cssText = INPUT_STYLE;
    regionInput.setAttribute('list', 'storeRegionOptions');
    _ensureRegionDatalist();
    wrap.appendChild(regionInput);
  }

  const errEl = document.createElement('div');
  errEl.style.cssText = 'color:var(--c-red-text);font-size:12px;min-height:18px;font-family:var(--f-body);';
  wrap.appendChild(errEl);

  const submitBtn = document.createElement('button');
  submitBtn.className = 'store-btn';
  submitBtn.style.cssText = 'background:var(--c-red);border-color:var(--c-red);color:#ffffff;text-align:center;';
  submitBtn.textContent = submitLabel;
  wrap.appendChild(submitBtn);

  nameInput.addEventListener('input', () => { idInput.value = toSlug(nameInput.value); });

  submitBtn.addEventListener('click', async () => {
    const storeLabel = nameInput.value.trim();
    const storeId    = idInput.value.trim();
    const region     = regionInput ? regionInput.value.trim() : '';
    errEl.textContent = '';

    if (!storeLabel) { errEl.textContent = 'Store name is required.'; return; }
    if (!storeId)    { errEl.textContent = 'Store ID is required.'; return; }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(storeId)) {
      errEl.textContent = 'Store ID must start with a letter or number, and use only lowercase letters, numbers, and hyphens.';
      return;
    }
    if (!navigator.onLine) { errEl.textContent = 'You must be online to create a store.'; return; }
    if (!window._auth || !window._auth.currentUser) { errEl.textContent = 'You must be signed in.'; return; }

    submitBtn.textContent = 'Creating…';
    submitBtn.disabled = true;
    try {
      await createOrgAndStore(storeLabel, storeId, region);
      if (onSuccess) onSuccess(storeId, storeLabel);
    } catch (e) {
      console.error('Store creation error:', e);
      errEl.textContent = 'Error: ' + (e.message || e.code || 'Could not create store. Check your connection.');
      submitBtn.textContent = submitLabel;
      submitBtn.disabled = false;
    }
  });

  containerEl.appendChild(wrap);
  return { nameInput };
}

// ── ORG ONBOARDING ─────────────────────────────────────────────────────────
// Renders an inline "create first store" form inside the store picker overlay.
// Only shown when: org has no stores AND a manager is signed in.
function showOrgSetupForm(listEl) {
  const overlaySubtitle = document.querySelector('#storeOverlay > p');
  if (overlaySubtitle) overlaySubtitle.textContent = 'Set up your organization to get started.';

  const orgId = window.getCurrentOrgId();

  const info = document.createElement('p');
  info.style.cssText = 'font-size:13px;color:var(--c-accent-text);line-height:1.5;text-align:center;font-family:var(--f-body);';
  info.innerHTML = `No stores found for <strong style="color:var(--c-text);">${_getOrgDisplayName()}</strong>.<br>Create your first store to get started.`;
  listEl.appendChild(info);

  const { nameInput } = renderStoreForm(listEl, {
    onSuccess: (storeId) => selectStore(storeId)
  });
  setTimeout(() => nameInput.focus(), 100);
}

// ── ADD STORE (dashboard panel) ─────────────────────────────────────────────
// Renders an "Add Another Store" section inside the corporate dashboard.
// Only shown to CORPORATE_ADMIN. Reuses renderStoreForm() — no duplicate logic.
function renderAddStoreSection(content) {
  const section = document.createElement('div');
  section.style.cssText = 'border-top:1px solid var(--c-line);margin-top:16px;padding-top:20px;display:grid;gap:12px;';

  const heading = document.createElement('div');
  heading.style.cssText = 'font-size:15px;color:var(--c-text);font-weight:700;';
  heading.textContent = 'Add Another Store';
  section.appendChild(heading);

  const subtext = document.createElement('p');
  subtext.style.cssText = 'font-size:12px;color:var(--c-accent-text);';
  subtext.textContent = `Adding to: ${_getOrgDisplayName()}`;
  section.appendChild(subtext);

  const successEl = document.createElement('div');
  successEl.style.cssText = 'display:none;color:var(--c-ok-text);font-size:13px;font-family:var(--f-body);';
  section.appendChild(successEl);

  const formWrap = document.createElement('div');
  section.appendChild(formWrap);

  content.appendChild(section);

  renderStoreForm(formWrap, {
    submitLabel: '+ Add Store',
    showRegion: true,
    onSuccess: (storeId, storeLabel) => {
      // Show success banner, hide form, then re-render dashboard with updated store count
      successEl.textContent = `✓ "${storeLabel}" added. Refreshing…`;
      successEl.style.display = '';
      formWrap.style.display = 'none';
      setTimeout(() => showCorporateDashboard(), 1500);
    }
  });
}

async function createOrgAndStore(storeLabel, storeId, region = '') {
  const orgId = window.getCurrentOrgId();
  const user  = window._auth.currentUser;
  const now   = Date.now();

  const orgRef   = window.getOrgDocRef();
  const orgSnap  = await window._getDoc(orgRef);
  const orgExists = orgSnap.exists();

  const storeRef  = window._doc(window._db, 'organizations', orgId, 'stores', storeId);
  const storeSnap = await window._getDoc(storeRef);
  if (storeSnap.exists()) {
    throw new Error('A store with that ID already exists. Choose a different Store ID.');
  }

  // 1. Assign the creator as CORPORATE_ADMIN for this org — merged into whatever
  // stores[] they may already have. This function also runs for "Add Another
  // Store" on an org the admin is already a member of; overwriting stores[]
  // outright (as this used to) would silently drop every other store they
  // already had (harmless for CORPORATE_ADMIN's own access, since role-based
  // scoping bypasses stores[] for that role, but still wrong data to leave
  // sitting in Firestore).
  //
  // Written FIRST, before the org/store docs: firestore.rules only lets a
  // brand-new org's creator self-grant CORPORATE_ADMIN while the org doc
  // doesn't exist yet, and the org/store doc rules below require this member
  // doc to already exist (isOrgMember()/canAccessStore()) — so for a genuinely
  // new org, this write has to land before either of the other two.
  const memberRef      = window.getOrgMemberRef(user.uid);
  const memberSnap     = await window._getDoc(memberRef);
  const existingStores = memberSnap.exists() ? (memberSnap.data().stores || []) : [];
  await window._setDoc(memberRef, {
    uid: user.uid, email: user.email || '', role: ROLES.CORPORATE_ADMIN,
    stores: [...new Set([...existingStores, storeId])], createdAt: now
  }, { merge: true });

  // 2. Create org doc if it doesn't already exist (preserve any existing data)
  if (!orgExists) {
    await window._setDoc(orgRef, { name: orgId, createdAt: now, createdBy: user.uid });
  }

  // 3. Create the store document
  const storePayload = { id: storeId, label: storeLabel, createdAt: now, createdBy: user.uid };
  if (region) storePayload.region = region;
  await window._setDoc(storeRef, storePayload);

  // 4. Update local role state immediately so UI reflects CORPORATE_ADMIN
  window._USER_ROLE = ROLES.CORPORATE_ADMIN;
  localStorage.setItem('car_user_role', ROLES.CORPORATE_ADMIN);
  updateUserRoleDisplay();
  updateAuthButton();
  updateRoleUIVisibility();

  // 5. Add store to in-memory list so selectStore() can find it without a reload
  window.setOrgStores([...window.getOrgStores(), storePayload]);

  // 6. Log the event
  await window.logOrgEvent('org_initialized', { orgId, storeId, storeLabel });

  // 7. Signal init() to show setup guidance after store loads
  localStorage.setItem('car_just_created', '1');
}

async function awaitLoadOrgMetaAndShowStorePicker() {
  await loadOrgMetadata();
  await showStorePicker();
}

function findStoreById(id) {
  if (!id) return null;
  return window.getOrgStores().find(s => s.id === id);
}

function selectStore(id) {
  window.setStoreId(id);
  document.getElementById('storeOverlay').classList.remove('open');
  // The manager PIN is per-store — being unlocked at the previous store must not
  // carry over to this one. Bounce back to the Run tab so we're not left showing
  // a manager-gated tab's stale content for a store we're no longer unlocked at.
  if (typeof lockManager === 'function') lockManager();
  if (typeof switchTab === 'function') switchTab('Run');
  const store = findStoreById(id);
  if (store) {
    window.logOrgEvent('store_selected', { storeId: id, label: _storeLabelFor(store) });
  }
  // _refreshHeaderForCurrentStore() (not the older, plain _updateHeaderSub()
  // this used to call) — a CORPORATE_ADMIN switching stores via the Admin
  // tab's picker (js/settings.js) reported the header not updating to match;
  // _updateHeaderSub() alone falls back to whatever's cached whenever the
  // freshly-picked store's own label is blank (the same class of bug already
  // fixed for sign-in), and this was the one remaining call site missing
  // that fix. Not awaited — init() below doesn't need to wait on it.
  _refreshHeaderForCurrentStore();
  init();
}

