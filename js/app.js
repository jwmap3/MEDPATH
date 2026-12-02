// MEDPATH — field protocol decision engine
// Flow: Adult/Pediatric -> Chief Complaint -> Vitals/Weight -> (Branch select) -> Protocol steps

const GCS_OPTIONS = {
  e: [[4,'Spontaneous'],[3,'To voice'],[2,'To pain'],[1,'None']],
  v: [[5,'Oriented'],[4,'Confused'],[3,'Inappropriate words'],[2,'Incomprehensible sounds'],[1,'None']],
  m: [[6,'Obeys commands'],[5,'Localizes pain'],[4,'Withdraws from pain'],[3,'Abnormal flexion'],[2,'Abnormal extension'],[1,'None']]
};

const state = {
  protocols: null,
  drugs: null,
  drugById: {},
  topics: {},        // topicKey -> {adult: protocolId|null, pediatric: protocolId|null, label}
  chosenDemographic: null,
  chosenTopicKey: null,
  chosenProtocolId: null,
  chosenBranchId: null,
  vitals: null,
};

const app = document.getElementById('app');

// ---------- Data loading ----------
async function loadData(){
  const [protoRes, drugRes] = await Promise.all([
    fetch('data/protocols.json'),
    fetch('data/drugs.json')
  ]);
  state.protocols = (await protoRes.json()).protocols;
  const drugData = await drugRes.json();
  state.drugs = drugData.drugs;
  state.drugs.forEach(d => state.drugById[d.id] = d);

  state.protocols.forEach(p => {
    const key = p.title.replace(/^Pediatric\s+/i, '').trim().toLowerCase();
    if(!state.topics[key]) state.topics[key] = {adult:null, pediatric:null, label: p.title.replace(/^Pediatric\s+/i,'').trim()};
    state.topics[key][p.demographic] = p.id;
  });
}

function protocolById(id){ return state.protocols.find(p => p.id === id); }

// Group protocol sections into friendly, related categories for the complaint grid
const CATEGORY_MAP = {
  'Cardiovascular': 'Heart',
  'Respiratory': 'Breathing',
  'Neurological': 'Neuro',
  'General Medical': 'General',
  'Gastrointestinal': 'Stomach & GI',
  'Toxicology': 'Overdose & Poisoning',
  'Trauma': 'Trauma',
  'OB/GYN': 'OB / Childbirth',
  'Environmental': 'Environmental',
};
function categoryFor(protocol){
  const bare = (protocol.section || '').replace(/^(Adult|Pediatric)\s*/i, '').trim();
  return CATEGORY_MAP[bare] || bare || 'General';
}

// ---------- Router ----------
// The app keeps a real browser history entry per screen so the phone's
// hardware/gesture back button steps back through MEDPATH's own screens
// instead of leaving the app.
let isRestoringHistory = false;
let historyBooted = false;

function snapshotState(){
  return {
    step: state.step,
    chosenDemographic: state.chosenDemographic,
    chosenTopicKey: state.chosenTopicKey,
    chosenProtocolId: state.chosenProtocolId,
    chosenBranchId: state.chosenBranchId,
    vitals: state.vitals,
  };
}

function pushHistory(){
  if(isRestoringHistory) return;
  if(!historyBooted){
    historyBooted = true;
    history.replaceState(snapshotState(), '');
    return;
  }
  history.pushState(snapshotState(), '');
}

function dispatch(){
  if(state.step === 'home') return renderHome();
  if(state.step === 'demographic') return renderDemographic();
  if(state.step === 'ccList') return renderCcList();
  if(state.step === 'branch') return renderBranchSelect();
  if(state.step === 'protocol') return renderProtocolView();
  if(state.step === 'browseAll') return renderBrowseAll();
  if(state.step === 'drugRef') return renderDrugRef();
  if(state.step === 'toolSizing') return renderToolSizing();
  if(state.step === 'arrest') return renderArrest();
  if(state.step === 'erReport') return renderERReport();
}

// Start a fresh patient run: clears any vitals/weight collected during a
// previous chief complaint so nothing bleeds over between patients, then
// jumps straight to the branch picker (if the protocol has more than one
// clinical presentation) or straight to the protocol steps.
function beginProtocolRun(protocolId){
  state.chosenProtocolId = protocolId;
  state.vitals = {};
  const proto = protocolById(protocolId);
  if(proto.branches.length > 1){
    state.step = 'branch';
  } else {
    state.chosenBranchId = proto.branches[0].id;
    state.step = 'protocol';
  }
}

function render(){
  window.scrollTo(0,0);
  dispatch();
  pushHistory();
  refreshArrestFab();
}

// Small floating button that appears on any screen while an arrest
// operation is running in the background, so it's one tap to get back to it.
function refreshArrestFab(){
  const fab = document.getElementById('arrestFab');
  if(!fab) return;
  const show = typeof arrestState !== 'undefined' && arrestState.active && state.step !== 'arrest';
  fab.classList.toggle('hidden', !show);
  fab.onclick = () => { state.step = 'arrest'; render(); };
}

window.addEventListener('popstate', (e) => {
  if(!e.state) return;
  isRestoringHistory = true;
  Object.assign(state, e.state);
  render();
  isRestoringHistory = false;
});

function goHome(){
  Object.assign(state, {
    step:'home', chosenDemographic:null, chosenTopicKey:null,
    chosenProtocolId:null, chosenBranchId:null, vitals:null
  });
  render();
}

document.getElementById('brandHome').addEventListener('click', goHome);

function addBackBtn(onClick){
  const backBtn = document.createElement('button');
  backBtn.className = 'back-btn';
  backBtn.innerHTML = '←';
  backBtn.setAttribute('aria-label', 'Back');
  backBtn.addEventListener('click', onClick);
  app.prepend(backBtn);
}

// ---------- Home ----------
function renderHome(){
  const tpl = document.getElementById('tpl-home').content.cloneNode(true);
  app.innerHTML = '';
  app.appendChild(tpl);
  document.getElementById('newPatientBtn').addEventListener('click', () => {
    state.step = 'demographic'; render();
  });
  document.getElementById('browseAllBtn').addEventListener('click', () => {
    state.step = 'browseAll'; render();
  });
  document.getElementById('drugRefBtn').addEventListener('click', () => {
    state.step = 'drugRef'; render();
  });
  document.getElementById('toolSizingBtn').addEventListener('click', () => {
    state.step = 'toolSizing'; render();
  });
  document.getElementById('runArrestBtn').addEventListener('click', () => {
    state.step = 'arrest'; render();
  });
  document.getElementById('erReportBtn').addEventListener('click', () => {
    state.step = 'erReport'; render();
  });
  document.getElementById('metaNote').textContent =
    `${state.protocols.length} protocols · ${state.drugs.length} drug references loaded · works offline`;
}

// ---------- Step 1: Demographic ----------
function renderDemographic(){
  const tpl = document.getElementById('tpl-demographic').content.cloneNode(true);
  app.innerHTML = '';
  app.appendChild(tpl);
  addBackBtn(goHome);

  app.querySelectorAll('.choice-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.chosenDemographic = btn.dataset.demo;
      state.step = 'ccList'; render();
    });
  });
}

// ---------- Step 2: Chief Complaint grid ----------
function renderCcList(){
  const tpl = document.getElementById('tpl-cc-list').content.cloneNode(true);
  app.innerHTML = '';
  app.appendChild(tpl);
  addBackBtn(() => { state.step = 'demographic'; render(); });

  const input = document.getElementById('ccSearch');
  const grid = document.getElementById('ccGrid');
  const demo = state.chosenDemographic;

  function topicsForDemo(){
    return Object.keys(state.topics)
      .map(k => ({key:k, ...state.topics[k]}))
      .filter(t => t[demo])
      .sort((a,b) => a.label.localeCompare(b.label));
  }

  function makeBox(t){
    const box = document.createElement('button');
    box.className = 'cc-box';
    box.textContent = t.label;
    box.addEventListener('click', () => {
      state.chosenTopicKey = t.key;
      beginProtocolRun(t[demo]);
      render();
    });
    return box;
  }

  function draw(q){
    q = q.trim().toLowerCase();
    let list = topicsForDemo();
    if(q){
      list = list.filter(t => {
        const p = protocolById(t[demo]);
        const pool = [t.label.toLowerCase(), ...(p.chief_complaint_tags||[])];
        return pool.some(x => x.includes(q));
      });
    }
    grid.innerHTML = '';
    if(list.length === 0){
      grid.innerHTML = '<p class="cc-empty">No converted protocol matches yet for this demographic.</p>';
      return;
    }
    if(q){
      // flat results while actively searching
      const flat = document.createElement('div');
      flat.className = 'cc-grid';
      list.forEach(t => flat.appendChild(makeBox(t)));
      grid.appendChild(flat);
      return;
    }
    // grouped by related category when browsing
    const groups = {};
    list.forEach(t => {
      const cat = categoryFor(protocolById(t[demo]));
      (groups[cat] = groups[cat] || []).push(t);
    });
    Object.keys(groups).sort().forEach(cat => {
      const section = document.createElement('div');
      section.className = 'cc-category';
      const title = document.createElement('p');
      title.className = 'cc-category-title';
      title.textContent = cat;
      const catGrid = document.createElement('div');
      catGrid.className = 'cc-grid';
      groups[cat].forEach(t => catGrid.appendChild(makeBox(t)));
      section.appendChild(title);
      section.appendChild(catGrid);
      grid.appendChild(section);
    });
  }

  input.addEventListener('input', () => draw(input.value));
  draw('');
}

function vitalsSummaryHTML(){
  if(!state.vitals) return '';
  const v = state.vitals;
  const items = [];
  if(v.weightLb) items.push(`${Math.round(v.weightLb*10)/10} lb (${parseFloat(v.weight).toFixed(1)} kg)`);
  if(v.hr) items.push(`HR ${v.hr}`);
  if(v.sbp || v.dbp) items.push(`BP ${v.sbp||'?'}/${v.dbp||'?'}`);
  if(v.rr) items.push(`RR ${v.rr}`);
  if(v.spo2) items.push(`SpO2 ${v.spo2}%`);
  if(v.temp) items.push(`Temp ${v.temp}°F`);
  if(v.glucose) items.push(`Glu ${v.glucose}`);
  if(v.gcs) items.push(`GCS ${v.gcs}`);
  return items.map(i => `<span>${i}</span>`).join('');
}

// ---------- Step 3: Branch select ----------
function renderBranchSelect(){
  const tpl = document.getElementById('tpl-branch-select').content.cloneNode(true);
  app.innerHTML = '';
  app.appendChild(tpl);
  const proto = protocolById(state.chosenProtocolId);
  addBackBtn(() => { state.step = 'ccList'; render(); });

  app.querySelector('.protocol-context').textContent = proto.title;

  const list = document.getElementById('branchList');
  proto.branches.forEach(b => {
    const btn = document.createElement('button');
    btn.className = 'branch-item';
    btn.textContent = b.label;
    btn.addEventListener('click', () => {
      state.chosenBranchId = b.id;
      state.step = 'protocol'; render();
    });
    list.appendChild(btn);
  });
}

// ---------- Inline vitals/dosing widgets (live inside protocol steps) ----------
// No separate vitals screen — a step that needs the patient's weight for a
// per-kg dose, or that explicitly calls for a specific vital, gets a small
// inline control right in that step's card. Anything entered anywhere is
// shared globally for the rest of the run (typing weight once fills in
// every per-kg dose on the page) and shows up in the sticky summary.

function stepNeedsWeight(text){
  return /\d+(?:\.\d+)?\s*(?:-\s*\d+(?:\.\d+)?\s*)?(mg|mcg|gm|mEq|mL)\/kg/i.test(text);
}

// Best-effort keyword detection for an explicit vital-sign instruction in a
// step, same spirit as the dose-calculator regex — works on any protocol
// text without per-step tagging. "where appropriate" per the source text,
// not exhaustive.
function detectVitalNeeds(text){
  const needs = [];
  if(/\bGCS\b|Glasgow\s+Coma/i.test(text)) needs.push('gcs');
  if(/blood\s+glucose|\bBGL\b|glucose\s+level/i.test(text)) needs.push('glucose');
  if(/blood\s+pressure|\bSBP\b|\bDBP\b/i.test(text)) needs.push('bp');
  if(/heart\s+rate/i.test(text)) needs.push('hr');
  if(/respiratory\s+rate/i.test(text)) needs.push('rr');
  if(/SpO2|oxygen\s+saturation|pulse\s+ox(imetry)?/i.test(text)) needs.push('spo2');
  if(/\btemperature\b/i.test(text)) needs.push('temp');
  if(needs.length === 0 && /\bvital\s*signs\b/i.test(text)) needs.push('all');
  return needs;
}

let activeWeightWidgets = [];
let activeDoseDisplays = [];
let activeStickyEls = [];

function kgToDisplayVal(kg, unit){
  if(kg == null || isNaN(kg)) return '';
  const v = unit === 'kg' ? kg : kg * 2.20462;
  return String(Math.round(v * 10) / 10);
}

function refreshAfterVitalChange(){
  activeWeightWidgets.forEach(w => w.refresh());
  activeDoseDisplays.forEach(d => {
    const dose = computeDose(d.text, state.vitals.weight);
    d.el.textContent = dose || '';
    d.el.classList.toggle('hidden', !dose);
  });
  const html = vitalsSummaryHTML();
  activeStickyEls.forEach(el => {
    el.innerHTML = html;
    el.classList.toggle('hidden', !html);
  });
}

function createWeightWidget(){
  const wrap = document.createElement('div');
  wrap.className = 'inline-vital inline-weight';
  wrap.innerHTML = `
    <span class="inline-vital-label">Weight</span>
    <div class="weight-toggle-row">
      <input type="number" step="0.1" min="0" class="text-input inline-weight-input" placeholder="e.g. 180">
      <div class="unit-toggle">
        <button type="button" class="unit-btn active" data-unit="lb">lb</button>
        <button type="button" class="unit-btn" data-unit="kg">kg</button>
      </div>
    </div>`;
  const input = wrap.querySelector('.inline-weight-input');
  const unitBtns = [...wrap.querySelectorAll('.unit-btn')];
  let unit = 'lb';

  function refresh(){
    if(document.activeElement === input) return; // don't clobber active typing
    input.value = kgToDisplayVal(state.vitals.weight, unit);
  }
  unitBtns.forEach(b => b.addEventListener('click', () => {
    unit = b.dataset.unit;
    unitBtns.forEach(x => x.classList.toggle('active', x === b));
    input.value = kgToDisplayVal(state.vitals.weight, unit);
  }));
  input.addEventListener('input', () => {
    const val = parseFloat(input.value);
    if(!isNaN(val) && val > 0){
      const kg = unit === 'kg' ? val : val / 2.20462;
      state.vitals.weight = kg;
      state.vitals.weightLb = unit === 'lb' ? val : kg * 2.20462;
    } else {
      state.vitals.weight = null;
      state.vitals.weightLb = null;
    }
    refreshAfterVitalChange();
  });

  wrap.refresh = refresh;
  refresh();
  activeWeightWidgets.push(wrap);
  return wrap;
}

function createNumericVitalWidget(key, label, placeholder){
  const wrap = document.createElement('div');
  wrap.className = 'inline-vital';
  wrap.innerHTML = `<span class="inline-vital-label">${label}</span>
    <input type="number" class="text-input inline-vital-input" placeholder="${placeholder}">`;
  const input = wrap.querySelector('.inline-vital-input');
  if(state.vitals[key]) input.value = state.vitals[key];
  input.addEventListener('input', () => {
    state.vitals[key] = input.value ? input.value : null;
    refreshAfterVitalChange();
  });
  return wrap;
}

function createBpWidget(){
  const wrap = document.createElement('div');
  wrap.className = 'inline-vital';
  wrap.innerHTML = `<span class="inline-vital-label">Blood Pressure</span>
    <div class="bp-box">
      <input type="number" class="bp-input inline-sbp" placeholder="120" aria-label="Systolic">
      <span class="bp-slash">/</span>
      <input type="number" class="bp-input inline-dbp" placeholder="80" aria-label="Diastolic">
    </div>`;
  const sbp = wrap.querySelector('.inline-sbp');
  const dbp = wrap.querySelector('.inline-dbp');
  if(state.vitals.sbp) sbp.value = state.vitals.sbp;
  if(state.vitals.dbp) dbp.value = state.vitals.dbp;
  sbp.addEventListener('input', () => { state.vitals.sbp = sbp.value || null; refreshAfterVitalChange(); });
  dbp.addEventListener('input', () => { state.vitals.dbp = dbp.value || null; refreshAfterVitalChange(); });
  return wrap;
}

function createGcsWidget(){
  const wrap = document.createElement('div');
  wrap.className = 'inline-vital inline-gcs';
  const boxText = state.vitals.gcs ? `GCS ${state.vitals.gcs}` : 'Tap to score GCS';
  wrap.innerHTML = `
    <button type="button" class="gcs-box inline-gcs-box"><span class="inline-gcs-box-text">${boxText}</span></button>
    <div class="gcs-panel hidden inline-gcs-panel">
      <div class="gcs-group"><p class="gcs-group-title">Eye Opening</p><div class="gcs-options inline-gcs-e"></div></div>
      <div class="gcs-group"><p class="gcs-group-title">Verbal Response</p><div class="gcs-options inline-gcs-v"></div></div>
      <div class="gcs-group"><p class="gcs-group-title">Motor Response</p><div class="gcs-options inline-gcs-m"></div></div>
      <button type="button" class="ghost-btn inline-gcs-close">Close</button>
    </div>`;
  const box = wrap.querySelector('.inline-gcs-box');
  const boxTextEl = wrap.querySelector('.inline-gcs-box-text');
  const panel = wrap.querySelector('.inline-gcs-panel');
  const sel = {e:null, v:null, m:null};

  function buildOpts(container, cat){
    GCS_OPTIONS[cat].forEach(([val, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gcs-opt-btn';
      btn.textContent = `${val} – ${label}`;
      btn.addEventListener('click', () => {
        sel[cat] = val;
        container.querySelectorAll('.gcs-opt-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        checkComplete();
      });
      container.appendChild(btn);
    });
  }
  buildOpts(wrap.querySelector('.inline-gcs-e'), 'e');
  buildOpts(wrap.querySelector('.inline-gcs-v'), 'v');
  buildOpts(wrap.querySelector('.inline-gcs-m'), 'm');

  function checkComplete(){
    if(sel.e && sel.v && sel.m){
      const total = sel.e + sel.v + sel.m;
      state.vitals.gcs = `${total} (E${sel.e} V${sel.v} M${sel.m})`;
      boxTextEl.textContent = `GCS ${state.vitals.gcs}`;
      panel.classList.add('hidden');
      refreshAfterVitalChange();
    }
  }
  box.addEventListener('click', () => panel.classList.toggle('hidden'));
  wrap.querySelector('.inline-gcs-close').addEventListener('click', () => panel.classList.add('hidden'));
  return wrap;
}

function createVitalWidget(key){
  if(key === 'gcs') return createGcsWidget();
  if(key === 'bp') return createBpWidget();
  if(key === 'hr') return createNumericVitalWidget('hr', 'Heart Rate (bpm)', 'e.g. 88');
  if(key === 'rr') return createNumericVitalWidget('rr', 'Respiratory Rate', 'e.g. 16');
  if(key === 'spo2') return createNumericVitalWidget('spo2', 'Oxygen Saturation (SpO2 %)', 'e.g. 97');
  if(key === 'temp') return createNumericVitalWidget('temp', 'Temperature (°F)', 'e.g. 98.6');
  if(key === 'glucose') return createNumericVitalWidget('glucose', 'Blood Glucose', 'e.g. 110');
  return null;
}

// ---------- Dose calculation from step text ----------
function computeDose(text, weightKg){
  if(!weightKg || isNaN(weightKg)) return null;
  const w = parseFloat(weightKg);

  let m = text.match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*(mg|mcg|gm|mEq|mL)\/kg/i);
  let low, high, unit;
  if(m){
    low = parseFloat(m[1]) * w;
    high = parseFloat(m[2]) * w;
    unit = m[3];
  } else {
    m = text.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|gm|mEq|mL)\/kg/i);
    if(m){
      low = high = parseFloat(m[1]) * w;
      unit = m[2];
    }
  }
  if(low === undefined) return null;

  const maxMatch = text.match(/[Mm]aximum(?:\s+(?:single|total)?\s*dose)?\s*[:]?\s*(\d+(?:\.\d+)?)\s*(mg|mcg|gm|mEq|mL)/);
  let capped = false;
  if(maxMatch){
    const maxVal = parseFloat(maxMatch[1]);
    const maxUnit = maxMatch[2];
    if(maxUnit.toLowerCase() === unit.toLowerCase()){
      if(high > maxVal){ high = maxVal; capped = true; }
      if(low > maxVal){ low = maxVal; capped = true; }
    }
  }

  const fmt = n => {
    if(n >= 100) return Math.round(n).toString();
    if(n >= 10) return n.toFixed(1);
    return n.toFixed(2).replace(/0$/,'').replace(/\.$/,'');
  };
  const doseStr = (Math.abs(low-high) < 0.001) ? `${fmt(low)} ${unit}` : `${fmt(low)}–${fmt(high)} ${unit}`;
  return `≈ ${doseStr} for ${w.toFixed(1)} kg${capped ? ' (capped at protocol maximum)' : ''}`;
}

// ---------- Step 4: Protocol view ----------
function renderProtocolView(){
  const tpl = document.getElementById('tpl-protocol-view').content.cloneNode(true);
  app.innerHTML = '';
  app.appendChild(tpl);
  const proto = protocolById(state.chosenProtocolId);
  const branch = proto.branches.find(b => b.id === state.chosenBranchId);
  if(!state.vitals) state.vitals = {};

  activeWeightWidgets = [];
  activeDoseDisplays = [];
  activeStickyEls = [];

  addBackBtn(() => {
    state.step = proto.branches.length > 1 ? 'branch' : 'ccList';
    render();
  });

  document.getElementById('protoTitle').textContent = proto.title;
  document.getElementById('protoBranchLabel').textContent =
    (proto.branches.length > 1 ? branch.label : '') ;
  const stickyEl = document.getElementById('vitalsSummarySticky');
  const stickyHtml = vitalsSummaryHTML();
  stickyEl.innerHTML = stickyHtml;
  stickyEl.classList.toggle('hidden', !stickyHtml);
  activeStickyEls.push(stickyEl);

  if(proto.precedes && proto.precedes.length){
    const pre = protocolById(proto.precedes[0]);
    if(pre){
      const wrap = document.createElement('div');
      wrap.className = 'ref-panel';
      wrap.innerHTML = `<button class="ghost-btn" id="toggleUPC">Show ${pre.title} checklist (do first)</button><div id="upcSteps" class="hidden" style="margin-top:10px;"></div>`;
      document.querySelector('.screen-protocol').insertBefore(wrap, document.getElementById('vitalsSummarySticky').nextSibling);
      wrap.querySelector('#toggleUPC').addEventListener('click', () => {
        const div = wrap.querySelector('#upcSteps');
        div.classList.toggle('hidden');
        if(!div.dataset.loaded){
          div.dataset.loaded = '1';
          const ul = document.createElement('ul');
          pre.branches[0].steps.forEach(s => {
            const li = document.createElement('li'); li.textContent = s.text; ul.appendChild(li);
          });
          div.appendChild(ul);
        }
      });
    }
  }

  const progress = document.createElement('div');
  progress.className = 'steps-progress';
  document.querySelector('.screen-protocol').insertBefore(progress, document.getElementById('stepsList'));
  let doneCount = 0;
  function updateProgress(){
    progress.textContent = `${doneCount} of ${branch.steps.length} steps done — tap a circle as you complete it`;
  }
  updateProgress();

  const list = document.getElementById('stepsList');
  branch.steps.forEach((step, i) => {
    const li = document.createElement('li');
    li.className = 'step-item' + (step.drug_id ? ' has-drug' : '') + (step.goto_protocol ? ' goto' : '');
    const bullet = document.createElement('button');
    bullet.type = 'button';
    bullet.className = 'step-check';
    bullet.setAttribute('aria-pressed', 'false');
    bullet.setAttribute('aria-label', `Mark step ${i+1} done`);
    bullet.textContent = i+1;
    bullet.addEventListener('click', () => {
      const isDone = bullet.getAttribute('aria-pressed') === 'true';
      bullet.setAttribute('aria-pressed', String(!isDone));
      bullet.textContent = isDone ? (i+1) : '✓';
      li.classList.toggle('done', !isDone);
      doneCount += isDone ? -1 : 1;
      updateProgress();
    });
    const body = document.createElement('div');
    body.style.flex = '1';
    const textDiv = document.createElement('div');
    textDiv.className = 'step-text';
    textDiv.textContent = step.text;
    body.appendChild(textDiv);

    if(stepNeedsWeight(step.text)){
      body.appendChild(createWeightWidget());
      const doseDiv = document.createElement('div');
      doseDiv.className = 'step-dose-calc hidden';
      body.appendChild(doseDiv);
      const dose = computeDose(step.text, state.vitals.weight);
      if(dose){ doseDiv.textContent = dose; doseDiv.classList.remove('hidden'); }
      activeDoseDisplays.push({el: doseDiv, text: step.text});
    }

    detectVitalNeeds(step.text).forEach(key => {
      if(key === 'all'){
        ['hr','bp','rr','spo2','temp','glucose','gcs'].forEach(k => {
          const w = createVitalWidget(k);
          if(w) body.appendChild(w);
        });
      } else {
        const w = createVitalWidget(key);
        if(w) body.appendChild(w);
      }
    });

    if(step.drug_id && state.drugById[step.drug_id]){
      const drugBtn = document.createElement('button');
      drugBtn.className = 'step-drug-link';
      drugBtn.textContent = `View ${state.drugById[step.drug_id].name} reference →`;
      drugBtn.addEventListener('click', () => showDrugModal(step.drug_id));
      body.appendChild(drugBtn);
    }
    if(step.goto_protocol){
      const target = protocolById(step.goto_protocol);
      const gotoBtn = document.createElement('button');
      gotoBtn.className = 'step-drug-link';
      gotoBtn.textContent = target ? `Jump to ${target.title} →` : 'Referenced protocol not yet added';
      gotoBtn.disabled = !target;
      gotoBtn.addEventListener('click', () => {
        if(!target) return;
        // Continuing the same patient run — keep whatever vitals/weight
        // have already been entered rather than clearing them.
        state.chosenProtocolId = target.id;
        state.chosenTopicKey = Object.keys(state.topics).find(k =>
          state.topics[k].adult === target.id || state.topics[k].pediatric === target.id);
        state.chosenBranchId = target.branches[0].id;
        state.step = target.branches.length > 1 ? 'branch' : 'protocol';
        render();
      });
      body.appendChild(gotoBtn);
    }

    li.appendChild(bullet); li.appendChild(body);
    list.appendChild(li);
  });

  const refBtn = document.getElementById('showRefBtn');
  const refPanel = document.getElementById('refPanel');
  refBtn.addEventListener('click', () => {
    refPanel.classList.toggle('hidden');
    if(!refPanel.dataset.loaded){
      refPanel.dataset.loaded = '1';
      const r = proto.reference || {};
      const section = (title, arr) => arr && arr.length ?
        `<div><h4>${title}</h4><ul>${arr.map(x=>`<li>${x}</li>`).join('')}</ul></div>` : '';
      refPanel.innerHTML =
        section('History', r.history) +
        section('Signs & Symptoms', r.signs_symptoms) +
        section('Differential', r.differential) +
        section('Pearls', r.pearls);
    }
  });

  const reportBtn = document.createElement('button');
  reportBtn.type = 'button';
  reportBtn.className = 'ghost-btn';
  reportBtn.textContent = 'Download run report (.txt) for documentation';
  reportBtn.style.alignSelf = 'flex-start';
  reportBtn.addEventListener('click', () => {
    downloadTextFile(buildProtocolReportText(proto, branch), `medpath-run-report-${dateStamp(new Date())}.txt`);
  });
  document.querySelector('.screen-protocol').appendChild(reportBtn);
}

// Plain-text run summary for a completed/in-progress protocol run. MEDPATH
// has no direct API integration with any ePCR software (including ESO) —
// no personal/independent app can push data straight into ESO's fields.
// This produces a clean, timestamped report meant to be copy/pasted into
// your ePCR's narrative or relevant fields instead.
function buildProtocolReportText(proto, branch){
  const now = new Date();
  const lines = [];
  lines.push('MEDPATH — Run Report');
  lines.push(`Generated: ${now.toLocaleString()}`);
  lines.push(`Demographic: ${state.chosenDemographic || '—'}`);
  lines.push(`Chief complaint / protocol: ${proto.title}${branch.label ? ' — ' + branch.label : ''}`);
  lines.push('');
  lines.push('Vitals:');
  const v = state.vitals || {};
  if(v.weightLb) lines.push(`  Weight: ${v.weightLb} lb (${parseFloat(v.weight).toFixed(1)} kg)`);
  if(v.hr) lines.push(`  HR: ${v.hr}`);
  if(v.sbp || v.dbp) lines.push(`  BP: ${v.sbp || '?'}/${v.dbp || '?'}`);
  if(v.rr) lines.push(`  RR: ${v.rr}`);
  if(v.spo2) lines.push(`  SpO2: ${v.spo2}%`);
  if(v.temp) lines.push(`  Temp: ${v.temp}°F`);
  if(v.glucose) lines.push(`  Glucose: ${v.glucose}`);
  if(v.gcs) lines.push(`  GCS: ${v.gcs}`);
  lines.push('');
  lines.push('Steps:');
  document.querySelectorAll('#stepsList .step-item').forEach((li, i) => {
    const done = li.classList.contains('done');
    const text = li.querySelector('.step-text').textContent;
    lines.push(`  [${done ? 'x' : ' '}] ${i + 1}. ${text}`);
  });
  lines.push('');
  lines.push('Copy/paste the relevant lines into your ePCR (e.g. ESO) narrative or times fields — MEDPATH has no direct integration with ePCR software. Verify every entry before submitting documentation.');
  return lines.join('\n');
}

function dateStamp(d){
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function downloadTextFile(text, filename){
  const blob = new Blob([text], {type: 'text/plain'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ---------- Drug modal ----------
function showDrugModal(drugId){
  const d = state.drugById[drugId];
  if(!d) return;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const card = document.createElement('div');
  card.className = 'drug-card';
  const section = (title, arr) => arr && arr.length ?
    `<h4>${title}</h4><ul>${arr.map(x=>`<li>${x}</li>`).join('')}</ul>` : '';
  const doseBlock = (title, arr) => {
    if(!arr || !arr.length) return `<h4>${title}</h4><p style="font-size:0.85rem;color:var(--sumi-soft);">${d.pediatric_note && title.includes('Pediatric') ? d.pediatric_note : 'None listed'}</p>`;
    return `<h4>${title}</h4>` + arr.map(ind => `
      <div style="margin-bottom:8px;">
        <strong style="font-size:0.85rem;">${ind.indication}</strong>
        <ul>${ind.steps.map(s=>`<li>${s.text}</li>`).join('')}</ul>
      </div>`).join('');
  };
  card.innerHTML = `
    <button class="close-btn">✕</button>
    <h3>${d.name}</h3>
    <div class="cert">${(d.certification||[]).join(' · ')}${d.onset ? ' · Onset: '+d.onset : ''}${d.peak_effect ? ' · Peak: '+d.peak_effect : ''}${d.half_life ? ' · Half-life: '+d.half_life : ''}</div>
    ${doseBlock('Adult Dosing', d.adult_dosing)}
    ${doseBlock('Pediatric Dosing', d.pediatric_dosing)}
    ${section('Contraindications', d.contraindications)}
    ${section('Adverse Reactions', d.adverse_reactions)}
    ${section('Precautions', d.precautions)}
    ${section('Medical Considerations', d.medical_considerations)}
    ${d.mechanism_of_action ? `<h4>Mechanism</h4><p style="font-size:0.88rem;">${d.mechanism_of_action}</p>` : ''}
  `;
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);
  const close = () => document.body.removeChild(backdrop);
  card.querySelector('.close-btn').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if(e.target === backdrop) close(); });
}

// ---------- Browse all ----------
function renderBrowseAll(){
  app.innerHTML = '';
  addBackBtn(goHome);

  const h = document.createElement('h2'); h.className='step-title'; h.textContent = 'All Converted Protocols';
  app.appendChild(h);

  const bySection = {};
  state.protocols.forEach(p => {
    const sec = p.section || 'Other';
    (bySection[sec] = bySection[sec] || []).push(p);
  });
  Object.keys(bySection).sort().forEach(sec => {
    const secDiv = document.createElement('div'); secDiv.className = 'browse-section';
    secDiv.innerHTML = `<h3>${sec}</h3>`;
    bySection[sec].forEach(p => {
      const btn = document.createElement('button');
      btn.className = 'cc-item';
      btn.innerHTML = `<span>${p.title}</span><span class="tag">${p.demographic}</span>`;
      btn.addEventListener('click', () => {
        state.chosenDemographic = p.demographic;
        state.chosenTopicKey = Object.keys(state.topics).find(k =>
          state.topics[k].adult === p.id || state.topics[k].pediatric === p.id);
        beginProtocolRun(p.id);
        render();
      });
      secDiv.appendChild(btn);
    });
    app.appendChild(secDiv);
  });
}

// ---------- Drug reference browse ----------
function renderDrugRef(){
  app.innerHTML = '';
  addBackBtn(goHome);

  const h = document.createElement('h2'); h.className='step-title'; h.textContent = 'Drug Reference';
  app.appendChild(h);

  const input = document.createElement('input');
  input.className = 'text-input'; input.placeholder = 'Search medications…';
  app.appendChild(input);

  const list = document.createElement('div'); list.className = 'cc-results';
  app.appendChild(list);

  function renderList(q){
    list.innerHTML = '';
    const items = state.drugs.filter(d => d.name.toLowerCase().includes(q.toLowerCase()));
    items.forEach(d => {
      const btn = document.createElement('button');
      btn.className = 'cc-item';
      btn.innerHTML = `<span>${d.name}</span>`;
      btn.addEventListener('click', () => showDrugModal(d.id));
      list.appendChild(btn);
    });
  }
  input.addEventListener('input', () => renderList(input.value));
  renderList('');
}

// ---------- Tool Sizing ----------
// Weight-based equipment quick reference, grouped by category. IO sizing
// reuses the exact same logic as the Run An Arrest equipment panel below.
// Pediatric defibrillation and synchronized cardioversion energies are
// pulled straight from TFD's Pediatric Pulseless Arrest and Pediatric
// Tachycardia w/Pulse protocols (2 J/kg then 4 J/kg; 0.5 J/kg then
// 1-2 J/kg, max 360 J). Adult energies are the fixed device joules from
// the adult V-Fib/Pulseless V-Tach and Tachycardia w/Pulse protocols and
// do not scale with weight. Airway sizing (ETT/blade/OPA) isn't given as
// a numeric weight table in TFD's protocol text, so standard pediatric
// reference formulas are used as a fast estimate here — verify against
// your service's Broselow tape or device packaging before use.
function airwaySizeInfo(kg){
  if(kg == null || isNaN(kg)) return [];
  if(kg >= 40){
    return [
      {label: 'ET Tube', detail: '7.0–8.0 mm cuffed (adult) — confirm per crew/patient factors.'},
      {label: 'Laryngoscope Blade', detail: 'Mac 3–4 or Miller 2–3.'},
      {label: 'OPA', detail: 'Size 80–100 mm — measure angle of jaw to corner of mouth.'},
      {label: 'BVM Mask', detail: 'Adult mask.'},
    ];
  }
  const ett = (kg / 4 + 4).toFixed(1);
  const ettCuffed = (kg / 4 + 3.5).toFixed(1);
  let blade = 'Miller 0';
  if(kg >= 10) blade = 'Miller 1 / Mac 1';
  if(kg >= 20) blade = 'Miller 2 / Mac 2';
  const bvm = kg < 10 ? 'Infant mask' : (kg < 30 ? 'Child mask' : 'Small adult / child mask');
  const opa = kg < 3 ? 'Size 000–00' : (kg < 10 ? 'Size 0–1' : (kg < 20 ? 'Size 1–2' : 'Size 2–3'));
  return [
    {label: 'ET Tube (uncuffed)', detail: `~${ett} mm internal diameter (estimate).`},
    {label: 'ET Tube (cuffed)', detail: `~${ettCuffed} mm internal diameter (estimate).`},
    {label: 'Laryngoscope Blade', detail: blade},
    {label: 'OPA', detail: opa},
    {label: 'BVM Mask', detail: bvm},
  ];
}

function defibEnergyInfo(kg){
  if(kg == null || isNaN(kg)) return [];
  if(kg >= 40){
    return [
      {label: 'Defibrillation (V-Fib/Pulseless V-Tach)', detail: '200 J → 300 J → 360 J — fixed adult energies, not weight-based.'},
      {label: 'Synchronized Cardioversion (Unstable Tachycardia)', detail: '100 J → 200 J → 300 J → 360 J — fixed adult energies.'},
    ];
  }
  const initDefib = Math.round(kg * 2);
  const subDefib = Math.round(kg * 4);
  const initCv = (kg * 0.5).toFixed(1);
  const repeatCvLow = Math.round(kg * 1);
  const repeatCvHigh = Math.min(360, Math.round(kg * 2));
  return [
    {label: 'Defibrillation (V-Fib/Pulseless V-Tach)', detail: `Initial ${initDefib} J (2 J/kg) → subsequent ${subDefib} J (4 J/kg).`},
    {label: 'Synchronized Cardioversion (Unstable Tachycardia)', detail: `Initial ${initCv} J (0.5 J/kg) → repeat ${repeatCvLow}–${repeatCvHigh} J (1–2 J/kg), max 360 J.`},
  ];
}

const TOOL_SIZING_CATEGORIES = [
  {
    key: 'airway', title: 'Airway', tint: 'tint-indigo',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h11a3 3 0 1 0-3-3"/><path d="M4 14h15a3 3 0 1 1-3 3"/><path d="M4 19h7a2 2 0 1 0-2-2"/></svg>',
    compute: airwaySizeInfo,
  },
  {
    key: 'io', title: 'IO Access', tint: 'tint-coral',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" y1="3" x2="15" y2="9"/><rect x="8.5" y="8.5" width="7" height="4" rx="1" transform="rotate(45 12 10.5)"/><line x1="3" y1="21" x2="9" y2="15"/></svg>',
    compute: (kg) => {
      const io = ioSizeInfo(kg);
      return io ? [{label: `IO Needle — ${io.label}`, detail: io.detail, swatch: io.swatch}] : [];
    },
  },
  {
    key: 'defib', title: 'Defib / Cardioversion', tint: 'tint-gold',
    icon: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="13,2 4,14 11,14 9,22 20,10 13,10"/></svg>',
    compute: defibEnergyInfo,
  },
];

let toolSizingKg = null;
let toolSizingUnit = 'lb';

function renderToolSizing(){
  const tpl = document.getElementById('tpl-tool-sizing').content.cloneNode(true);
  app.innerHTML = '';
  app.appendChild(tpl);
  addBackBtn(goHome);

  const input = document.getElementById('tsWeightInput');
  const unitBtns = [...document.querySelectorAll('#tsUnitToggle .unit-btn')];
  const catsWrap = document.getElementById('tsCategories');

  function renderCategories(){
    catsWrap.innerHTML = '';
    TOOL_SIZING_CATEGORIES.forEach(cat => {
      const items = cat.compute(toolSizingKg);
      const section = document.createElement('div');
      section.className = 'ts-category';
      const head = document.createElement('div');
      head.className = 'ts-category-head';
      const subLabel = items.length ? ((toolSizingKg >= 40 ? 'Adult' : 'Pediatric') + ' reference') : 'Enter a weight above';
      head.innerHTML = `<span class="ts-category-icon ${cat.tint}">${cat.icon}</span>
        <div><p class="ts-category-title">${cat.title}</p><p class="ts-category-sub">${subLabel}</p></div>`;
      section.appendChild(head);
      if(items.length){
        items.forEach(it => {
          const row = document.createElement('div');
          row.className = 'sizing-row';
          const swatch = it.swatch ? `<span class="sizing-swatch" style="background:${it.swatch};"></span>` : '';
          row.innerHTML = `${swatch}<div><strong>${it.label}</strong><div class="sizing-detail">${it.detail}</div></div>`;
          section.appendChild(row);
        });
      } else {
        const empty = document.createElement('p');
        empty.className = 'ts-empty';
        empty.textContent = 'Enter a weight above to see sizing for this category.';
        section.appendChild(empty);
      }
      catsWrap.appendChild(section);
    });
  }

  unitBtns.forEach(b => b.addEventListener('click', () => {
    toolSizingUnit = b.dataset.unit;
    unitBtns.forEach(x => x.classList.toggle('active', x === b));
    input.value = toolSizingKg == null ? '' : kgToDisplayVal(toolSizingKg, toolSizingUnit);
  }));

  input.addEventListener('input', () => {
    const val = parseFloat(input.value);
    toolSizingKg = (!isNaN(val) && val > 0) ? (toolSizingUnit === 'kg' ? val : val / 2.20462) : null;
    renderCategories();
  });

  if(toolSizingKg != null) input.value = kgToDisplayVal(toolSizingKg, toolSizingUnit);
  renderCategories();
}

// ---------- Run An Arrest ----------
// Timestamped timer/documentation tool, modeled on apps like CPR Recorder.
// Timing is drawn straight from TFD's own Asystole / PEA / V-Fib-Pulseless
// V-Tach protocols: Epinephrine 1 mg repeated every 10 minutes (max 4 mg
// total), rhythm reassessment + med admin + defib every 2 minutes, charge
// the defibrillator at the 1:45 mark of that 2-minute cycle, Amiodarone
// 300 mg first dose then 150 mg after 3-5 minutes if still in refractory
// VF/pulseless VT.
const arrestState = {
  active: false,
  ended: false,
  startTime: null,
  endTime: null,
  log: [],            // {time: Date, label: string}
  cprRunning: false,
  cprSegStart: null,
  cprAccumMs: 0,
  cprCycles: 0,
  lastEpiTime: null,
  epiCount: 0,
  lastRhythmTime: null,
  rhythmCheckCount: 0,
  shockCount: 0,
  amiodaroneCount: 0,
  rhythmAlerted: false,
  chargedAlerted: false,
  epiAlerted: false,
  glucoseAcquired: false,
  lastGlucoseTime: null,
  glucoseAlerted: false,
};

function ordinal(n){
  const s = ['th','st','nd','rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
let arrestTickTimer = null;

// ---------- Persist Run An Arrest across a page refresh ----------
// A refresh (or the phone reclaiming memory) must not lose an in-progress
// code. Everything needed to resume is saved to localStorage after every
// meaningful change and restored on boot.
const ARREST_STORAGE_KEY = 'medpath_arrest_state_v1';

function saveArrestState(){
  try{
    const s = arrestState;
    const payload = {
      active: s.active, ended: s.ended,
      startTime: s.startTime ? s.startTime.toISOString() : null,
      endTime: s.endTime ? s.endTime.toISOString() : null,
      log: s.log.map(e => ({time: e.time.toISOString(), label: e.label})),
      cprRunning: s.cprRunning,
      cprSegStart: s.cprSegStart,
      cprAccumMs: s.cprAccumMs, cprCycles: s.cprCycles,
      lastEpiTime: s.lastEpiTime ? s.lastEpiTime.toISOString() : null,
      epiCount: s.epiCount,
      lastRhythmTime: s.lastRhythmTime ? s.lastRhythmTime.toISOString() : null,
      rhythmCheckCount: s.rhythmCheckCount,
      shockCount: s.shockCount, amiodaroneCount: s.amiodaroneCount,
      rhythmAlerted: s.rhythmAlerted, chargedAlerted: s.chargedAlerted, epiAlerted: s.epiAlerted,
      glucoseAcquired: s.glucoseAcquired,
      lastGlucoseTime: s.lastGlucoseTime ? s.lastGlucoseTime.toISOString() : null,
      glucoseAlerted: s.glucoseAlerted,
      vitals: state.vitals || {},
    };
    localStorage.setItem(ARREST_STORAGE_KEY, JSON.stringify(payload));
  }catch(e){ /* storage unavailable — operation still works, just won't survive a refresh */ }
}

function loadArrestState(){
  try{
    const raw = localStorage.getItem(ARREST_STORAGE_KEY);
    if(!raw) return;
    const d = JSON.parse(raw);
    if(!d.startTime) return;
    Object.assign(arrestState, {
      active: !!d.active, ended: !!d.ended,
      startTime: new Date(d.startTime),
      endTime: d.endTime ? new Date(d.endTime) : null,
      log: (d.log || []).map(e => ({time: new Date(e.time), label: e.label})),
      cprRunning: !!d.cprRunning,
      cprSegStart: d.cprSegStart != null ? d.cprSegStart : null,
      cprAccumMs: d.cprAccumMs || 0, cprCycles: d.cprCycles || 0,
      lastEpiTime: d.lastEpiTime ? new Date(d.lastEpiTime) : null,
      epiCount: d.epiCount || 0,
      lastRhythmTime: d.lastRhythmTime ? new Date(d.lastRhythmTime) : null,
      rhythmCheckCount: d.rhythmCheckCount || 0,
      shockCount: d.shockCount || 0, amiodaroneCount: d.amiodaroneCount || 0,
      rhythmAlerted: !!d.rhythmAlerted, chargedAlerted: !!d.chargedAlerted, epiAlerted: !!d.epiAlerted,
      glucoseAcquired: !!d.glucoseAcquired,
      lastGlucoseTime: d.lastGlucoseTime ? new Date(d.lastGlucoseTime) : null,
      glucoseAlerted: !!d.glucoseAlerted,
    });
    if(d.vitals) state.vitals = d.vitals;
  }catch(e){ /* corrupt/unavailable storage — start clean */ }
}

const ARREST_MEDS = [
  {label:'Epinephrine 1 mg IVP/IO', note:'repeat q10min, max 4 mg total'},
  {label:'Amiodarone 300 mg IVP/IO', note:'1st dose, refractory VF/pVT'},
  {label:'Amiodarone 150 mg IVP/IO', note:'2nd dose, after 3–5 min'},
  {label:'Calcium Chloride 1 g IVP/IO', note:'suspected hyperkalemia'},
  {label:'Sodium Bicarbonate', note:'50 mEq (PEA: 1 mEq/kg) IVP/IO'},
  {label:'Magnesium Sulfate 2 g IVP', note:'torsades de pointes'},
  {label:'Naloxone 2–4 mg IVP/IO', note:'PEA, suspected opioid'},
  {label:'Dextrose 10% (D10) 5 g IV', note:'PEA, suspected hypoglycemia'},
  {label:'Glucagon 1 mg IVP', note:'suspected beta blocker OD'},
];
const ARREST_RHYTHMS = ['V-Fib','Pulseless V-Tach','PEA','Asystole','Organized rhythm / possible ROSC','Torsades de Pointes'];
const ARREST_AIRWAY = ['BVM ventilation','Supraglottic Airway (SGA) placed','Intubated (ETT via VL)','EtCO2 attached','ResQPOD attached','POCUS performed'];
const ARREST_IVIO = ['IV — Right AC','IV — Left AC','IO — Tibial','IO — Humeral','Right EJ','Left EJ'];
const ARREST_SHOCK_J = ['200 J','300 J','360 J'];

function fmtClock(d){
  return d.toLocaleTimeString([], {hour:'numeric', minute:'2-digit', second:'2-digit'});
}
function fmtElapsedShort(ms){
  const s = Math.max(0, Math.floor(ms/1000));
  const m = Math.floor(s/60), r = s%60;
  return `${String(m).padStart(2,'0')}:${String(r).padStart(2,'0')}`;
}
function fmtElapsedLong(ms){
  const s = Math.max(0, Math.floor(ms/1000));
  const h = Math.floor(s/3600), m = Math.floor((s%3600)/60), r = s%60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(r).padStart(2,'0')}`;
}
function vibrate(pattern){
  if('vibrate' in navigator){ try{ navigator.vibrate(pattern); }catch(e){} }
  // Note: iOS Safari/PWAs do not support the Vibration API — the on-screen
  // alert banner is the reliable cross-platform cue; vibration is a bonus
  // on Android.
}
function logArrestEvent(label){
  arrestState.log.push({time: new Date(), label});
}

function renderArrest(){
  const tpl = document.getElementById('tpl-arrest').content.cloneNode(true);
  app.innerHTML = '';
  app.appendChild(tpl);
  if(!state.vitals) state.vitals = {};
  addBackBtn(() => {
    if(arrestState.active){
      if(!confirm('An operation is still running. Go back without ending it? The timer keeps running in the background and you can return to it from the home screen.')) return;
    }
    goHome();
  });

  const pre = document.getElementById('arrestPre');
  const live = document.getElementById('arrestLive');
  const summary = document.getElementById('arrestSummary');

  if(arrestState.ended){
    pre.classList.add('hidden'); live.classList.add('hidden'); summary.classList.remove('hidden');
    renderArrestSummary();
    return;
  }
  if(!arrestState.active){
    pre.classList.remove('hidden'); live.classList.add('hidden'); summary.classList.add('hidden');
    document.getElementById('startOpBtn').addEventListener('click', startArrestOperation);
    return;
  }

  pre.classList.add('hidden'); live.classList.remove('hidden'); summary.classList.add('hidden');
  document.getElementById('arrestStartedLabel').textContent = `Started ${fmtClock(arrestState.startTime)}`;

  document.getElementById('cprToggleBtn').addEventListener('click', toggleCpr);
  document.getElementById('epiLogBtn').addEventListener('click', () => { logEpiDose(); redrawArrestLog(); });
  document.getElementById('endOpBtn').addEventListener('click', endArrestOperation);
  app.querySelectorAll('.event-btn').forEach(btn => {
    btn.addEventListener('click', () => openEventModal(btn.dataset.evt));
  });
  wireSizingPanel();
  renderArrestProtocolLinks('arrestProtocolLinksLive');
  const copyBtn = document.getElementById('copyMedControlBtn');
  if(copyBtn){
    copyBtn.addEventListener('click', () => {
      const text = buildMedControlReport();
      const done = () => { copyBtn.textContent = 'Copied!'; setTimeout(() => { copyBtn.textContent = 'Copy Report'; }, 1500); };
      if(navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(text).then(done).catch(done);
      } else {
        done();
      }
    });
  }

  refreshCprButton();
  redrawArrestLog();
  tickArrest();
  if(arrestTickTimer) clearInterval(arrestTickTimer);
  arrestTickTimer = setInterval(tickArrest, 1000);
}

function startArrestOperation(){
  Object.assign(arrestState, {
    active:true, ended:false, startTime:new Date(), endTime:null, log:[],
    cprRunning:false, cprSegStart:null, cprAccumMs:0, cprCycles:0,
    lastEpiTime:null, epiCount:0, lastRhythmTime:new Date(), rhythmCheckCount:0, shockCount:0,
    amiodaroneCount:0, rhythmAlerted:false, chargedAlerted:false, epiAlerted:false,
    glucoseAcquired:false, lastGlucoseTime:null, glucoseAlerted:false,
  });
  logArrestEvent('Operation started');
  vibrate(200);
  saveArrestState();
  render();
}

function toggleCpr(){
  if(arrestState.cprRunning){
    arrestState.cprAccumMs += Date.now() - arrestState.cprSegStart;
    arrestState.cprRunning = false;
    logArrestEvent('CPR paused');
  } else {
    arrestState.cprSegStart = Date.now();
    arrestState.cprRunning = true;
    arrestState.cprCycles += 1;
    logArrestEvent('CPR started' + (arrestState.cprCycles > 1 ? ` (cycle ${arrestState.cprCycles})` : ''));
  }
  refreshCprButton();
  redrawArrestLog();
}
function refreshCprButton(){
  const btn = document.getElementById('cprToggleBtn');
  if(!btn) return;
  btn.textContent = arrestState.cprRunning ? '⏸' : '▶';
  btn.classList.toggle('active', arrestState.cprRunning);
}

function logEpiDose(){
  arrestState.epiCount += 1;
  arrestState.lastEpiTime = new Date();
  arrestState.epiAlerted = false;
  logArrestEvent(`Epinephrine 1 mg IVP/IO — dose #${arrestState.epiCount}${arrestState.epiCount >= 4 ? ' (max total 4 mg reached)' : ''}`);
  vibrate(100);
}

function resetRhythmCycle(){
  arrestState.lastRhythmTime = new Date();
  arrestState.rhythmCheckCount += 1;
  arrestState.rhythmAlerted = false;
  arrestState.chargedAlerted = false;
}

function openEventModal(kind){
  const cfg = {
    rhythm: {title:'Log Rhythm', options: ARREST_RHYTHMS.map(r => ({label:r})), onPick:(label) => { logArrestEvent(`Rhythm — ${label}`); resetRhythmCycle(); }},
    shock: {title:'Log Shock', options: ARREST_SHOCK_J.map(j => ({label:j})), onPick:(label) => { arrestState.shockCount += 1; logArrestEvent(`Shock #${arrestState.shockCount} delivered (${label})`); resetRhythmCycle(); }},
    meds: {title:'Log Medication', options: ARREST_MEDS.map(m => ({label:m.label, sub:m.note})), onPick:(label) => {
        if(label.startsWith('Epinephrine')){ logEpiDose(); return; }
        if(label.startsWith('Amiodarone')) arrestState.amiodaroneCount += 1;
        logArrestEvent(label);
      }},
    airway: {title:'Log Airway', options: ARREST_AIRWAY.map(a => ({label:a})), onPick:(label) => logArrestEvent(label)},
    ivio: {title:'Log IV/IO Access', options: ARREST_IVIO.map(a => ({label:a})), onPick:(label) => logArrestEvent(`Access — ${label}`)},
    glucose: {title:'Log Blood Glucose', options: [{label:'Acquired (no reading entered)'}], onPick:() => { logArrestEvent('Blood glucose acquired'); markGlucoseAcquired(); }},
    other: {title:'Log Other Event', options: [], onPick:() => {}},
  }[kind];
  if(!cfg) return;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const card = document.createElement('div');
  card.className = 'drug-card';
  card.innerHTML = `<button class="close-btn">✕</button><h3>${cfg.title}</h3><div class="quick-modal-list"></div>
    <div style="margin-top:14px; display:flex; gap:8px;">
      <input type="text" class="text-input" id="quickDetailInput" placeholder="Custom / additional detail…">
      <button type="button" class="ghost-btn" id="quickLogBtn" style="white-space:nowrap;">Log</button>
    </div>`;
  const list = card.querySelector('.quick-modal-list');
  cfg.options.forEach(opt => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'quick-pick-btn';
    b.innerHTML = opt.sub ? `${opt.label}<br><span style="font-size:0.74rem;color:var(--sumi-soft);">${opt.sub}</span>` : opt.label;
    b.addEventListener('click', () => {
      cfg.onPick(opt.label);
      document.body.removeChild(backdrop);
      redrawArrestLog();
    });
    list.appendChild(b);
  });
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);
  const close = () => { if(document.body.contains(backdrop)) document.body.removeChild(backdrop); };
  card.querySelector('.close-btn').addEventListener('click', close);
  backdrop.addEventListener('click', (e) => { if(e.target === backdrop) close(); });
  card.querySelector('#quickLogBtn').addEventListener('click', () => {
    const v = card.querySelector('#quickDetailInput').value.trim();
    if(!v) return;
    logArrestEvent(kind === 'other' ? v : `${cfg.title.replace('Log ', '')} — ${v}`);
    if(kind === 'glucose') markGlucoseAcquired();
    close();
    redrawArrestLog();
  });
}

function markGlucoseAcquired(){
  arrestState.glucoseAcquired = true;
  arrestState.lastGlucoseTime = new Date();
  arrestState.glucoseAlerted = false;
}

// Weight-based equipment sizing quick reference. The IO needle color/site
// guidance in TFD's Vascular Access - EZ-IO protocol is given by insertion
// site + adult/pediatric, not a numeric weight table, so the weight
// breakpoints below are the standard EZ-IO manufacturer sizing guide, shown
// here for a fast visual/color cue — verify against your service's actual
// device and Broselow reference, not verbatim TFD protocol text.
function ioSizeInfo(kg){
  if(kg == null || isNaN(kg)) return null;
  if(kg < 3) return {label: 'Under 3 kg', swatch: '#9a9a9a', detail: 'EZ-IO not typically indicated at this weight — consider alternate access.'};
  if(kg < 40) return {label: 'Pink — 15 mm', swatch: '#e85d9c', detail: 'Pediatric, roughly 3–39 kg.'};
  return {label: 'Blue — 25 mm', swatch: '#2e6db4', detail: '≥40 kg, standard sites. Yellow (45 mm) if excessive tissue over the site.'};
}
function pedsEquipmentInfo(kg){
  if(kg == null || isNaN(kg) || kg >= 40) return null;
  const ett = (kg / 10 + 2.5).toFixed(1);
  const bvm = kg < 10 ? 'Infant mask' : (kg < 30 ? 'Child mask' : 'Small adult / child mask');
  return {ett, bvm};
}

function wireSizingPanel(){
  const toggleBtn = document.getElementById('sizingToggleBtn');
  const panel = document.getElementById('sizingPanel');
  const input = document.getElementById('sizingWeightInput');
  const unitBtns = [...document.querySelectorAll('#sizingUnitToggle .unit-btn')];
  const results = document.getElementById('sizingResults');
  let unit = 'lb';

  toggleBtn.addEventListener('click', () => panel.classList.toggle('hidden'));

  function renderResults(){
    const kg = state.vitals.weight;
    const io = ioSizeInfo(kg);
    if(!io){
      results.innerHTML = '<p class="meta-note">Enter a weight to see IO needle size and, if pediatric, tube/mask sizing.</p>';
      return;
    }
    const peds = pedsEquipmentInfo(kg);
    let html = `<div class="sizing-row"><span class="sizing-swatch" style="background:${io.swatch};"></span>
      <div><strong>IO Needle: ${io.label}</strong><div class="sizing-detail">${io.detail}</div></div></div>`;
    if(peds){
      html += `<div class="sizing-row"><span class="sizing-swatch" style="background:var(--indigo);"></span>
        <div><strong>Peds ET tube: ~${peds.ett} mm (uncuffed est.)</strong><div class="sizing-detail">BVM: ${peds.bvm} — general estimate, verify against your Broselow reference.</div></div></div>`;
    }
    results.innerHTML = html;
  }
  function refreshInput(){
    if(document.activeElement === input) return;
    input.value = kgToDisplayVal(state.vitals.weight, unit);
  }
  unitBtns.forEach(b => b.addEventListener('click', () => {
    unit = b.dataset.unit;
    unitBtns.forEach(x => x.classList.toggle('active', x === b));
    refreshInput();
  }));
  input.addEventListener('input', () => {
    const val = parseFloat(input.value);
    if(!isNaN(val) && val > 0){
      const kg = unit === 'kg' ? val : val / 2.20462;
      state.vitals.weight = kg;
      state.vitals.weightLb = unit === 'lb' ? val : kg * 2.20462;
    } else {
      state.vitals.weight = null;
      state.vitals.weightLb = null;
    }
    renderResults();
    refreshAfterVitalChange();
  });
  refreshInput();
  renderResults();
}

function redrawArrestLog(){
  const list = document.getElementById('arrestLogList');
  if(list){
    list.innerHTML = '';
    [...arrestState.log].reverse().forEach(entry => {
      const li = document.createElement('li');
      li.innerHTML = `<span>${entry.label}</span><span class="log-time">${fmtClock(entry.time)}</span>`;
      list.appendChild(li);
    });
  }
  updateMedControlReport();
  saveArrestState();
}

function tickArrest(){
  if(!arrestState.active) return;
  const now = Date.now();

  const elapsedEl = document.getElementById('arrestElapsed');
  if(elapsedEl) elapsedEl.textContent = fmtElapsedLong(now - arrestState.startTime.getTime());

  const cprMs = arrestState.cprAccumMs + (arrestState.cprRunning ? now - arrestState.cprSegStart : 0);
  const cprTimeEl = document.getElementById('cprTime');
  if(cprTimeEl) cprTimeEl.textContent = fmtElapsedShort(cprMs);
  const cprCountEl = document.getElementById('cprCount');
  if(cprCountEl) cprCountEl.textContent = `Cycles: ${arrestState.cprCycles}`;

  const epiMs = arrestState.lastEpiTime ? now - arrestState.lastEpiTime.getTime() : now - arrestState.startTime.getTime();
  const epiTimeEl = document.getElementById('epiTime');
  if(epiTimeEl) epiTimeEl.textContent = fmtElapsedShort(epiMs);
  const epiCountEl = document.getElementById('epiCount');
  if(epiCountEl) epiCountEl.textContent = `Doses: ${arrestState.epiCount} / max 4 — 1 mg IVP/IO ea.`;

  // Small quick-reference countdowns, always visible (not just when close to due)
  const epiDueEl = document.getElementById('arrestEpiDue');
  if(epiDueEl){
    if(arrestState.epiCount >= 4){
      epiDueEl.textContent = 'Epi: max total 4 mg given';
    } else if(arrestState.lastEpiTime){
      const remain = Math.max(0, 600000 - (now - arrestState.lastEpiTime.getTime()));
      epiDueEl.textContent = `${ordinal(arrestState.epiCount + 1)} Dose Due: ${fmtElapsedShort(remain)}`;
    } else {
      const remain = Math.max(0, 60000 - (now - arrestState.startTime.getTime()));
      epiDueEl.textContent = `${ordinal(1)} Dose Due: ${fmtElapsedShort(remain)}`;
    }
  }
  const rhythmDueEl = document.getElementById('arrestRhythmDue');
  if(rhythmDueEl){
    const remain = Math.max(0, 120000 - (now - arrestState.lastRhythmTime.getTime()));
    rhythmDueEl.textContent = `${ordinal(arrestState.rhythmCheckCount + 1)} Pulse Check Due: ${fmtElapsedShort(remain)}`;
  }

  // Blood glucose is a one-time check (part of the reversible-causes /
  // H's-and-T's workup in Asystole and PEA), not a repeating interval like
  // epi or rhythm checks — a single reminder, no fixed protocol timestamp
  // given in the source so this uses a reasonable 3-minute checkpoint.
  const glucoseDueEl = document.getElementById('arrestGlucoseDue');
  if(glucoseDueEl){
    if(arrestState.glucoseAcquired){
      glucoseDueEl.textContent = `Glucose: ✓ checked${arrestState.lastGlucoseTime ? ' ' + fmtClock(arrestState.lastGlucoseTime) : ''}`;
    } else {
      const remain = Math.max(0, 180000 - (now - arrestState.startTime.getTime()));
      if(remain <= 0){
        glucoseDueEl.textContent = 'Acquire blood glucose';
        if(!arrestState.glucoseAlerted){ arrestState.glucoseAlerted = true; vibrate(120); }
      } else {
        glucoseDueEl.textContent = `Glucose check due: ${fmtElapsedShort(remain)}`;
      }
    }
  }

  const rhythmMs = now - arrestState.lastRhythmTime.getTime();
  const banner = document.getElementById('arrestAlertBanner');
  if(banner){
    if(rhythmMs >= 120000){
      banner.textContent = 'Rhythm / pulse check + med admin / defib due now';
      banner.classList.remove('hidden');
      if(!arrestState.rhythmAlerted){ arrestState.rhythmAlerted = true; vibrate([250,100,250,100,250]); }
    } else if(rhythmMs >= 105000){
      banner.textContent = `Charge defibrillator — rhythm check in ${Math.ceil((120000-rhythmMs)/1000)}s`;
      banner.classList.remove('hidden');
      if(!arrestState.chargedAlerted){ arrestState.chargedAlerted = true; vibrate(150); }
    } else if(arrestState.lastEpiTime && (now - arrestState.lastEpiTime.getTime()) >= 600000){
      banner.textContent = 'Epinephrine due (repeat q10min)' + (arrestState.epiCount >= 4 ? ' — max total 4 mg already given' : '');
      banner.classList.remove('hidden');
      if(!arrestState.epiAlerted){ arrestState.epiAlerted = true; vibrate([200,100,200]); }
    } else if(!arrestState.lastEpiTime && (now - arrestState.startTime.getTime()) >= 60000){
      banner.textContent = 'First Epinephrine 1 mg dose due';
      banner.classList.remove('hidden');
      if(!arrestState.epiAlerted){ arrestState.epiAlerted = true; vibrate([200,100,200]); }
    } else {
      banner.classList.add('hidden');
    }
  }

  updateMedControlReport();
  saveArrestState();
}

function endArrestOperation(){
  if(!confirm('End this operation? This stops all timers and closes out the log.')) return;
  if(arrestState.cprRunning){
    arrestState.cprAccumMs += Date.now() - arrestState.cprSegStart;
    arrestState.cprRunning = false;
  }
  arrestState.active = false;
  arrestState.ended = true;
  arrestState.endTime = new Date();
  logArrestEvent('Operation ended');
  if(arrestTickTimer){ clearInterval(arrestTickTimer); arrestTickTimer = null; }
  saveArrestState();
  render();
}

// Live, natural-language radio report for a Medical Control consult —
// modeled on standard EMS radio-report structure (unit/complaint, downtime,
// interventions, meds, current status, request for orders) adapted for a
// cardiac arrest OLMC call. Written as short spoken lines rather than one
// dense paragraph so it reads naturally over the air.
function buildMedControlReport(){
  const s = arrestState;
  if(!s.startTime) return '';
  const now = new Date();
  const elapsedMin = Math.max(0, Math.round((now - s.startTime) / 60000));

  const rhythmEntries = s.log.filter(e => e.label.startsWith('Rhythm — '));
  const lastRhythm = rhythmEntries.length ? rhythmEntries[rhythmEntries.length - 1].label.replace('Rhythm — ', '') : null;
  const roscNoted = lastRhythm && /ROSC/i.test(lastRhythm);

  const airwayEntries = s.log.filter(e => ARREST_AIRWAY.includes(e.label));
  const lastAirway = airwayEntries.length ? airwayEntries[airwayEntries.length - 1].label : null;

  const accessEntries = s.log.filter(e => e.label.startsWith('Access — '));
  const lastAccess = accessEntries.length ? accessEntries[accessEntries.length - 1].label.replace('Access — ', '') : null;

  const lines = [];
  lines.push('Medic to Medical Control, requesting orders on a working cardiac arrest.');
  lines.push(`Patient down approximately ${elapsedMin} minute${elapsedMin === 1 ? '' : 's'}, ${lastRhythm ? `found in ${lastRhythm}.` : 'rhythm currently being assessed.'}`);
  lines.push(s.cprCycles > 0 ? `CPR in progress, ${s.cprCycles} cycle${s.cprCycles === 1 ? '' : 's'} completed.` : 'CPR just initiated.');
  if(lastAirway) lines.push(`Airway secured — ${lastAirway}.`);
  if(lastAccess) lines.push(`IV/IO access obtained.`);
  if(s.epiCount > 0) lines.push(`Epinephrine given, ${s.epiCount} dose${s.epiCount === 1 ? '' : 's'}, one milligram IV push or IO each.`);
  if(s.amiodaroneCount > 0) lines.push(`Amiodarone given, ${s.amiodaroneCount} dose${s.amiodaroneCount === 1 ? '' : 's'}.`);
  if(s.shockCount > 0) lines.push(`${s.shockCount} defibrillation${s.shockCount === 1 ? '' : 's'} delivered.`);
  if(s.glucoseAcquired) lines.push('Blood glucose checked.');
  lines.push(roscNoted ? 'Currently with a perfusing rhythm, monitoring closely.' : 'Currently no return of spontaneous circulation.');
  lines.push('Requesting orders to continue resuscitation, or to terminate efforts.');
  return lines.join('\n');
}

function updateMedControlReport(){
  const box = document.getElementById('medControlReport');
  if(!box) return;
  box.textContent = buildMedControlReport();
}

function buildArrestReportText(){
  const s = arrestState;
  const lines = [];
  lines.push('MEDPATH — Arrest Run Log');
  lines.push(`Started: ${s.startTime.toLocaleString()}`);
  if(s.endTime) lines.push(`Ended:   ${s.endTime.toLocaleString()}`);
  if(s.endTime) lines.push(`Total duration: ${fmtElapsedLong(s.endTime - s.startTime)}`);
  lines.push(`CPR active time: ${fmtElapsedShort(s.cprAccumMs)}  |  CPR cycles: ${s.cprCycles}`);
  lines.push(`Epinephrine doses: ${s.epiCount}  |  Shocks delivered: ${s.shockCount}  |  Amiodarone doses: ${s.amiodaroneCount}`);
  lines.push('');
  lines.push('Time         Elapsed   Event');
  s.log.forEach(e => {
    const elapsed = fmtElapsedLong(e.time - s.startTime);
    lines.push(`${fmtClock(e.time).padEnd(12)} ${elapsed}   ${e.label}`);
  });
  lines.push('');
  lines.push('Generated by MEDPATH — verify every entry against the monitor/defibrillator record before finalizing documentation. MEDPATH has no direct integration with ePCR software (e.g. ESO); copy/paste this log into the appropriate narrative or times fields. Reference tool only, not a substitute for official documentation.');
  return lines.join('\n');
}

function renderArrestSummary(){
  const body = document.getElementById('arrestSummaryBody');
  const s = arrestState;
  body.innerHTML = `
    <table class="arrest-summary-table">
      <tr><td>Started</td><td>${s.startTime.toLocaleString()}</td></tr>
      <tr><td>Ended</td><td>${s.endTime.toLocaleString()}</td></tr>
      <tr><td>Duration</td><td>${fmtElapsedLong(s.endTime - s.startTime)}</td></tr>
      <tr><td>CPR active time</td><td>${fmtElapsedShort(s.cprAccumMs)} (${s.cprCycles} cycles)</td></tr>
      <tr><td>Epinephrine</td><td>${s.epiCount} dose(s)</td></tr>
      <tr><td>Shocks</td><td>${s.shockCount}</td></tr>
      <tr><td>Amiodarone</td><td>${s.amiodaroneCount} dose(s)</td></tr>
      <tr><td>Total events logged</td><td>${s.log.length}</td></tr>
    </table>
    <div class="run-report-box">${buildArrestReportText().replace(/</g,'&lt;')}</div>
  `;
  document.getElementById('downloadLogBtn').addEventListener('click', () => downloadTextFile(buildArrestReportText(), `medpath-arrest-log-${dateStamp(s.startTime)}.txt`));
  document.getElementById('newOpBtn').addEventListener('click', () => {
    arrestState.ended = false;
    arrestState.active = false;
    render();
  });
}

// Quick-jump list to the actual arrest protocol steps (adult, then
// pediatric) so it's fast to flip back and forth for reference between
// calls without re-navigating the whole chief-complaint flow.
const ARREST_PROTOCOL_IDS = [
  'asystole', 'pea', 'vfib_pulseless_vtach', 'maternal_arrest', 'trauma_arrest',
  'pediatric_pulseless_arrest',
];
function renderArrestProtocolLinks(containerId){
  const wrap = document.getElementById(containerId);
  if(!wrap) return;
  wrap.innerHTML = '';
  ARREST_PROTOCOL_IDS.forEach(id => {
    const proto = protocolById(id);
    if(!proto) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cc-item';
    btn.innerHTML = `<span>${proto.title}</span><span class="tag">${proto.demographic}</span>`;
    btn.addEventListener('click', () => {
      state.chosenDemographic = proto.demographic;
      state.chosenTopicKey = Object.keys(state.topics).find(k =>
        state.topics[k].adult === proto.id || state.topics[k].pediatric === proto.id);
      beginProtocolRun(proto.id);
      render();
    });
    wrap.appendChild(btn);
  });
}

// ---------- Boot ----------
(async function boot(){
  try{
    await loadData();
    loadArrestState();
    // Only resume straight into the arrest screen while an operation is still
    // running. A finished operation's summary stays reachable via Run An Arrest,
    // but the app always starts on the Home screen.
    state.step = arrestState.active && !arrestState.ended ? 'arrest' : 'home';
    render();
    document.getElementById('connStatus').classList.toggle('offline', !navigator.onLine);
    window.addEventListener('online', () => document.getElementById('connStatus').classList.remove('offline'));
    window.addEventListener('offline', () => document.getElementById('connStatus').classList.add('offline'));
  }catch(err){
    app.innerHTML = `<p style="padding:20px;color:#a33;">Failed to load protocol data: ${err.message}</p>`;
    console.error(err);
  }
})();

// ---------- PWA service worker ----------
if('serviceWorker' in navigator){
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(console.error);
  });
}

// ---------- ER Report ----------
// Builds a radio/phone report for the receiving ER from dropdown fields.
// Format is a generic composite of common EMS report structures (unit/ETA,
// age/sex/chief complaint, mental status, vitals, history, treatment, plus
// MIST-style mechanism for trauma). Local hospital or online med control may
// want a different order -- the script box is editable for that reason.
const ER_TYPES = [
  ['medical','Medical'],
  ['mvc','Trauma - vehicle crash / pedestrian / motorcycle'],
  ['trauma','Trauma - fall / penetrating / other'],
  ['stemi','STEMI alert'],
  ['stroke','Stroke alert'],
  ['arrest','Cardiac arrest / ROSC'],
  ['sepsis','Sepsis alert']
];
const ER_TYPE_PHRASE = {
  medical:'medical patient', mvc:'trauma patient, motor vehicle crash', trauma:'trauma patient',
  stemi:'STEMI alert', stroke:'stroke alert', arrest:'cardiac arrest patient', sepsis:'possible sepsis patient'
};
const sel = (...a) => a.map(x => [x,x]);
const ER_SECTIONS = [
  { key:'unit', title:'Unit, Hospital & ETA', types:null, fields:[
    {id:'hospital', label:'Receiving hospital', kind:'text', placeholder:'e.g. St. Vincent'},
    {id:'unit', label:'Your unit / crew', kind:'text', placeholder:'e.g. Medic 5, paramedic'},
    {id:'eta', label:'ETA', kind:'select', options:[['less than 2 minutes','Under 2 min'],['2 minutes','2 min'],['3 minutes','3 min'],['4 minutes','4 min'],['5 minutes','5 min'],['6 minutes','6 min'],['7 minutes','7 min'],['8 minutes','8 min'],['10 minutes','10 min'],['12 minutes','12 min'],['15 minutes','15 min'],['20 minutes','20 min'],['25 minutes','25 min'],['30 minutes','30 min'],['over 30 minutes','Over 30 min']]},
    {id:'priority', label:'Patient condition', kind:'select', options:[['stable','Stable'],['urgent','Urgent'],['critical and unstable','Critical / unstable']]}
  ]},
  { key:'patient', title:'Patient', types:null, fields:[
    {id:'age', label:'Age', kind:'number', placeholder:'e.g. 54'},
    {id:'ageUnit', label:'Age unit', kind:'select', options:sel('years','months','weeks','days'), def:'years'},
    {id:'sex', label:'Sex', kind:'select', options:[['male','Male'],['female','Female']]},
    {id:'weight', label:'Weight (kg, optional - peds)', kind:'number', placeholder:'kg'},
    {id:'cc', label:'Chief complaint', kind:'text', placeholder:'e.g. chest pain x 2 hours'}
  ]},
  { key:'crash', title:'Crash Details (MIST - Mechanism)', types:['mvc'], fields:[
    {id:'vehicle', label:'Patient was in / on', kind:'select', options:sel('Car','SUV / truck','Van','Semi / commercial vehicle','Bus','Motorcycle','Bicycle','ATV / UTV','Pedestrian struck')},
    {id:'speed', label:'Estimated speed at impact', kind:'select', options:[['unknown speed','Unknown'],['stationary / parked','Stationary'],['under 15 mph','Under 15 mph'],['15 to 25 mph','15-25 mph'],['25 to 35 mph','25-35 mph'],['35 to 45 mph','35-45 mph'],['45 to 55 mph','45-55 mph'],['55 to 65 mph','55-65 mph'],['65 to 75 mph','65-75 mph'],['over 75 mph','Over 75 mph']]},
    {id:'impact', label:'Where the vehicle was hit', kind:'select', options:[['frontal','Front / head-on'],['rear-end','Rear'],['driver-side','Driver side (T-bone)'],['passenger-side','Passenger side (T-bone)'],['rollover','Rollover'],['multiple impacts','Multiple impacts'],['side-swipe','Side-swipe'],['unknown point of','Unknown']]},
    {id:'seat', label:'Patient seat position', kind:'select', options:[['driver','Driver'],['front passenger','Front passenger'],['rear driver-side passenger','Rear - driver side'],['rear passenger-side passenger','Rear - passenger side'],['rear center passenger','Rear - center'],['motorcycle rider','Motorcycle rider'],['bicyclist','Bicyclist'],['pedestrian','Pedestrian']]},
    {id:'restraint', label:'Seatbelt / helmet', kind:'select', options:[['seatbelt worn, lap and shoulder','Belted - lap & shoulder'],['lap belt only','Lap belt only'],['NO seatbelt','Unrestrained'],['in a child safety seat','Child safety seat'],['helmet worn','Helmet worn'],['NO helmet','No helmet'],['restraint use unknown','Unknown']]},
    {id:'airbags', label:'Airbags', kind:'select', options:[['front airbags deployed','Front deployed'],['side or curtain airbags deployed','Side / curtain deployed'],['front and side airbags deployed','Front + side deployed'],['airbags NOT deployed','Not deployed'],['vehicle has no airbags','Vehicle has none'],['airbag status unknown','Unknown']]},
    {id:'intrusion', label:'Vehicle intrusion', kind:'select', options:[['no','None'],['under 12 inches','Under 12 in'],['12 inches or more at the patient\'s seat','12+ in at patient\'s seat'],['18 inches or more elsewhere in the vehicle','18+ in elsewhere'],['unknown','Unknown']]},
    {id:'damage', label:'Steering wheel / windshield', kind:'select', options:[['steering wheel deformed','Steering wheel deformed'],['windshield starred','Windshield starred'],['steering wheel deformed and windshield starred','Both'],['none noted','None']]},
    {id:'ejected', label:'Ejection', kind:'select', options:[['not ejected','Not ejected'],['partially ejected','Partial'],['completely ejected','Complete']]},
    {id:'extricated', label:'Extrication', kind:'select', options:[['no extrication needed','None'],['extrication under 20 minutes','Under 20 min'],['extrication over 20 minutes','Over 20 min']]},
    {id:'fatality', label:'Fatality in same vehicle', kind:'select', options:[['yes, another occupant is deceased','Yes'],['no','No']]},
    {id:'scene', label:'Patient at scene', kind:'select', options:[['found ambulatory','Ambulatory on scene'],['found in vehicle, unable to self-extricate','Entrapped / in vehicle'],['found down on the roadway','Found down outside vehicle']]},
    {id:'locScene', label:'Loss of consciousness', kind:'select', options:[['no loss of consciousness','None'],['brief loss of consciousness','Brief'],['prolonged loss of consciousness','Prolonged'],['loss of consciousness unknown','Unknown']]},
    {id:'numPts', label:'Number of patients in crash', kind:'select', options:sel('1','2','3','4','5','6 or more')}
  ]},
  { key:'mech', title:'Mechanism (MIST - Mechanism)', types:['trauma'], fields:[
    {id:'mechanism', label:'Mechanism of injury', kind:'select', options:[['ground-level fall','Fall - ground level'],['fall under 10 feet','Fall - under 10 ft'],['fall of 10 to 20 feet','Fall - 10-20 ft'],['fall over 20 feet','Fall - over 20 ft'],['gunshot wound','Gunshot wound'],['stab wound','Stab wound'],['assault','Assault'],['burn','Burn'],['crush injury','Crush injury'],['sports injury','Sports injury'],['other mechanism','Other']]},
    {id:'mechDetail', label:'Details (height, # wounds, weapon, time)', kind:'text', placeholder:'e.g. fell from ladder, struck head'},
    {id:'locScene', label:'Loss of consciousness', kind:'select', options:[['no loss of consciousness','None'],['brief loss of consciousness','Brief'],['prolonged loss of consciousness','Prolonged'],['loss of consciousness unknown','Unknown']]}
  ]},
  { key:'inj', title:'Injuries (MIST - Injuries)', types:['mvc','trauma'], fields:[
    {id:'injuries', label:'Injured areas', kind:'multi', options:sel('Head','Face','Neck','Chest','Abdomen','Pelvis','Back / spine','Upper extremity','Lower extremity','Open fracture','Amputation','Burns','Penetrating wound')},
    {id:'injDetail', label:'Injury details', kind:'text', placeholder:'e.g. deformed L femur, seatbelt sign'},
    {id:'bleeding', label:'Bleeding', kind:'select', options:[['no significant bleeding','None'],['bleeding controlled','Controlled'],['uncontrolled bleeding','Uncontrolled']]},
    {id:'spine', label:'Spinal motion restriction', kind:'select', options:[['spinal motion restriction applied','Applied'],['spinal motion restriction not indicated','Not indicated']]}
  ]},
  { key:'mental', title:'Mental Status', types:null, fields:[
    {id:'loc', label:'Level of consciousness', kind:'select', options:[['alert and oriented times four','A&O x4'],['alert and oriented times three','A&O x3'],['alert and oriented times two','A&O x2'],['alert and oriented times one','A&O x1'],['alert but confused','Alert, confused'],['responsive to voice only','Voice only'],['responsive to pain only','Pain only'],['unresponsive','Unresponsive']]},
    {id:'gcs', label:'GCS', kind:'select', options:sel('15','14','13','12','11','10','9','8','7','6','5','4','3')},
    {id:'pupils', label:'Pupils', kind:'select', options:[['pupils equal and reactive','PERRL'],['pupils unequal','Unequal'],['pupils fixed and dilated','Fixed / dilated'],['pupils pinpoint','Pinpoint'],['pupils sluggish','Sluggish']]}
  ]},
  { key:'vitals', title:'Vitals', types:null, fields:[
    {id:'bp', label:'Blood pressure', kind:'text', placeholder:'120/80'},
    {id:'hr', label:'Heart rate', kind:'number', placeholder:'bpm'},
    {id:'rr', label:'Respiratory rate', kind:'number', placeholder:'/min'},
    {id:'spo2', label:'SpO2 (%)', kind:'number', placeholder:'%'},
    {id:'o2', label:'Oxygen / airway', kind:'select', options:[['on room air','Room air'],['on nasal cannula','Nasal cannula'],['on a non-rebreather','Non-rebreather'],['on CPAP','CPAP'],['assisted with BVM','BVM'],['with a supraglottic airway','Supraglottic airway'],['intubated','Intubated']]},
    {id:'etco2', label:'EtCO2', kind:'number', placeholder:'mmHg'},
    {id:'glucose', label:'Blood glucose', kind:'number', placeholder:'mg/dL'},
    {id:'temp', label:'Temperature (F)', kind:'number', placeholder:'F'},
    {id:'pain', label:'Pain (0-10)', kind:'select', options:sel('0','1','2','3','4','5','6','7','8','9','10')},
    {id:'rhythm', label:'Cardiac rhythm', kind:'select', options:[['normal sinus rhythm','Normal sinus'],['sinus tachycardia','Sinus tach'],['sinus bradycardia','Sinus brady'],['atrial fibrillation','A-fib'],['atrial flutter','A-flutter'],['SVT','SVT'],['ventricular tachycardia','V-tach'],['ventricular fibrillation','V-fib'],['PEA','PEA'],['asystole','Asystole'],['paced rhythm','Paced'],['see 12-lead','See 12-lead']]}
  ]},
  { key:'stemi', title:'STEMI Details', types:['stemi'], fields:[
    {id:'onset', label:'Symptom onset', kind:'text', placeholder:'e.g. 45 minutes ago'},
    {id:'stemiLoc', label:'12-lead findings', kind:'select', options:[['anterior STEMI','Anterior'],['inferior STEMI','Inferior'],['lateral STEMI','Lateral'],['posterior STEMI','Posterior'],['septal STEMI','Septal'],['inferior STEMI with possible right ventricular involvement','Inferior + possible RV'],['non-diagnostic 12-lead','Non-diagnostic']]},
    {id:'ecgNote', label:'Leads / details', kind:'text', placeholder:'e.g. ST elevation II, III, aVF'},
    {id:'asa', label:'Aspirin', kind:'select', options:[['aspirin given','Given'],['aspirin not given, allergy','Not given - allergy'],['aspirin not given, patient already took a dose','Not given - already took'],['aspirin not given','Not given']]},
    {id:'ntg', label:'Nitroglycerin', kind:'select', options:[['nitroglycerin given','Given'],['nitroglycerin held for low blood pressure','Held - low BP'],['nitroglycerin held, possible right ventricular involvement','Held - possible RV'],['nitroglycerin not given','Not given']]},
    {id:'cath', label:'Cath lab', kind:'select', options:[['requesting cath lab activation','Request activation'],['cath lab activation not requested','Not requested']]},
    {id:'ecgSent', label:'12-lead transmitted', kind:'select', options:[['12-lead transmitted','Yes'],['12-lead not transmitted','No'],['unable to transmit 12-lead','Unable']]}
  ]},
  { key:'stroke', title:'Stroke Details', types:['stroke'], fields:[
    {id:'lkw', label:'Last known well', kind:'text', placeholder:'e.g. 14:30 today'},
    {id:'strokeScreen', label:'Stroke screen', kind:'select', options:[['BE-FAST positive','BE-FAST positive'],['Cincinnati stroke scale positive','Cincinnati positive'],['stroke screen negative','Screen negative']]},
    {id:'deficits', label:'Deficits', kind:'multi', options:sel('Facial droop','Left arm drift','Right arm drift','Left leg weakness','Right leg weakness','Slurred speech','Aphasia','Vision change','Balance / ataxia','Gaze deviation','Severe headache')},
    {id:'strokeNote', label:'Other details', kind:'text', placeholder:'e.g. witnessed onset, seizure activity'}
  ]},
  { key:'arrest', title:'Cardiac Arrest Details', types:['arrest'], fields:[
    {id:'witness', label:'Arrest witnessed', kind:'select', options:[['witnessed by bystander','By bystander'],['witnessed by EMS','By EMS'],['unwitnessed','Unwitnessed']]},
    {id:'byCpr', label:'Bystander CPR', kind:'select', options:[['bystander CPR performed','Yes'],['no bystander CPR','No'],['bystander CPR unknown','Unknown']]},
    {id:'initRhythm', label:'Initial rhythm', kind:'select', options:[['VF or pulseless VT','VF / pVT'],['PEA','PEA'],['asystole','Asystole'],['unknown','Unknown']]},
    {id:'downtime', label:'Estimated downtime', kind:'text', placeholder:'e.g. 12 minutes to ROSC'},
    {id:'shocks', label:'Shocks delivered', kind:'select', options:sel('0','1','2','3','4','5','6 or more')},
    {id:'epi', label:'Epinephrine doses', kind:'select', options:sel('0','1','2','3','4 or more')},
    {id:'arrAirway', label:'Airway', kind:'select', options:[['BVM only','BVM only'],['supraglottic airway in place','Supraglottic'],['intubated','Intubated']]},
    {id:'rosc', label:'Status', kind:'select', options:[['ROSC achieved','ROSC achieved'],['ROSC achieved, then re-arrested','ROSC then re-arrested'],['no ROSC, CPR ongoing','No ROSC - CPR ongoing']]},
    {id:'roscTime', label:'Time of ROSC', kind:'text', placeholder:'e.g. 15:42'}
  ]},
  { key:'sepsis', title:'Sepsis Details', types:['sepsis'], fields:[
    {id:'source', label:'Suspected source', kind:'select', options:[['respiratory or pneumonia','Respiratory'],['urinary','Urinary'],['abdominal','Abdominal'],['skin or wound','Skin / wound'],['unknown source','Unknown']]},
    {id:'sepFind', label:'Screening findings', kind:'multi', options:sel('Fever','Hypothermia','Heart rate over 90','Respiratory rate over 20','Systolic BP under 100','Altered mental status','Hypotension not fluid responsive')},
    {id:'sepNote', label:'Other details', kind:'text', placeholder:'e.g. recent surgery, immunocompromised'}
  ]},
  { key:'history', title:'History', types:null, fields:[
    {id:'allergies', label:'Allergies', kind:'text', placeholder:'NKDA or list'},
    {id:'meds', label:'Medications', kind:'text', placeholder:'pertinent meds'},
    {id:'pmh', label:'Past medical history', kind:'text', placeholder:'pertinent history'},
    {id:'thinners', label:'Blood thinners', kind:'select', options:[['on blood thinners','Yes - anticoagulant'],['on antiplatelet only','Antiplatelet only'],['not on blood thinners','No']]},
    {id:'lastOral', label:'Last oral intake', kind:'text', placeholder:'optional'}
  ]},
  { key:'tx', title:'Treatment & Response', types:null, fields:[
    {id:'tx', label:'Treatments given', kind:'multi', options:sel('Oxygen','IV access','IO access','Cardiac monitor','12-lead ECG','Aspirin','Nitroglycerin','Albuterol / DuoNeb','Epinephrine','Naloxone','Dextrose / glucagon','Fluid bolus','Pain medication','Antiemetic','Sedation','Spinal motion restriction','Bleeding control / tourniquet','Pelvic binder','Needle decompression','Splinting','CPAP','Advanced airway','Defibrillation / cardioversion','Pacing')},
    {id:'txOther', label:'Other treatments / details', kind:'text', placeholder:'e.g. 1 L NS running'},
    {id:'response', label:'Response to treatment', kind:'select', options:[['improved','Improved'],['no change','No change'],['worsened','Worsened'],['not applicable','N/A']]},
    {id:'notes', label:'Anything else for the ER', kind:'text', placeholder:'requests, scene info, family on board...'}
  ]}
];

const erState = { type:'medical', f:{}, scriptShown:false };
try{ const p = JSON.parse(localStorage.getItem('medpath_er_prefs') || '{}'); if(p.hospital) erState.f.hospital = p.hospital; if(p.unit) erState.f.unit = p.unit; }catch(e){}
function erSave(){ try{ localStorage.setItem('medpath_er_prefs', JSON.stringify({hospital: erState.f.hospital||'', unit: erState.f.unit||''})); }catch(e){} }
function erVal(id){ const v = erState.f[id]; return Array.isArray(v) ? v : (v == null ? '' : String(v).trim()); }
function erListJoin(arr){
  if(arr.length <= 1) return arr.join('');
  if(arr.length === 2) return arr.join(' and ');
  return arr.slice(0,-1).join(', ') + ', and ' + arr[arr.length-1];
}
function erLc(s){ return (s && !/^[A-Z]{2}/.test(s)) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
function erCap(s){ return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
function erSectionVisible(sec){ return !sec.types || sec.types.includes(erState.type); }

function erBuildScript(){
  const v = erVal, t = erState.type, out = [];
  out.push(`${v('hospital') || 'Receiving hospital'}, this is ${v('unit') || 'EMS unit'}.`);

  const age = v('age') ? `${v('age')}-${(v('ageUnit') || 'years').replace(/s$/,'')}-old` : '';
  const who = [age, v('sex')].filter(Boolean).join(' ');
  const pri = v('priority') ? `${v('priority')} ` : '';
  out.push(`We are en route with a ${who ? who + ', ' : ''}${pri}${ER_TYPE_PHRASE[t]}${v('eta') ? ', ETA ' + v('eta') : ''}.`);
  if(v('weight')) out.push(`Estimated weight ${v('weight')} kilograms.`);
  if(v('cc')) out.push(`Chief complaint: ${v('cc')}.`);

  if(t === 'mvc'){
    const mech = [v('vehicle'), v('impact') && `${v('impact')} impact`, v('speed') && (/^(unknown|stationary)/.test(v('speed')) ? v('speed') : `estimated ${v('speed')}`)].filter(Boolean);
    out.push(`Mechanism: ${mech.length ? mech.join(', ') : 'vehicle crash'}.` + (v('seat') ? ` Patient was the ${v('seat')}.` : ''));
    const bits = [v('restraint'), v('airbags'), v('intrusion') && `intrusion: ${v('intrusion')}`, v('damage'), v('ejected'),
      v('extricated'), v('fatality') && `fatality in same vehicle: ${v('fatality')}`, v('scene'), v('locScene')].filter(Boolean);
    if(bits.length) out.push(bits.map(erCap).join('. ') + '.');
    if(v('numPts')) out.push(`${v('numPts')} patient(s) from this crash.`);
  }
  if(t === 'trauma'){
    const bits = [v('mechanism') && `Mechanism: ${v('mechanism')}`, v('mechDetail'), erCap(v('locScene'))].filter(Boolean);
    if(bits.length) out.push(bits.join('. ') + '.');
  }
  if(t === 'mvc' || t === 'trauma'){
    const inj = erVal('injuries');
    const bits = [inj.length && `Injuries: ${erListJoin(inj.map(erLc))}`, v('injDetail'), erCap(v('bleeding')), erCap(v('spine'))].filter(Boolean);
    if(bits.length) out.push(bits.join('. ') + '.');
  }
  if(t === 'stemi'){
    const bits = [v('onset') && `Onset ${v('onset')}`, v('stemiLoc') && `12-lead shows ${v('stemiLoc')}`, v('ecgNote'), v('ecgSent'), v('asa'), v('ntg'), v('cath')].filter(Boolean);
    if(bits.length) out.push(bits.map(erCap).join('. ') + '.');
  }
  if(t === 'stroke'){
    const d = erVal('deficits');
    const bits = [v('lkw') && `Last known well ${v('lkw')}`, v('strokeScreen'), d.length && `Deficits: ${erListJoin(d.map(erLc))}`, v('strokeNote')].filter(Boolean);
    if(bits.length) out.push(bits.map(erCap).join('. ') + '.');
  }
  if(t === 'arrest'){
    const bits = [v('witness') && `Arrest ${v('witness')}`, v('byCpr'), v('initRhythm') && `initial rhythm ${v('initRhythm')}`,
      v('downtime') && `downtime ${v('downtime')}`, v('shocks') && `${v('shocks')} shock(s) delivered`, v('epi') && `${v('epi')} epinephrine dose(s)`,
      v('arrAirway') && `airway: ${v('arrAirway')}`, v('rosc'), v('roscTime') && `time of ROSC ${v('roscTime')}`].filter(Boolean);
    if(bits.length) out.push(bits.map(erCap).join('. ') + '.');
  }
  if(t === 'sepsis'){
    const f = erVal('sepFind');
    const bits = [v('source') && `Suspected source: ${v('source')}`, f.length && `Findings: ${erListJoin(f.map(erLc))}`, v('sepNote')].filter(Boolean);
    if(bits.length) out.push(bits.join('. ') + '.');
  }

  const mental = [v('loc') && `Patient is ${v('loc')}`, v('gcs') && `GCS ${v('gcs')}`, v('pupils')].filter(Boolean);
  if(mental.length) out.push(mental.join(', ') + '.');

  const vit = [];
  if(v('bp')) vit.push(`blood pressure ${v('bp')}`);
  if(v('hr')) vit.push(`heart rate ${v('hr')}`);
  if(v('rr')) vit.push(`respirations ${v('rr')}`);
  if(v('spo2')) vit.push(`SpO2 ${v('spo2')} percent${v('o2') ? ' ' + v('o2') : ''}`);
  else if(v('o2')) vit.push(v('o2'));
  if(v('etco2')) vit.push(`EtCO2 ${v('etco2')}`);
  if(v('glucose')) vit.push(`glucose ${v('glucose')}`);
  if(v('temp')) vit.push(`temperature ${v('temp')}`);
  if(v('pain')) vit.push(`pain ${v('pain')} out of 10`);
  if(vit.length) out.push(`Vitals: ${vit.join(', ')}.`);
  if(v('rhythm')) out.push(`Rhythm: ${v('rhythm')}.`);

  const hx = [v('allergies') && `Allergies: ${v('allergies')}`, v('meds') && `Medications: ${v('meds')}`,
    v('pmh') && `History: ${v('pmh')}`, erCap(v('thinners')), v('lastOral') && `Last oral intake ${v('lastOral')}`].filter(Boolean);
  if(hx.length) out.push(hx.join('. ') + '.');

  const tx = erVal('tx');
  const txBits = [];
  if(tx.length) txBits.push(erListJoin(tx.map(erLc)));
  if(v('txOther')) txBits.push(v('txOther'));
  if(txBits.length) out.push(`Treatment so far: ${txBits.join(', ')}.`);
  if(v('response')) out.push(`Response to treatment: ${v('response')}.`);
  if(v('notes')) out.push(`${v('notes').replace(/[.!]+$/,'')}.`);

  out.push('Any questions or orders for us?');
  return out.join(' ');
}

// Cleaner layout: the detailed ER_SECTIONS are merged into a few cards, and
// rarely-needed fields sit behind a "More" toggle so the screen stays short.
const ER_GROUPS = [
  { title:'Basics', keys:['unit','patient'], open:true },
  { title:'Mechanism & injuries', keys:['crash','mech','inj'] },
  { title:'STEMI details', keys:['stemi'] },
  { title:'Stroke details', keys:['stroke'] },
  { title:'Cardiac arrest details', keys:['arrest'] },
  { title:'Sepsis details', keys:['sepsis'] },
  { title:'Mental status & vitals', keys:['mental','vitals'] },
  { title:'History & treatment', keys:['history','tx'] }
];
// Fields tucked behind "More" (still included in the script when filled in).
const ER_MORE = new Set(['weight','numPts','damage','fatality','scene','locScene','etco2','temp','pain','pupils','lastOral','ecgSent','strokeNote','sepNote','roscTime','byCpr','epi','shocks']);
const ER_SKIP = new Set(['ageUnit']); // rendered inline with age
const ER_CHEVRON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';

function renderERReport(){
  app.innerHTML = '';
  addBackBtn(goHome);

  const head = document.createElement('div'); head.className = 'er-head';
  const h = document.createElement('h2'); h.className = 'step-title'; h.textContent = 'ER Report';
  const clearBtn = document.createElement('button'); clearBtn.type = 'button'; clearBtn.className = 'er-clear'; clearBtn.textContent = 'Clear';
  head.appendChild(h); head.appendChild(clearBtn);
  app.appendChild(head);

  const pills = document.createElement('div'); pills.className = 'er-pills'; pills.setAttribute('role','tablist');
  const SHORT = {medical:'Medical', mvc:'Vehicle crash', trauma:'Other trauma', stemi:'STEMI', stroke:'Stroke', arrest:'Arrest / ROSC', sepsis:'Sepsis'};
  ER_TYPES.forEach(([k]) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'er-pill' + (k === erState.type ? ' on' : '');
    b.textContent = SHORT[k]; b.dataset.type = k;
    b.addEventListener('click', () => {
      erState.type = k;
      pills.querySelectorAll('.er-pill').forEach(p => p.classList.toggle('on', p.dataset.type === k));
      buildCards(); refreshScript();
    });
    pills.appendChild(b);
  });
  app.appendChild(pills);

  const cardsWrap = document.createElement('div'); cardsWrap.className = 'er-cards';
  app.appendChild(cardsWrap);

  const scriptCard = document.createElement('div'); scriptCard.className = 'er-script-card hidden';
  const scriptLabel = document.createElement('p'); scriptLabel.className = 'er-label'; scriptLabel.textContent = 'Script';
  const scriptBox = document.createElement('textarea'); scriptBox.className = 'er-script'; scriptBox.rows = 9;
  const copyBtn = document.createElement('button'); copyBtn.type = 'button'; copyBtn.className = 'er-copy'; copyBtn.textContent = 'Copy script';
  scriptCard.appendChild(scriptLabel); scriptCard.appendChild(scriptBox); scriptCard.appendChild(copyBtn);
  app.appendChild(scriptCard);

  const bar = document.createElement('div'); bar.className = 'er-bar';
  const genBtn = document.createElement('button'); genBtn.type = 'button'; genBtn.className = 'er-generate'; genBtn.textContent = 'Generate script';
  bar.appendChild(genBtn);
  app.appendChild(bar);

  function refreshScript(){ if(erState.scriptShown) scriptBox.value = erBuildScript(); }
  const isFilled = fl => { const x = erVal(fl.id); return Array.isArray(x) ? x.length > 0 : !!x; };

  function buildField(fl, onChange){
    const wrap = document.createElement('div');
    wrap.className = 'er-field' + (fl.kind === 'multi' ? ' er-field-wide' : '');
    const lab = document.createElement('label'); lab.className = 'er-label'; lab.textContent = fl.label;
    wrap.appendChild(lab);
    if(erState.f[fl.id] === undefined && fl.def) erState.f[fl.id] = fl.def;

    if(fl.kind === 'select'){
      const s = document.createElement('select'); s.className = 'er-select';
      const blank = document.createElement('option'); blank.value = ''; blank.textContent = '—'; s.appendChild(blank);
      fl.options.forEach(([val,text]) => { const o = document.createElement('option'); o.value = val; o.textContent = text; s.appendChild(o); });
      s.value = erVal(fl.id);
      s.addEventListener('change', () => { erState.f[fl.id] = s.value; onChange(); });
      wrap.appendChild(s);
    } else if(fl.kind === 'multi'){
      const chips = document.createElement('div'); chips.className = 'er-chips';
      const cur = new Set(erVal(fl.id));
      fl.options.forEach(([val,text]) => {
        const c = document.createElement('button'); c.type = 'button'; c.className = 'er-chip' + (cur.has(val) ? ' on' : ''); c.textContent = text;
        c.addEventListener('click', () => {
          if(cur.has(val)) cur.delete(val); else cur.add(val);
          c.classList.toggle('on', cur.has(val));
          erState.f[fl.id] = fl.options.map(o => o[0]).filter(x => cur.has(x));
          onChange();
        });
        chips.appendChild(c);
      });
      wrap.appendChild(chips);
    } else {
      const mk = () => {
        const inp = document.createElement('input'); inp.className = 'er-input';
        inp.type = fl.kind === 'number' ? 'number' : 'text';
        if(fl.kind === 'number'){ inp.step = 'any'; inp.inputMode = 'decimal'; }
        inp.placeholder = fl.placeholder || '';
        inp.value = erVal(fl.id);
        inp.addEventListener('input', () => {
          erState.f[fl.id] = inp.value;
          if(fl.id === 'hospital' || fl.id === 'unit') erSave();
          onChange();
        });
        return inp;
      };
      if(fl.id === 'age'){
        // age + unit sit together as one control
        const row = document.createElement('div'); row.className = 'er-inline';
        row.appendChild(mk());
        const u = document.createElement('select'); u.className = 'er-select er-unit';
        ['years','months','weeks','days'].forEach(x => { const o = document.createElement('option'); o.value = x; o.textContent = x; u.appendChild(o); });
        u.value = erVal('ageUnit') || 'years';
        u.addEventListener('change', () => { erState.f.ageUnit = u.value; onChange(); });
        row.appendChild(u);
        wrap.appendChild(row);
      } else {
        wrap.appendChild(mk());
      }
    }
    return wrap;
  }

  function buildCards(){
    cardsWrap.innerHTML = '';
    ER_GROUPS.forEach(g => {
      const secs = ER_SECTIONS.filter(s => g.keys.includes(s.key) && erSectionVisible(s));
      if(!secs.length) return;
      const fields = [];
      secs.forEach(s => s.fields.forEach(f => { if(!ER_SKIP.has(f.id) && !fields.some(x => x.id === f.id)) fields.push(f); }));
      const core = fields.filter(f => !ER_MORE.has(f.id));
      const more = fields.filter(f => ER_MORE.has(f.id));

      const card = document.createElement('section'); card.className = 'er-card' + (g.open ? ' open' : '');
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'er-card-head'; btn.setAttribute('aria-expanded', g.open ? 'true' : 'false');
      const title = document.createElement('span'); title.className = 'er-card-title'; title.textContent = g.title;
      const count = document.createElement('span'); count.className = 'er-count';
      const chev = document.createElement('span'); chev.className = 'er-chev'; chev.innerHTML = ER_CHEVRON;
      btn.appendChild(title); btn.appendChild(count); btn.appendChild(chev);
      btn.addEventListener('click', () => {
        const open = card.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      card.appendChild(btn);

      const body = document.createElement('div'); body.className = 'er-card-body';
      const inner = document.createElement('div'); inner.className = 'er-card-inner';
      const pad = document.createElement('div'); pad.className = 'er-card-pad';
      const updateCount = () => {
        const n = fields.filter(isFilled).length;
        count.textContent = n ? String(n) : '';
        count.classList.toggle('on', n > 0);
      };
      const onChange = () => { updateCount(); refreshScript(); };

      const grid = document.createElement('div'); grid.className = 'er-grid';
      core.forEach(f => grid.appendChild(buildField(f, onChange)));
      pad.appendChild(grid);

      if(more.length){
        const moreWrap = document.createElement('div'); moreWrap.className = 'er-more';
        const moreInner = document.createElement('div'); moreInner.className = 'er-more-inner';
        const moreGrid = document.createElement('div'); moreGrid.className = 'er-grid er-grid-more';
        more.forEach(f => moreGrid.appendChild(buildField(f, onChange)));
        moreInner.appendChild(moreGrid); moreWrap.appendChild(moreInner);
        const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'er-more-btn';
        const startOpen = more.some(isFilled);
        const label = open => `${open ? 'Fewer' : 'More'} fields (${more.length})`;
        toggle.textContent = label(startOpen);
        if(startOpen) moreWrap.classList.add('open');
        toggle.addEventListener('click', () => {
          const o = moreWrap.classList.toggle('open');
          toggle.textContent = label(o);
        });
        pad.appendChild(toggle); pad.appendChild(moreWrap);
      }
      inner.appendChild(pad); body.appendChild(inner); card.appendChild(body);
      updateCount();
      cardsWrap.appendChild(card);
    });
  }
  buildCards();

  genBtn.addEventListener('click', () => {
    erState.scriptShown = true;
    scriptBox.value = erBuildScript();
    scriptCard.classList.remove('hidden');
    scriptCard.scrollIntoView({behavior:'smooth', block:'center'});
  });
  clearBtn.addEventListener('click', () => {
    const keep = {hospital: erState.f.hospital, unit: erState.f.unit};
    erState.f = Object.assign({}, keep);
    erState.scriptShown = false;
    scriptCard.classList.add('hidden');
    buildCards();
  });
  copyBtn.addEventListener('click', () => {
    scriptBox.focus(); scriptBox.select(); scriptBox.setSelectionRange(0, 999999);
    let ok = false;
    try{ ok = document.execCommand('copy'); }catch(e){}
    const done = () => { copyBtn.textContent = 'Copied'; copyBtn.classList.add('done'); setTimeout(() => { copyBtn.textContent = 'Copy script'; copyBtn.classList.remove('done'); }, 1800); };
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(scriptBox.value).then(done).catch(() => { if(ok) done(); else copyBtn.textContent = 'Select and copy manually'; });
    } else if(ok){ done(); } else { copyBtn.textContent = 'Select and copy manually'; }
  });
}
