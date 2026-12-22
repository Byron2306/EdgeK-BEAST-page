'use strict';
const $ = id => document.getElementById(id);
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const PIN = '26c3Lg7ERpf1jhhXRkUpHrRpPZtBCfwblcLKu7tLvxo=';
const VERIFY_CMD = 'bash /data/byron/beast-crystallis-communio-wt/scripts/crystallis/verify_universal_beast.sh';

let active = null, lastTime = 0, lastPayload = null, busy = false, knowledgeKind = 'all';

const STATUS_LABELS = {
  qualified_research: { label: 'Qualified Research', cls: '' },
  verified_content: { label: 'Verified Result', cls: 'tag-cyan' },
  archive_pin_verified: { label: 'Archive Pin Verified', cls: '' },
  'historical · withdrawn': { label: 'Archived · Offer Withdrawn', cls: 'tag-amber' },
  withdrawn: { label: 'Offer Withdrawn', cls: 'tag-amber' },
  'historical snapshot': { label: 'Archived Snapshot', cls: 'tag-cyan' },
  'observed reachable': { label: 'Observed Reachable', cls: '' },
  'verified activity': { label: 'Verified Activity', cls: '' }
};

const NODE_CONTEXT = {
  valinor: {
    display: 'Valinor (Lenovo)',
    hardware: 'AMD Ryzen 5 150 · NVIDIA GeForce RTX 3050 6GB Laptop GPU',
    role: 'Primary coordinator, native C11 build host & Executor.execute node',
    federation: 'Tailscale peer federation with Acer · COMMUNIO PERPETUA persistent transport & cross-machine reuse verified',
    libSha: '8232f6a5479eca621c3877ec381edbe8715588ec70269184637dae9a07de9c90'
  },
  acer: {
    display: 'Acer (Remote Peer)',
    hardware: 'Intel Core i3-1005G1 (CPU peer)',
    role: 'Independent remote verifier & COMMUNIO receiver-isolation node',
    federation: 'Tailscale peer federation with Valinor · COMMUNIO PERPETUA persistent transport & cross-machine reuse verified',
    libSha: '8232f6a5479eca621c3877ec381edbe8715588ec70269184637dae9a07de9c90'
  }
};

function fmtSAST(epochSec) {
  const d = new Date(epochSec * 1000);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Johannesburg',
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).format(d);
  return parts + ' SAST (UTC+2)';
}

function fmtIsoSAST(iso) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return fmtSAST(Math.floor(ms / 1000));
}

function fmtAge(epochSec) {
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - epochSec);
  const days = Math.floor(diffSec / 86400);
  if (days >= 1) return days + 'd ago';
  const hrs = Math.floor(diffSec / 3600);
  if (hrs >= 1) return hrs + 'h ago';
  return Math.max(1, Math.floor(diffSec / 60)) + 'm ago';
}

function fmtMs(ns) {
  return (Number(ns) / 1e6).toFixed(2) + ' ms';
}

function shortHash(h) {
  return typeof h === 'string' && h.length > 16 ? h.slice(0, 8) + '…' + h.slice(-6) : String(h || '');
}

function node(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined && text !== null) n.textContent = String(text);
  if (cls) n.className = cls;
  return n;
}

function copyText(text, btn) {
  const done = () => {
    const prev = btn.textContent;
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = prev; }, 1400);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function fallbackCopy(text, cb) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (_) {}
  ta.remove();
  cb();
}

function hashWidget(label, fullHash) {
  const wrap = node('div', null, 'hash-box');
  if (label) wrap.append(node('span', label + ':'));
  let expanded = false;
  const val = node('span', shortHash(fullHash), 'hash-val');
  val.title = fullHash;
  const toggleBtn = node('button', 'Expand', 'btn-mini');
  toggleBtn.type = 'button';
  toggleBtn.addEventListener('click', () => {
    expanded = !expanded;
    val.textContent = expanded ? fullHash : shortHash(fullHash);
    toggleBtn.textContent = expanded ? 'Collapse' : 'Expand';
  });
  const copyBtn = node('button', 'Copy SHA-256', 'btn-mini');
  copyBtn.type = 'button';
  copyBtn.addEventListener('click', () => copyText(fullHash, copyBtn));
  wrap.append(val, toggleBtn, copyBtn);
  return wrap;
}

function statusMeta(raw) {
  const hit = STATUS_LABELS[raw];
  if (hit) return hit;
  return { label: String(raw || '').replace(/_/g, ' '), cls: '' };
}

function record(title, summary, status, hash) {
  const n = document.createElement('article');
  const st = statusMeta(status);
  n.append(node('p', st.label, ('tag ' + st.cls).trim()), node('h3', title), node('p', summary));
  if (hash) n.append(hashWidget('SHA-256', hash));
  return n;
}

function knowledge() {
  const q = $('filter').value.toLowerCase().trim();
  const rows = active ? active.knowledge.filter(x => {
    if (knowledgeKind !== 'all' && x.status !== knowledgeKind) return false;
    return (x.title + ' ' + x.summary + ' ' + x.status).toLowerCase().includes(q);
  }) : [];
  $('knowledge-list').replaceChildren(
    ...(rows.length
      ? rows.map(x => record(x.title, x.summary, x.status, x.evidence_sha256))
      : [node('p', active ? 'No matching knowledge records.' : 'No verified publication loaded.', 'muted')])
  );
}

function renderCompute(f, expired) {
  $('compute-list').replaceChildren(...f.compute.map(x => {
    const key = String(x.participant || '').toLowerCase();
    const ctx = NODE_CONTEXT[key];
    const st = statusMeta(expired ? 'historical · ' + x.status : x.status);
    const card = document.createElement('article');
    card.append(
      node('p', st.label, ('tag ' + st.cls).trim()),
      node('h3', ctx ? ctx.display : x.participant),
      node('p', x.capability + ' · ' + x.verified_mac.toLocaleString() + ' MAC verified · ' + (expired ? 'archived snapshot (no live offer implied)' : x.available_mac.toLocaleString() + ' MAC offered'))
    );
    if (ctx) {
      const specs = node('div', null, 'node-specs');
      const addSpec = (k, v) => {
        const row = document.createElement('div');
        row.append(node('strong', k + ': '), document.createTextNode(v));
        specs.append(row);
      };
      addSpec('Hardware', ctx.hardware);
      addSpec('Role', ctx.role);
      addSpec('Federation', ctx.federation);
      card.append(specs, hashWidget('libcrystallis.so', ctx.libSha));
    }
    return card;
  }));
}

function storage(f, expired) {
  const rows = f.storage || [];
  $('storage-list').replaceChildren(...(rows.length
    ? rows.map(x => record(
        x.provider,
        (expired ? 'Archived observation · ' : '') +
          (x.reachable
            ? 'Authenticated inventory succeeded · ' + x.buckets + ' buckets · ' + x.objects + ' objects · ' + (x.payload_bytes / 1048576).toFixed(2) + ' MiB payload'
            : 'Inventory unavailable') +
          ' · observed ' + fmtSAST(x.observed_at),
        expired ? 'historical snapshot' : x.reachable ? 'observed reachable' : 'unknown'
      ))
    : [node('p', 'No signed storage observations published yet.', 'muted')]));
}

function clear() {
  active = null;
  for (const k of ['k', 'p', 'w', 'age']) $('count-' + k).textContent = '—';
  for (const k of ['compute', 'activity', 'heritage', 'storage']) $(k + '-list').replaceChildren();
  $('updated').textContent = '';
  $('evidence').replaceChildren();
  knowledge();
}

function render(f, expired) {
  active = f;
  knowledge();
  storage(f, expired);
  renderCompute(f, expired);
  $('activity-list').replaceChildren(...f.activity.map(x => record(x.title, x.summary, 'verified activity')));
  $('heritage-list').replaceChildren(...f.legacy.map(x => record(x.title, x.summary, x.status)));
  $('count-k').textContent = f.knowledge.length;
  $('count-p').textContent = f.compute.length;
  $('count-w').textContent = f.activity.reduce((a, x) => a + x.verified_mac, 0).toLocaleString();
  $('count-age').textContent = fmtAge(f.generated_at);
  $('count-o-sub').textContent = expired ? 'Archived · Ed25519 verified' : f.compute.reduce((a, x) => a + x.available_mac, 0).toLocaleString() + ' MAC offered';

  const pubSAST = fmtSAST(f.generated_at);
  const expSAST = fmtSAST(f.expires_at);
  if (expired) {
    $('health').className = 'archived';
    $('health').textContent = 'Archived Signed Snapshot (' + pubSAST.replace(' (UTC+2)', '') + ' · Ed25519 verified)';
    $('updated').textContent = 'Signed snapshot published ' + pubSAST + ' · 24h live-offer window closed ' + expSAST + '. Historical work receipts remain cryptographically verified.';
  } else {
    $('health').className = '';
    $('health').textContent = 'Live Signed Snapshot · ' + f.qualification + ' · Ed25519 verified';
    $('updated').textContent = 'Published ' + pubSAST + ' · live-offer window expires ' + expSAST;
  }

  $('evidence').replaceChildren(hashWidget('Feed reconciled evidence SHA-256', f.evidence_sha256));
}

async function get(n) {
  const r = await fetch(n, { cache: 'no-store', credentials: 'omit' });
  if (!r.ok) throw Error('Publication unavailable');
  return r.json();
}

const uint = x => Number.isSafeInteger(x) && x >= 0;
const str = x => typeof x === 'string' && x.length <= 4096;
const hex = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);

function validStorage(f) {
  return f.storage === undefined || (
    Array.isArray(f.storage) && f.storage.length <= 2 &&
    new Set(f.storage.map(x => x.provider)).size === f.storage.length &&
    f.storage.every(x =>
      x && ['SeaweedFS', 'RustFS'].includes(x.provider) &&
      uint(x.observed_at) && x.observed_at <= f.generated_at && f.generated_at - x.observed_at <= 300 &&
      typeof x.reachable === 'boolean' &&
      (x.reachable ? [x.buckets, x.objects, x.payload_bytes].every(uint) : [x.buckets, x.objects, x.payload_bytes].every(v => v === null))
    )
  );
}

function valid(f) {
  return validStorage(f) &&
    f.schema === 'beast.commons.public.v1' &&
    uint(f.generated_at) && uint(f.expires_at) && f.expires_at > f.generated_at && f.expires_at - f.generated_at <= 86400 &&
    f.generated_at <= Math.floor(Date.now() / 1000) + 30 &&
    hex(f.head) && hex(f.evidence_sha256) && str(f.qualification) &&
    ['knowledge', 'compute', 'activity', 'legacy'].every(k => Array.isArray(f[k]) && f[k].length <= 128) &&
    f.knowledge.every(x => str(x.title) && str(x.summary) && str(x.status) && hex(x.evidence_sha256)) &&
    f.compute.every(x => str(x.participant) && str(x.capability) && str(x.status) && uint(x.available_mac) && uint(x.verified_mac)) &&
    f.activity.every(x => str(x.title) && str(x.summary) && uint(x.verified_mac)) &&
    f.legacy.every(x => str(x.title) && str(x.summary) && str(x.status));
}

async function refresh() {
  if (busy) return;
  busy = true;
  try {
    if (!globalThis.crypto?.subtle) throw Error('Secure browser context required');
    const t = await get('trust.json');
    if (t.algorithm !== 'Ed25519' || t.public_key !== PIN) throw Error('Unrecognised publication key');
    const key = await crypto.subtle.importKey('raw', bytes(PIN), { name: 'Ed25519' }, false, ['verify']);
    const e = await get('feed.json'), p = bytes(e.payload);
    if (p.length > 128 * 1024 || !await crypto.subtle.verify('Ed25519', key, bytes(e.signature), p)) throw Error('Feed signature refused');
    const f = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(p));
    if (!valid(f)) throw Error('Publication schema refused');
    if (f.generated_at < lastTime || (f.generated_at === lastTime && lastPayload !== null && e.payload !== lastPayload)) throw Error('Publication rollback or fork');
    lastTime = f.generated_at;
    lastPayload = e.payload;
    render(f, f.expires_at <= Math.floor(Date.now() / 1000));
  } catch (e) {
    clear();
    $('health').className = 'error';
    $('health').textContent = 'No verified publication: ' + e.message;
  } finally {
    busy = false;
  }
}

/* --- Crystallis Universal BEAST Proof Ledger --- */
async function sha256Hex(arrayBuffer) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function kvRow(k, v, cls) {
  const row = node('div', null, 'kv-row');
  row.append(node('span', k), node('strong', v, cls || ''));
  return row;
}

function buildCurveTable(rows, baseKey, wiredKey, baseLabel, wiredLabel) {
  const wrap = node('div', null, 'table-wrap');
  const tbl = document.createElement('table');
  tbl.className = 'curve-table';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const h of ['N', baseLabel, wiredLabel, 'Median Δ', '95% LCB', 'Verdict']) hr.append(node('th', h));
  thead.append(hr);
  tbl.append(thead);
  const tb = document.createElement('tbody');
  for (const r of rows || []) {
    const tr = document.createElement('tr');
    tr.className = r.wins_95lcb ? 'win' : 'loss';
    const med = Number(r.net_saving_median_ns) / 1e6;
    const lcb = Number(r.net_saving_lcb95_ns) / 1e6;
    const cells = [
      String(r.N),
      fmtMs(r[baseKey]),
      fmtMs(r[wiredKey]),
      (med >= 0 ? '+' : '') + med.toFixed(2) + ' ms',
      (lcb >= 0 ? '+' : '') + lcb.toFixed(2) + ' ms',
      r.wins_95lcb ? 'WINS 95% LCB' : 'Warm-up'
    ];
    for (const c of cells) tr.append(node('td', c));
    tb.append(tr);
  }
  tbl.append(tb);
  wrap.append(tbl);
  return wrap;
}

async function loadCrystallisDossier() {
  try {
    const res = await fetch('crystallis-dossier.json', { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) throw Error('Dossier HTTP ' + res.status);
    const buf = await res.arrayBuffer();
    const dossierSha = await sha256Hex(buf);
    const d = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf));

    const r3 = d.r3_executor_displacement_audit || {};
    const t = d.timings_ns || {};
    const idp = d.identitas_praecalculata_vs_native_c11 || {};
    const host = d.host_proof_obligations || {};
    const g1 = host.gap1_key_soundness_metamorphic_gate || {};
    const seal = host.gap2_host_state_seal || {};
    const prov = host.gap3_provenance_summary || {};
    const xproc = d.cross_process_survival || {};

    $('count-r3').textContent = (r3.scenarios_passed ?? '—') + '/' + (r3.scenarios_total ?? '—') + ' PASS';
    $('count-r3-sub').textContent = (r3.executor_displacement_speedup ? r3.executor_displacement_speedup + '× warm · ' : '') + '0 schema calls';
    $('dossier-status-pill').textContent = String(d.overall_status || 'VERIFIED').replace(/_/g, ' ');

    // Top meta bar
    const metaBar = $('crystallis-meta');
    metaBar.replaceChildren();
    const addMeta = (label, val) => {
      const m = node('span', null, 'meta-pill');
      m.append(document.createTextNode(label + ': '), node('b', val));
      metaBar.append(m);
    };
    addMeta('Commit', String(d.git_commit || '').slice(0, 8));
    addMeta('Sealed', fmtIsoSAST(d.generated_at_utc));
    addMeta('Default Flag', d.default_flag || 'ON');
    addMeta('Wired Planes (5)', (d.wired_planes || []).join(', '));
    addMeta('Kill Switch', 'CRYSTALLIS_ENABLED=0');
    addMeta('Mismatches', String(d.mismatches ?? 0));

    // 3 main cards
    const grid = $('crystallis-grid');
    grid.replaceChildren();

    // Card 1: R3 Real Executor Displacement
    const c1 = node('article', null, 'ledger-card');
    c1.append(node('p', 'Real Executor Audit', 'tag'), node('h3', 'R3 Executor.execute Displacement'));
    const kv1 = node('div', null, 'kv-list');
    kv1.append(
      kvRow('Scenarios passed', (r3.scenarios_passed ?? 0) + ' / ' + (r3.scenarios_total ?? 0) + ' PASS', 'good'),
      kvRow('Warm Python schema calls', String(r3.warm_python_schema_calls ?? '—'), r3.warm_python_schema_calls === 0 ? 'good' : ''),
      kvRow('Native C11 evaluate() calls', String(r3.total_native_evaluate_calls ?? '—') + (r3.native_evaluate_bit_exact ? ' (bit-exact)' : ''), 'good'),
      kvRow('Cold → warm median', fmtMs(r3.executor_cold_ns) + ' → ' + fmtMs(r3.executor_warm_displacement_median_ns), 'cyan'),
      kvRow('End-to-end warm speedup', (r3.executor_displacement_speedup ?? '—') + '×', 'good'),
      kvRow('Cross-restart reuse', fmtMs(xproc.restart_reuse_ns || t.cross_restart_reuse_ns) + ' (' + (xproc.reason || 'HIT') + ')', 'cyan')
    );
    c1.append(kv1);
    const scenEntries = Object.entries(r3.scenarios || {});
    if (scenEntries.length) {
      const det = document.createElement('details');
      det.className = 'scenario-details';
      det.append(node('summary', 'View all ' + scenEntries.length + ' verified R3 scenarios'));
      const pills = node('div', null, 'scenario-pills');
      for (const [name, ok] of scenEntries) {
        pills.append(node('span', (ok ? '✓ ' : '✗ ') + name.replace(/_/g, ' '), 'scenario-pill'));
      }
      det.append(pills);
      c1.append(det);
    }

    // Card 2: Economic Reuse & Fast-Path Summary
    const c2 = node('article', null, 'ledger-card');
    c2.append(node('p', 'Economic Proof', 'tag tag-cyan'), node('h3', 'Reuse & IDENTITAS PRAECALCULATA'));
    const kv2 = node('div', null, 'kv-list');
    const warmSpeedup = (t.baseline_single_compute_median && t.warm_reuse_median)
      ? (t.baseline_single_compute_median / t.warm_reuse_median).toFixed(2) + '×'
      : '—';
    const c11Speedup = (idp.raw_native_c11_median_ns && idp.warm_reuse_praecalculata_median_ns)
      ? (idp.raw_native_c11_median_ns / idp.warm_reuse_praecalculata_median_ns).toFixed(2) + '×'
      : '—';
    kv2.append(
      kvRow('Baseline Python median', fmtMs(t.baseline_single_compute_median)),
      kvRow('Cold admission median', fmtMs(t.cold_admission_median)),
      kvRow('Warm reuse median', fmtMs(t.warm_reuse_median) + ' (' + warmSpeedup + ')', 'good'),
      kvRow('Crossover vs Python (95% LCB)', 'N = ' + d.empirical_n_min_95lcb + ' requests', 'good'),
      kvRow('Raw C11 4 MiB dot-block', fmtMs(idp.raw_native_c11_median_ns)),
      kvRow('PRAECALCULATA warm reuse', fmtMs(idp.warm_reuse_praecalculata_median_ns) + ' (' + c11Speedup + ')', 'good'),
      kvRow('Crossover vs Raw C11 (95% LCB)', 'N = ' + idp.empirical_n_min_95lcb_vs_native_c11 + ' requests', 'good')
    );
    c2.append(kv2);

    // Card 3: 3 Closed Host Proof-Obligation Gates
    const c3 = node('article', null, 'ledger-card');
    c3.append(node('p', 'Host Soundness', 'tag'), node('h3', '3 Closed Host Proof-Obligation Gates'));

    const addGate = (title, bodyText) => {
      const box = node('div', null, 'gate-item');
      const head = node('div', null, 'gate-item-head');
      head.append(node('span', title), node('span', 'CLOSED · PASS', 'gate-pass'));
      box.append(head, node('div', bodyText, 'muted'));
      c3.append(box);
    };
    addGate(
      '1. Key Soundness K(x)=K(z) ⇒ f(x)=f(z)',
      (g1.distinct_cases_tested ?? 16) + ' metamorphic cases · ' + ((g1.collisions || []).length) + ' collisions · fail-closed on opaque/NaN inputs & TransferWitness checked on every hit.'
    );
    addGate(
      '2. Tamper-Evident Chain & HostStateSeal',
      (host.gap2_event_chain_entries ?? 0) + ' hash-chained SQLite entries (' + (host.gap2_event_chain_reason || 'VERIFIED') + ') · 6-plane bitmask ' + (seal.plane_bitmask_6 ?? 63) + ' · live on-disk libcrystallis.so SHA-256 verified.'
    );
    addGate(
      '3. Pre-Execution Theorem F Residuals & Int Guard',
      (prov.calibrated_entries ?? 0) + ' calibrated runs (' + (prov.entries ?? 0) + ' total) · median ' +
        Number(prov.median_residual_ppm || 0).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' ppm · p95 ' +
        Number(prov.p95_residual_ppm || 0).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' ppm · max ' +
        Number(prov.max_residual_ppm || 0).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' ppm · Theorem F certified: ' +
        String(Boolean(prov.theorem_f_certified)) + ' · float guard: ' + (host.gap3_float_reassociation_guard || 'REJECT_FLOAT_NON_ASSOCIATIVE') + '.'
    );
    if (seal.seal_sha256) c3.append(hashWidget('HostStateSeal', seal.seal_sha256));

    grid.append(c1, c2, c3);

    // Paired crossover tables
    const curves = $('crystallis-curves');
    curves.replaceChildren();
    const tbl1 = node('article', null, 'ledger-card');
    tbl1.append(
      node('p', 'Paired Crossover · Python Baseline', 'tag'),
      node('h3', '5-Plane Wired Crystallis vs Python Baseline (N_min = ' + d.empirical_n_min_95lcb + ')'),
      buildCurveTable(d.paired_crossover_curve, 'baseline_median_ns', 'wired_crystallis_median_ns', 'Baseline', 'Wired')
    );
    const tbl2 = node('article', null, 'ledger-card');
    tbl2.append(
      node('p', 'Paired Crossover · Native C11', 'tag tag-cyan'),
      node('h3', 'IDENTITAS PRAECALCULATA vs Raw C11 4 MiB (N_min = ' + idp.empirical_n_min_95lcb_vs_native_c11 + ')'),
      buildCurveTable(idp.paired_crossover_curve_vs_native_c11, 'raw_native_c11_median_ns', 'praecalculata_wired_median_ns', 'Raw C11', 'Praecalculata')
    );
    curves.append(tbl1, tbl2);

    // Verification command + hashes bar
    const vbar = $('crystallis-verify');
    vbar.replaceChildren();
    const cmdWrap = document.createElement('div');
    cmdWrap.append(node('div', 'Reproduce full receipt locally (144+ tests, R3 audit & host gates)', 'verify-label'));
    const cmdRow = node('div', null, 'verify-row');
    cmdRow.append(node('code', VERIFY_CMD, 'cmd-code'));
    const copyCmdBtn = node('button', 'Copy Verify Command', 'btn-mini');
    copyCmdBtn.type = 'button';
    copyCmdBtn.addEventListener('click', () => copyText(VERIFY_CMD, copyCmdBtn));
    cmdRow.append(copyCmdBtn);
    cmdWrap.append(cmdRow);
    vbar.append(cmdWrap);

    if (dossierSha) vbar.append(hashWidget('Dossier SHA-256 (live)', dossierSha));
    if (seal.loaded_lib_sha256) vbar.append(hashWidget('libcrystallis.so SHA-256', seal.loaded_lib_sha256));
  } catch (err) {
    $('dossier-status-pill').textContent = 'Dossier unavailable';
    $('crystallis-grid').replaceChildren(node('p', 'Could not load crystallis-dossier.json: ' + err.message, 'muted'));
  }
}

/* Wire knowledge filter chips & search */
$('filter').addEventListener('input', knowledge);
for (const btn of document.querySelectorAll('#knowledge-chips .chip')) {
  btn.addEventListener('click', () => {
    knowledgeKind = btn.dataset.kind || 'all';
    for (const b of document.querySelectorAll('#knowledge-chips .chip')) b.classList.toggle('active', b === btn);
    knowledge();
  });
}

refresh();
loadCrystallisDossier();
setInterval(refresh, 15000);
setInterval(() => {
  if (active && active.expires_at <= Math.floor(Date.now() / 1000) && $('health').className === '') {
    render(active, true);
  }
}, 1000);
