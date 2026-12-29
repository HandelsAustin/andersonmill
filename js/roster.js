// Master flavor roster, roster CRUD, add-flavor modal/picker, cabinet-sort prefs.
// Extracted from index.html — no logic changes.

let _orgCustomFlavors = []; // [{name, category, type}] — corporate-added, shared across every store in the org; populated by loadOrgMetadata() in store-org.js
let _orgFlavorEdits = {}; // { [name]: {category?, type?} } — corporate code/type edits to any existing flavor, org-wide
let _orgFlavorRemovals = []; // [name, ...] — corporate permanent removals, org-wide (distinct from a store's own removedNames)
// Master novelty list (see js/novelties.js "Master novelty list") — declared here,
// not in novelties.js, because loadOrgMetadata() can assign them before
// novelties.js (a later deferred script) has run.
let _orgCustomNovelties = [];  // [{category, name}] — corporate-added novelties, org-wide
let _orgNoveltyRemovals = [];  // ["Category::Name", ...] — corporate removals, org-wide

const MASTER_ROSTER = [
  {category:"90301", name:"Banana (BAN)", type:"TD"},
  {category:"90302", name:"Banana Cream Pie (BCP)", type:"TD"},
  {category:"90300", name:"Bananas Foster (BF)", type:"WO"},
  {category:"701", name:"Birthday Cake (BDAY)", type:""},
  {category:"600", name:"Black Cherry (BC)", type:""},
  {category:"603", name:"Black Raspberry (BR)", type:""},
  {category:"604", name:"Black Raspberry Chunk (BRC)", type:""},
  {category:"SH83000", name:"Black Raspberry Sherbet (BRS)", type:"WO"},
  {category:"1850", name:"Black Walnut (BW)", type:"WO"},
  {category:"82300", name:"Blue Monster (BMON)", type:"WO"},
  {category:"82350", name:"Blue Moon (BM)", type:"WO"},
  {category:"TDICE81800", name:"Blue Moon Ice (BMI)", type:"WO"},
  {category:"802", name:"Blueberry Cheesecake Chunk (BBCHZ)", type:""},
  {category:"105", name:"Blueberry Cobbler (BBCOB)", type:""},
  {category:"201", name:"Brownie Dough (BD)", type:""},
  {category:"90500", name:"Buckeye (BE)", type:"TD"},
  {category:"121", name:"Butter Pecan (BP)", type:""},
  {category:"103", name:"Butterscotch Ripple (BSR)", type:""},
  {category:"700", name:"Cake Batter (CB)", type:""},
  {category:"1301", name:"Caramel Apple (CAP)", type:""},
  {category:"903", name:"Caramel Latte (CL)", type:""},
  {category:"901", name:"Caramel Pretzel Crunch (CPC)", type:""},
  {category:"93003", name:"Carrot Cake (CARROT)", type:"TD"},
  {category:"800", name:"Cheesecake Made with Oreo® (OREOCHZ)", type:""},
  {category:"806", name:"Cheesecake with Biscoff® (BCHZ)", type:""},
  {category:"92800", name:"Cherry Cordial (CORD)", type:"TD"},
  {category:"601", name:"Cherry Magnolia (CMAG)", type:""},
  {category:"111", name:"Cherry Vanilla (CV)", type:""},
  {category:"805", name:"Choc. Chocolate Chip Cheesecake Chunk (CCCHZ)", type:""},
  {category:"214", name:"Chocoholic Chunk (CK)", type:""},
  {category:"215", name:"Chocoholic Peanut Butter Ripple (CKPBR)", type:""},
  {category:"205", name:"Chocolate (C)", type:""},
  {category:"202", name:"Chocolate Almond (CA)", type:""},
  {category:"ND00004", name:"Chocolate Almond Milk Ice Cream (CAMILK)", type:"TD"},
  {category:"218", name:"Chocolate Cake Batter (CCB)", type:""},
  {category:"113", name:"Chocolate Chip (CHOC CHIP)", type:""},
  {category:"108", name:"Chocolate Chip Cookie Dough (CD)", type:""},
  {category:"92100", name:"Chocolate Covered Strawberry (CCS)", type:"TD"},
  {category:"212", name:"Chocolate Made with Oreo® (CHOC OREO)", type:""},
  {category:"200", name:"Chocolate Malt with Caramel (CMC)", type:""},
  {category:"209", name:"Chocolate Marshmallow (CM)", type:""},
  {category:"213", name:"Chocolate Ooohh...Dough! (CHOC OD)", type:""},
  {category:"301", name:"Chocolate Orange (CO)", type:"WO"},
  {category:"211", name:"Chocolate Peanut Butter Brownie (CPBB)", type:""},
  {category:"ND00003", name:"Chocolate Peanut Butter Brownie - Non Dairy (CPBBND)", type:""},
  {category:"207", name:"Chocolate Pecan (CP)", type:""},
  {category:"217", name:"Chocolate Raspberry Truffle (CRT)", type:""},
  {category:"82400", name:"Cinnamon Graham Cracker (CGC)", type:"WO"},
  {category:"92900", name:"Cinnamon Pecan (CNP)", type:"WO"},
  {category:"702", name:"Cinnamon Roll (CR)", type:"WO"},
  {category:"91003", name:"Coconut Almond Fudge Ripple (CAFR)", type:"TD"},
  {category:"91001", name:"Coconut Caramel Delight (CCD)", type:"TD"},
  {category:"91000", name:"Coconut Cream Pie (CCP)", type:"TD"},
  {category:"ND00002", name:"Coconut Milk Ice Cream (COMILK)", type:""},
  {category:"91004", name:"Coconut Pineapple (CPINE)", type:"TD"},
  {category:"122", name:"Coffee (COF)", type:""},
  {category:"123", name:"Coffee Chocolate Chip (CCC)", type:""},
  {category:"ND00001", name:"Coffee Truffle - Non Dairy (CT)", type:""},
  {category:"124", name:"Coffee with Heath (COF w/ H)", type:""},
  {category:"219", name:"Confetti Brownie Batter (CBB)", type:""},
  {category:"81900", name:"Cotton Candy (CC)", type:"WO"},
  {category:"1300", name:"Deep Dish Apple Pie (DDAP)", type:""},
  {category:"900", name:"Dulce De Leche (DULCE)", type:""},
  {category:"1700", name:"Egg Nog (EGG)", type:"WO"},
  {category:"90303", name:"Elvis (ELVIS)", type:"TD"},
  {category:"204", name:"French Silk Pie (FSP)", type:""},
  {category:"82850", name:"Frosted Animal Cookie (FAC)", type:"WO"},
  {category:"106", name:"Fudge Ripple (FR)", type:""},
  {category:"107", name:"Fudge Ripple Brownie (FRB)", type:""},
  {category:"83200", name:"Gingerbread Cookie (GBC)", type:"WO"},
  {category:"1102", name:"Graham Canyon (GC)", type:""},
  {category:"1100", name:"Graham Central Station (GCS)", type:""},
  {category:"602", name:"Grape (G)", type:""},
  {category:"94100", name:"Green Monster (GMON)", type:"WO"},
  {category:"300", name:"Green Tea (GT)", type:"WO"},
  {category:"206", name:"Heavenly Hash (HH)", type:""},
  {category:"83100", name:"Horchata (HOR)", type:"WO"},
  {category:"82500", name:"Key Lime Pie (KLP)", type:"WO"},
  {category:"82800", name:"Knot Your Average Dough (KYAD)", type:"WO"},
  {category:"82600", name:"Lemon Bar (LB)", type:"WO"},
  {category:"TDICE82200", name:"Lemon Ice (LEM ICE)", type:"WO"},
  {category:"82601", name:"Lemon Meringue Pie (LMP)", type:"WO"},
  {category:"SH83100", name:"Lime Sherbet (LS)", type:"WO"},
  {category:"SO82200", name:"Mango Sorbet (MANGO SOR)", type:"TD"},
  {category:"91002", name:"Meri's Joy (MJ)", type:"TD"},
  {category:"216", name:"Midnight Madness (MM)", type:""},
  {category:"407", name:"Mint Chocolate Chip (MCC)", type:""},
  {category:"405", name:"Mint Made with Oreo® (MO)", type:""},
  {category:"SO82400", name:"Mixed Berry Sorbet (MB SOR)", type:"TD"},
  {category:"125", name:"Mocha Almond Fudge Ripple (MAFR)", type:""},
  {category:"90304", name:"Monkey Business (MB)", type:"TD"},
  {category:"126", name:"Mud Pie (MP)", type:""},
  {category:"801", name:"New York Style Cheesecake (NYC)", type:""},
  {category:"1503", name:"NSA Banana Fudge", type:""},
  {category:"1502", name:"NSA Butter Pecan", type:""},
  {category:"1501", name:"NSA Chocolate Ripple", type:""},
  {category:"1600", name:"NSA Coffee", type:""},
  {category:"1601", name:"NSA Coffee Chocolate Ripple", type:""},
  {category:"1504", name:"NSA Strawberry Banana", type:""},
  {category:"1500", name:"NSA Vanilla", type:""},
  {category:"110", name:"Ooohh...Dough! (OD)", type:""},
  {category:"93001", name:"Orange Dream Cream (ODC)", type:"TD"},
  {category:"92750", name:"Orange Pineapple (OP)", type:"TD"},
  {category:"93000", name:"Orange Sherbet (OS)", type:"TD"},
  {category:"93200", name:"Peach (PEACH)", type:"TD"},
  {category:"90501", name:"Peanut Butter (PB)", type:"TD"},
  {category:"90503", name:"Peanut Butter and Jelly (PBJ)", type:"TD"},
  {category:"203", name:"Peanut Butter Parfait (PBP)", type:""},
  {category:"403", name:"Peppermint Bark (PBARK)", type:""},
  {category:"402", name:"Peppermint Stick (PS)", type:""},
  {category:"SH83200", name:"Pineapple Sherbet (PINE SH)", type:"WO"},
  {category:"92700", name:"Pineapple Upside Down Cake (PUDC)", type:"TD"},
  {category:"SH82800", name:"Pink Champagne Sherbet (PC)", type:"WO"},
  {category:"82700", name:"Pink Lemonade (PL)", type:"WO"},
  {category:"401", name:"Pistachio (PIST)", type:""},
  {category:"SO82500", name:"Pomegranate Sorbet (POM SOR)", type:"TD"},
  {category:"102", name:"Praline Pecan (PP)", type:""},
  {category:"1403", name:"Pumpkin Cheesecake Chunk (PCHZ)", type:""},
  {category:"1402", name:"Pumpkin Pecan (PPEC)", type:""},
  {category:"1400", name:"Pumpkin Pie (PPIE)", type:""},
  {category:"1401", name:"Pumpkin Ripple (PR)", type:""},
  {category:"804", name:"Raspberry Cheesecake Chunk (RCHZ)", type:""},
  {category:"SH82901", name:"Raspberry Dream Cream (RDC)", type:"TD"},
  {category:"82875", name:"Raspberry Sheet Cake (RSC)", type:"WO"},
  {category:"SH82900", name:"Red Raspberry Sherbet (RS)", type:"WO"},
  {category:"127", name:"Rocky Mocha Blast (RMB)", type:"WO"},
  {category:"210", name:"Rocky Road (RR)", type:""},
  {category:"1101", name:"S'Mores (S'M)", type:""},
  {category:"902", name:"Salty Caramel Truffle (SCT)", type:""},
  {category:"208", name:"Snappy Turtle (ST)", type:""},
  {category:"1800", name:"Snickerdoodle (SD)", type:"WO"},
  {category:"90502", name:"Snix (SNIX)", type:"TD"},
  {category:"100", name:"Soft Vanilla (VAN)", type:""},
  {category:"TDICE82300", name:"Sour Green Apple Ice (SGA ICE)", type:"WO"},
  {category:"81200", name:"Spouse Like A House (SLAH)", type:"WO"},
  {category:"90504", name:"Sticky Fingers (SF)", type:"TD"},
  {category:"92000", name:"Strawberry (STRAW)", type:"TD"},
  {category:"803", name:"Strawberry Cheesecake Chunk (SCHZ)", type:""},
  {category:"SO82300", name:"Strawberry Sorbet (STRAW SOR)", type:"TD"},
  {category:"2000", name:"Taro (T)", type:"WO"},
  {category:"94200", name:"Tiger Stripes (TS)", type:""},
  {category:"104", name:"Tin Lizzy (TL)", type:""},
  {category:"400", name:"Toasted Almond (TA)", type:"WO"},
  {category:"112", name:"Twixter (TWIX)", type:""},
  {category:"101", name:"Vanilla (VAN)", type:""},
  {category:"114", name:"Vanilla Caramel Brownie (VCB)", type:""},
  {category:"115", name:"Vanilla Caramel Truffle (VCT)", type:""},
  {category:"109", name:"Vanilla Made with Oreo® (OREO)", type:""},
  {category:"119", name:"Vanilla Peanut Butter Chip (VPBC)", type:""},
  {category:"118", name:"Vanilla Peanut Butter Ripple (VPBR)", type:""},
  {category:"SO82600", name:"Vanilla Pineapple Sorbet (VP SOR)", type:"TD"},
  {category:"116", name:"Vanilla Raspberry Chip (VRC)", type:""},
  {category:"117", name:"Vanilla Turtle (VT)", type:""},
  {category:"120", name:"Vanilla with Reese's Peanut Butter Cup® (VRPBC)", type:""},
  {category:"TDICE82100", name:"Watermelon Ice (WM ICE)", type:"WO"},
];

// ── STATE ──────────────────────────────────────────────────────────────────
function categorySort(cat) {
  const s = String(cat || '');
  const n = Number(s);
  if (!isNaN(n) && s.trim() !== '') return n;
  // prefix letters → push after numerics by adding a large base
  return 1e9 + s.charCodeAt(0) * 1e6 + (parseInt(s.replace(/\D/g,'')) || 0);
}

// ── PERSISTENCE ────────────────────────────────────────────────────────────
function toMake(f) {
  return Math.max(0, (parseInt(f.target) || 0) - Math.round((Number(f.dipping) || 0) - 0.1) - (parseInt(f.holding) || 0));
}

function typeColor(type) {
  if (type === 'TD') return 'var(--c-td)';
  if (type === 'WO') return 'var(--c-wo)';
  return 'var(--c-regular)';
}

function flavorClass(f) {
  const t = (f.type || '').toUpperCase();
  if (t === 'WO') return 'flavor-wo';
  if (t === 'TD') return 'flavor-td';
  return 'flavor-regular';
}

// Sort: alphabetical normally; by category number in run mode
function getSorted(list) {
  return [...list].sort((a, b) => {
    if (runMode) return categorySort(a.category) - categorySort(b.category);
    return (a.name || '').toLowerCase().localeCompare((b.name || '').toLowerCase());
  });
}

// ── DROPDOWNS ──────────────────────────────────────────────────────────────
// Shared 0–10 Target dropdown — used by the Ice Cream Run flavor table.
// (Novelties switched its Target column to a free-typed number for every
// category except Hurricane Toppings, which has none — see js/novelties.js.)
const TARGET_OPTIONS = [
  {label:'—',value:0},{label:'1',value:1},{label:'2',value:2},{label:'3',value:3},
  {label:'4',value:4},{label:'5',value:5},{label:'6',value:6},{label:'7',value:7},
  {label:'8',value:8},{label:'9',value:9},{label:'10',value:10},
];
const DIPPING_OPTIONS = [
  {label:'—', value:0},
  {label:'¼ Bucket', value:0.25},
  {label:'½ Bucket', value:0.5},
  {label:'¾ Bucket', value:0.75},
  {label:'Full Bucket', value:1},
];
const HOLDING_OPTIONS = [
  {label:'—',value:0},{label:'1',value:1},{label:'2',value:2},{label:'3',value:3},
  {label:'4',value:4},{label:'5',value:5},{label:'6',value:6},{label:'7',value:7},
  {label:'8',value:8},{label:'9',value:9},{label:'10',value:10},
];
function makeSelect(options, currentVal, fn) {
  const sel = document.createElement('select');
  options.forEach(opt => {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    if (Number(currentVal) === opt.value) o.selected = true;
    sel.appendChild(o);
  });
  sel.onchange = e => fn(Number(e.target.value));
  return sel;
}

// Shared −/value/+ quantity stepper with tap-to-type and rapid-fire long-press —
// used by the Run tab's Holding column and the Novelties tab's On Hand column.
// onChange fires once per commit (button release or tap-to-type blur/Enter),
// not on every intermediate tick, so callers can save/re-render just once.
function buildQuantityStepper({ value, max = 99, onChange }) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';

  const btnStyle = 'width:44px;height:44px;font-size:20px;font-weight:700;background:var(--c-deep-1);border:1.5px solid var(--c-line);border-radius:6px;color:var(--c-text-soft);cursor:pointer;touch-action:manipulation;line-height:1;padding:0;-webkit-tap-highlight-color:transparent;';

  const minusBtn = document.createElement('button');
  minusBtn.textContent = '−';
  minusBtn.style.cssText = btnStyle;

  const val = document.createElement('span');
  let current = Math.max(0, parseInt(value) || 0);
  val.textContent = current;
  val.style.cssText = 'min-width:28px;text-align:center;font-size:15px;font-weight:600;color:var(--c-text);cursor:pointer;user-select:none;';
  val.title = 'Tap to enter value';

  const plusBtn = document.createElement('button');
  plusBtn.textContent = '+';
  plusBtn.style.cssText = btnStyle;

  // Rapid-fire long-press: increments immediately on press, accelerates on hold, commits on release
  const _attachRapidPress = (btn, delta) => {
    let timerId = null, delay = 400, pressing = false;
    const tick = () => {
      if (!pressing) return;
      current = Math.min(max, Math.max(0, current + delta));
      val.textContent = current;
      delay = Math.max(60, delay * 0.85);
      timerId = setTimeout(tick, delay);
    };
    const start = (e) => {
      e.preventDefault();
      pressing = true;
      delay = 400;
      current = Math.min(max, Math.max(0, current + delta));
      val.textContent = current;
      timerId = setTimeout(tick, delay);
    };
    const stop = () => {
      if (!pressing) return;
      pressing = false;
      clearTimeout(timerId);
      onChange(current);
    };
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup',   stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('pointerleave', stop);
  };
  _attachRapidPress(minusBtn, -1);
  _attachRapidPress(plusBtn, +1);

  // Tap-to-type: click the value display to enter a number directly
  val.addEventListener('click', () => {
    let settled = false;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.inputMode = 'numeric';
    inp.pattern = '[0-9]*';
    inp.value = current;
    inp.style.cssText = 'width:52px;font-size:15px;font-weight:600;text-align:center;background:var(--c-deep-1);border:1.5px solid var(--c-line-accent);border-radius:6px;color:var(--c-text);padding:4px 2px;';
    wrap.replaceChild(inp, val);
    inp.focus();
    inp.select();
    const commit = () => {
      if (settled) return;
      settled = true;
      current = Math.min(max, Math.max(0, parseInt(inp.value) || 0));
      wrap.replaceChild(val, inp);
      val.textContent = current;
      onChange(current);
    };
    inp.addEventListener('blur', commit);
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { inp.blur(); }
      if (e.key === 'Escape') {
        if (settled) return;
        settled = true;
        wrap.replaceChild(val, inp);
      }
    });
  });

  wrap.appendChild(minusBtn);
  wrap.appendChild(val);
  wrap.appendChild(plusBtn);
  return wrap;
}

// ── TABLE ──────────────────────────────────────────────────────────────────
// Cabinet-numbering is a store-wide default (Firestore, store.settings.cabinetNumbersEnabled)
// so every device at a store agrees on it, not a per-device toggle. localStorage
// is kept only as an offline-load fallback before store settings have arrived.
let _cabinetSortEnabled = false;
let _cabinetCallback    = null;
function loadCabinetPref() {
  if (typeof _storeSettings !== 'undefined' && _storeSettings && _storeSettings.cabinetNumbersEnabled !== undefined) {
    _cabinetSortEnabled = !!_storeSettings.cabinetNumbersEnabled;
  } else {
    _cabinetSortEnabled = localStorage.getItem('car_cabinet_sort') === 'true';
  }
  try { localStorage.setItem('car_cabinet_sort', _cabinetSortEnabled ? 'true' : 'false'); } catch (e) {}
}

function saveCabinetPref(val) {
  _cabinetSortEnabled = val;
  try { localStorage.setItem('car_cabinet_sort', val ? 'true' : 'false'); } catch (e) {}
  if (typeof saveStoreSettings === 'function') saveStoreSettings({ cabinetNumbersEnabled: val });
}

function resetCabinetSort() {
  if (!confirm('Turn off cabinet assignments? This will clear all cabinet numbers.')) return;
  saveCabinetPref(false);
  activeFlavors.forEach(f => { delete f.cabinet; });
  saveAll();
  updateSortToggleUI();
  renderPicker();
  renderTable();
}

function updateSortToggleUI() {
  const row = document.getElementById('sortToggleRow');
  const label = document.getElementById('sortToggleLabel');
  const btn = document.getElementById('cabinetToggleBtn');
  if (!row) return;
  row.style.display = 'flex';
  if (_cabinetSortEnabled) {
    label.textContent = 'Cabinet numbers assigned';
    if (btn) { btn.textContent = '✕ Turn Off Cabinet Numbers'; btn.style.borderColor = 'var(--c-red)'; btn.style.color = 'var(--c-text)'; btn.style.background = 'var(--c-red)'; }
  } else {
    label.textContent = 'Cabinet numbers not assigned';
    if (btn) { btn.textContent = '✚ Turn On Cabinet Numbers'; btn.style.borderColor = 'var(--c-line-accent)'; btn.style.color = 'var(--c-text)'; btn.style.background = 'var(--c-surface)'; }
  }
}

function toggleCabinetNumbers() {
  if (_cabinetSortEnabled) {
    resetCabinetSort();
  } else {
    // Turn on — assign cabinets to all active flavors that don't have one
    saveCabinetPref(true);
    const missing = activeFlavors.filter(f => !f.cabinet);
    assignMissingCabinets(missing, () => {
      saveAll();
      updateSortToggleUI();
      renderPicker();
    });
  }
}

function showCabinetPicker(flavorName, subtitle, callback) {
  document.getElementById('cabinetTitle').textContent = flavorName;
  document.getElementById('cabinetSub').textContent = subtitle || '';
  _cabinetCallback = callback;
  document.getElementById('cabinetOverlay').classList.add('open');
}

function selectCabinet(num) {
  document.getElementById('cabinetOverlay').classList.remove('open');
  if (_cabinetCallback) { _cabinetCallback(num); _cabinetCallback = null; }
}

function assignMissingCabinets(queue, onComplete) {
  if (!queue.length) { onComplete(); return; }
  const f = queue[0];
  showCabinetPicker(f.name, 'Which dipping cabinet is this flavor in?', (num) => {
    const idx = activeFlavors.findIndex(a => a.name === f.name);
    if (idx >= 0) activeFlavors[idx].cabinet = num;
    assignMissingCabinets(queue.slice(1), onComplete);
  });
}

function askCabinetPreference() {
  const box = document.querySelector('.cabinet-box');
  box.innerHTML = `
    <h2 style="font-family:var(--f-display);font-size:17px;color:var(--c-text);margin-bottom:8px;text-transform:uppercase;letter-spacing:0.04em;">Assign cabinet numbers?</h2>
    <p style="font-size:12px;color:var(--c-muted);margin-bottom:20px;">Would you like to assign dipping cabinet numbers to your flavors? Cabinet numbers will appear next to each flavor name.</p>
    <div style="display:flex;flex-direction:column;gap:12px;">
      <button class="cabinet-btn" style="font-size:15px;padding:16px 8px;" onclick="chooseCabinetPref(true)">Yes, assign cabinets</button>
      <button class="cabinet-btn" style="font-size:15px;padding:16px 8px;" onclick="chooseCabinetPref(false)">No thanks</button>
    </div>`;
  document.getElementById('cabinetOverlay').classList.add('open');
}

function restoreCabinetBox() {
  document.querySelector('.cabinet-box').innerHTML = `
    <h2 id="cabinetTitle">Which dipping cabinet?</h2>
    <p id="cabinetSub"></p>
    <div class="cabinet-btns">
      <button class="cabinet-btn" onclick="selectCabinet(1)">1</button>
      <button class="cabinet-btn" onclick="selectCabinet(2)">2</button>
      <button class="cabinet-btn" onclick="selectCabinet(3)">3</button>
      <button class="cabinet-btn" onclick="selectCabinet(4)">4</button>
      <button class="cabinet-btn" onclick="selectCabinet(5)">5</button>
      <button class="cabinet-btn" onclick="selectCabinet(6)">6</button>
    </div>`;
}

function chooseCabinetPref(enabled) {
  document.getElementById('cabinetOverlay').classList.remove('open');
  restoreCabinetBox();
  if (!enabled) {
    saveCabinetPref(false);
    updateSortToggleUI();
    renderPicker();
    return;
  }
  saveCabinetPref(true);
  const missing = activeFlavors.filter(f => !f.cabinet);
  assignMissingCabinets(missing, () => {
    saveAll();
    updateSortToggleUI();
    renderPicker();
  });
}

function openAddModal() {
  document.getElementById('pickerSearch').value = '';
  document.getElementById('newFlavorName').value = '';
  document.getElementById('newFlavorType').value = '';
  document.getElementById('modalBackdrop').classList.add('open');
  updateSortToggleUI();
  renderPicker();
  setTimeout(() => document.getElementById('pickerSearch').focus(), 10);
  // Ask once per STORE (not per device) — once anyone sets the default, every
  // device just follows it via _storeSettings.cabinetNumbersEnabled.
  if (typeof _storeSettings !== 'undefined' && _storeSettings && _storeSettings.cabinetNumbersEnabled === undefined) {
    setTimeout(() => askCabinetPreference(), 200);
  }
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.remove('open');
  renderTable();
}

function backdropClick(e) {
  if (e.target === document.getElementById('modalBackdrop')) closeModal();
}

function toggleFlavor(name) {
  const idx = activeFlavors.findIndex(f => f.name === name);
  if (idx >= 0) {
    activeFlavors.splice(idx, 1);
    saveAll(); renderPicker();
  } else {
    const r = roster.find(r => r.name === name);
    activeFlavors.push({ name, category: r ? r.category : '', type: r ? r.type || '' : '', target: 0, dipping: 0, holding: 0 });
    if (_cabinetSortEnabled) {
      showCabinetPicker(name, 'Which dipping cabinet is this flavor in?', (num) => {
        const fi = activeFlavors.findIndex(f => f.name === name);
        if (fi >= 0) activeFlavors[fi].cabinet = num;
        saveAll(); renderPicker();
      });
    } else {
      saveAll(); renderPicker();
    }
  }
}

// Generic undo toast — undoFn is stored globally so the inline onclick can call it.
// No default fallback: every caller (roster bulk-import, org flavor removal,
// novelties, inventory, day reset) passes its own undoFn.
// Auto-dismisses after UNDO_TOAST_MS — it used to stay up indefinitely until
// manually dismissed, which meant a stale "Undo" button could sit onscreen
// for minutes. Re-showing (a second delete before the first's timer fires)
// resets the timer rather than stacking one on top of the other — the
// shared #undoToast element already replaces the message/handler in place,
// so this just makes sure the OLD delete's window doesn't cut the NEW one
// short.
const UNDO_TOAST_MS = 5000;
let _undoToastTimer = null;
function showUndoToast(msg, undoFn) {
  window._undoToastHandler = undoFn || (() => {});
  let t = document.getElementById('undoToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'undoToast';
    t.style.cssText = 'position:fixed;bottom:calc(74px + env(safe-area-inset-bottom, 0px));left:50%;transform:translateX(-50%);background:var(--c-deep-4);border:1.5px solid var(--c-line-strong);color:var(--c-text-soft);padding:12px 18px;border-radius:8px;display:flex;align-items:center;gap:14px;z-index:260;font-size:14px;box-shadow:0 4px 20px rgba(0,0,0,0.5);';
    document.body.appendChild(t);
  }
  t.innerHTML = `<span>${msg}</span><button onclick="window._undoToastHandler && window._undoToastHandler()" style="background:var(--c-red);border:none;color:#fff;padding:6px 14px;border-radius:6px;font-size:13px;font-weight:700;cursor:pointer;touch-action:manipulation;">Undo</button>`;
  t.style.display = 'flex';
  if (_undoToastTimer) clearTimeout(_undoToastTimer);
  _undoToastTimer = setTimeout(hideUndoToast, UNDO_TOAST_MS);
}

function hideUndoToast() {
  const t = document.getElementById('undoToast');
  if (t) t.style.display = 'none';
  if (_undoToastTimer) { clearTimeout(_undoToastTimer); _undoToastTimer = null; }
}

function renderPicker() {
  const q = document.getElementById('pickerSearch').value.toLowerCase();
  const activeNames = new Set(activeFlavors.map(f => f.name));
  const items = roster
    .filter(r => r.name.toLowerCase().includes(q))
    .sort((a, b) => {
      const aOn = activeNames.has(a.name), bOn = activeNames.has(b.name);
      if (aOn && !bOn) return -1;
      if (!aOn && bOn) return 1;
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });

  const selCount = activeFlavors.length;
  const rosCount = roster.length;
  document.getElementById('pickerStats').textContent =
    `${selCount} of ${rosCount} flavor${rosCount !== 1 ? 's' : ''} selected`;
  // Show first-use hint when nothing is selected yet; hides after first flavor is toggled
  const hintEl = document.getElementById('pickerHint');
  if (hintEl) hintEl.style.display = selCount === 0 ? '' : 'none';

  const list = document.getElementById('pickerList');
  list.innerHTML = '';

  if (!items.length) {
    const e = document.createElement('div');
    e.className = 'picker-empty';
    e.style.cssText = 'padding:1rem;font-size:12px;color:var(--c-dim);text-align:center;';
    e.textContent = q ? 'No matches found' : 'Roster is empty';
    list.appendChild(e);
    return;
  }

  items.forEach(r => {
    const isActive = activeNames.has(r.name);
    const color = typeColor(r.type);

    const div = document.createElement('div');
    div.className = 'picker-item' + (isActive ? ' active' : '');

    // Checkmark
    const check = document.createElement('span');
    check.className = 'picker-check';
    check.textContent = isActive ? '✓' : '';
    div.appendChild(check);

    // Name — colored by type, no category shown
    const nameSpan = document.createElement('span');
    nameSpan.className = 'picker-name';
    nameSpan.style.color = color;
    nameSpan.textContent = r.name;
    nameSpan.addEventListener('click', () => toggleFlavor(r.name));
    div.appendChild(nameSpan);

    // Type badge — colored by type
    const typeBadge = document.createElement('span');
    typeBadge.className = 'picker-type-badge';
    typeBadge.style.color = color;
    typeBadge.textContent = r.type || '—';
    div.appendChild(typeBadge);

    // Unselect — only shown for flavors currently on today's list. Not a roster
    // delete (that's corporate-only now, done org-wide, not from this picker).
    if (isActive) {
      const removeBtn = document.createElement('button');
      removeBtn.className = 'picker-remove';
      removeBtn.textContent = '🗑';
      removeBtn.title = "Remove from today's list";
      removeBtn.addEventListener('click', e => { e.stopPropagation(); toggleFlavor(r.name); });
      div.appendChild(removeBtn);
    }

    list.appendChild(div);
  });

  const addSection = document.getElementById('addFlavorSection');
  if (addSection) addSection.style.display = userHasRole(ROLES.CORPORATE_ADMIN) ? '' : 'none';
}

// Adding a flavor is corporate-only and org-wide — it's saved on the org doc
// (organizations/{orgId}.customFlavors), not the store doc, so every store's
// roster picks it up. The "Add" section is hidden for non-corporate accounts
// in renderPicker(); this check guards the underlying action too.
async function addNewToRoster() {
  if (!userHasRole(ROLES.CORPORATE_ADMIN)) return;
  const name = document.getElementById('newFlavorName').value.trim();
  const type = document.getElementById('newFlavorType').value;
  if (!name) { document.getElementById('newFlavorName').focus(); return; }
  const removedMatch = _orgFlavorRemovals.find(n => n.toLowerCase() === name.toLowerCase());
  if (removedMatch) {
    if (confirm(`"${removedMatch}" was removed from the master flavor list. Restore it for every store?`)) {
      restoreOrgFlavor(removedMatch);
      document.getElementById('newFlavorName').value = '';
      renderPicker();
    }
    return;
  }
  if (roster.find(r => r.name.toLowerCase() === name.toLowerCase())) {
    alert(`"${name}" is already in the roster.`); return;
  }
  // Custom flavors get a high category number so they sort to the end in run mode
  const newFlavor = { name, category: '99999', type };
  _orgCustomFlavors.push(newFlavor);
  roster.push(newFlavor);
  document.getElementById('newFlavorName').value = '';
  document.getElementById('newFlavorType').value = '';
  renderPicker();
  if (!window._firebaseReady) { showStatusMessage('Offline — flavor saved locally only', 3000); return; }
  try {
    await window._setDoc(getOrgDocRef(), { customFlavors: _orgCustomFlavors }, { merge: true });
    showStatusMessage(`✓ "${name}" added for every store`, 2500);
  } catch (e) {
    console.error('Org custom flavor save error:', e);
    showStatusMessage('⚠ Could not save flavor', 2500);
  }
}

// See _makeCoalescedSaver() (appHelpers.js) — editing two flavors' code/type in
// quick succession each fires its own save; without coalescing, an
// older-but-slower write could land after a newer one and silently revert it,
// the same race already fixed for saveAll()/saveNoveltiesCatalog()/etc.
async function _saveOrgFlavorOverridesOnce() {
  if (!window._firebaseReady) { showStatusMessage('Offline — changes saved locally only', 3000); return; }
  try {
    await window._setDoc(getOrgDocRef(), { flavorEdits: _orgFlavorEdits, flavorRemovals: _orgFlavorRemovals }, { merge: true });
  } catch (e) {
    console.error('Org flavor overrides save error:', e);
    showStatusMessage('⚠ Could not save changes', 2500);
  }
}
const saveOrgFlavorOverrides = _makeCoalescedSaver(_saveOrgFlavorOverridesOnce);

// Corporate-only: change a flavor's code/type org-wide. Renaming the display name
// isn't supported here — name is used as the primary key throughout the app
// (activeFlavors matching, storeEvents flavor tallies, etc.), so changing it would
// silently break historical data linkage.
function editOrgFlavor(name, changes) {
  if (!userHasRole(ROLES.CORPORATE_ADMIN)) return;
  _orgFlavorEdits[name] = { ..._orgFlavorEdits[name], ...changes };
  const idx = roster.findIndex(r => r.name === name);
  if (idx >= 0) roster[idx] = { ...roster[idx], ...changes };
  saveOrgFlavorOverrides();
}

// Corporate-only: permanently remove a flavor from every store's roster.
// Data-only (no page re-render) — onDone(), if given, runs after the removal and
// again after an undo, so the caller can refresh just its own list/count in place
// instead of a full page re-render collapsing whatever panel the manager has open.
function removeOrgFlavor(name, onDone) {
  if (!userHasRole(ROLES.CORPORATE_ADMIN)) return;
  const prevEdits    = { ..._orgFlavorEdits };
  const prevRemovals = [..._orgFlavorRemovals];
  const prevRoster   = [...roster];
  const prevActive   = [...activeFlavors];
  _orgFlavorRemovals.push(name);
  roster = roster.filter(r => r.name !== name);
  activeFlavors = activeFlavors.filter(f => f.name !== name);
  saveOrgFlavorOverrides();
  saveAll();
  if (onDone) onDone();
  showUndoToast(`"${name}" removed from every store's roster.`, () => {
    _orgFlavorEdits    = prevEdits;
    _orgFlavorRemovals = prevRemovals;
    roster       = prevRoster;
    activeFlavors = prevActive;
    saveOrgFlavorOverrides();
    saveAll();
    if (onDone) onDone();
  });
}

// Flavors corporate has removed from the master list, with their code/type
// (edits applied) so the "Removed Flavors" panel can show and restore them.
function getRemovedOrgFlavors() {
  const all = [...MASTER_ROSTER, ..._orgCustomFlavors];
  return _orgFlavorRemovals.map(name => {
    const base = all.find(f => f.name === name) || { name, category: '', type: '' };
    return { ...base, ...(_orgFlavorEdits[name] || {}) };
  });
}

// Corporate-only: put a removed flavor back on the master list, so every store
// can pick it again. Stores don't have it on today's list automatically — each
// store's manager adds it back to their own list if they want it.
function restoreOrgFlavor(name, onDone) {
  if (!userHasRole(ROLES.CORPORATE_ADMIN)) return;
  _orgFlavorRemovals = _orgFlavorRemovals.filter(n => n !== name);
  roster = _buildRoster(_storeDoc);
  saveOrgFlavorOverrides();
  if (onDone) onDone();
  showStatusMessage(`✓ "${name}" restored — every store can pick it again`, 2500);
}

// ── VARIEGATES ──────────────────────────────────────────────────────────────
const VARIEGATES = {
  'Deep Dish Apple Pie (DDAP)': ['Applesauce'],
  'Birthday Cake (BDAY)': ['Blue Icing'],
  'Blueberry Cheesecake Chunk (BBCHZ)': ['Blueberry'],
  'Blueberry Cobbler (BBCOB)': ['Blueberry'],
  'Cinnamon Roll (CR)': ['Brown Sugar Cinnamon'],
  'Butterscotch Ripple (BSR)': ['Butterscotch'],
  'Praline Pecan (PP)': ['Butterscotch'],
  'Tin Lizzy (TL)': ['Butterscotch'],
  'Bananas Foster (BF)': ['Caramel'],
  'Caramel Apple (CAP)': ['Caramel'],
  'Caramel Pretzel Crunch (CPC)': ['Caramel'],
  'Chocolate Malt with Caramel (CMC)': ['Caramel'],
  'Coconut Caramel Delight (CCD)': ['Caramel'],
  'Dulce De Leche (DULCE)': ['Caramel'],
  'Graham Canyon (GC)': ['Caramel'],
  'Monkey Business (MB)': ['Caramel'],
  'Snappy Turtle (ST)': ['Caramel'],
  'Sticky Fingers (SF)': ['Caramel'],
  'Twixter (TWIX)': ['Caramel'],
  'Vanilla Caramel Brownie (VCB)': ['Caramel'],
  'Vanilla Caramel Truffle (VCT)': ['Caramel'],
  'Vanilla Turtle (VT)': ['Caramel'],
  'Snix (SNIX)': ['Caramel Ripple'],
  'Caramel Latte (CL)': ['Chocolate Espresso'],
  'Buckeye (BE)': ['Fudge'],
  'Chocolate Covered Strawberry (CCS)': ['Fudge'],
  'Coconut Almond Fudge Ripple (CAFR)': ['Fudge'],
  'Fudge Ripple (FR)': ['Fudge'],
  'Fudge Ripple Brownie (FRB)': ['Fudge'],
  'Mocha Almond Fudge Ripple (MAFR)': ['Fudge'],
  'Mud Pie (MP)': ['Fudge'],
  'Cinnamon Graham Cracker (CGC)': ['Graham Cracker'],
  'French Silk Pie (FSP)': ['Graham Cracker'],
  'Graham Central Station (GCS)': ['Graham Cracker'],
  'Key Lime Pie (KLP)': ['Graham Cracker'],
  'Lemon Bar (LB)': ['Graham Cracker'],
  'New York Style Cheesecake (NYC)': ['Graham Cracker'],
  'Pumpkin Pie (PPIE)': ['Graham Cracker'],
  'Banana Cream Pie (BCP)': ['Marshmallow'],
  'Coconut Cream Pie (CCP)': ['Marshmallow'],
  'Heavenly Hash (HH)': ['Marshmallow'],
  'Lemon Meringue Pie (LMP)': ['Marshmallow'],
  'Pumpkin Ripple (PR)': ['Marshmallow'],
  "S'Mores (S'M)": ['Marshmallow'],
  'Chocoholic Peanut Butter Ripple (CKPBR)': ['Peanut Butter'],
  'Chocolate Peanut Butter Brownie (CPBB)': ['Peanut Butter'],
  'Midnight Madness (MM)': ['Peanut Butter'],
  'Peanut Butter Parfait (PBP)': ['Peanut Butter'],
  'Spouse Like A House (SLAH)': ['Peanut Butter'],
  'Vanilla Peanut Butter Chip (VPBC)': ['Peanut Butter'],
  'Vanilla Peanut Butter Ripple (VPBR)': ['Peanut Butter'],
  'Chocolate Raspberry Truffle (CRT)': ['Raspberry'],
  'Raspberry Cheesecake Chunk (RCHZ)': ['Raspberry'],
  'Raspberry Sheet Cake (RSC)': ['Raspberry'],
  'Vanilla Raspberry Chip (VRC)': ['Raspberry'],
  'Knot Your Average Dough (KYAD)': ['Salted Pretzel'],
  'Peanut Butter and Jelly (PBJ)': ['Strawberry'],
  'Strawberry Cheesecake Chunk (SCHZ)': ['Strawberry'],
  'Frosted Animal Cookie (FAC)': ['White Icing'],
};

