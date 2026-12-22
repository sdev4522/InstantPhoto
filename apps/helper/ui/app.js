// TurantPhoto Helper window. All data comes from the Rust side via invoke(); this file only renders.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let listOpen = false;
let pairOpen = null; // null = automatic (open while no phone is paired)
let lastQr = '';
let failures = 0;

function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3500);
}

function ago(ts) {
  if (!ts) return 'Never used';
  const m = Math.floor((Date.now() / 1000 - ts) / 60);
  if (m < 2) return 'Active now';
  if (m < 60) return `Last used ${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `Last used ${h} h ago` : `Last used ${Math.floor(h / 24)} d ago`;
}

function setStatus(kind, icon, title, sub) {
  $('status').className = 'hero ' + kind;
  $('statusIcon').textContent = icon;
  $('statusText').textContent = title;
  $('statusWhy').textContent = sub;
}

async function refresh() {
  let s;
  try { s = await invoke('ui_state'); failures = 0; } catch (e) {
    if (++failures >= 3) setStatus('bad', '!', 'Helper is not responding', 'Restart the Helper from the tray icon');
    return;
  }

  const paired = s.devices.length > 0;
  if (!s.server_ok) setStatus('bad', '✕', 'Not reachable on the network', 'Restarting the connection… If this stays, restart the PC');
  else if (!s.printer) setStatus('warn', '!', 'No printer selected', 'Connect the printer by USB and switch it on');
  else if (!s.ready) setStatus('warn', '!', s.message || 'Check the printer', 'Turns green on its own once fixed');
  else if (!paired) setStatus('warn', '1', 'Ready — connect your phone', 'Scan the QR below with the TurantPhoto app');
  else setStatus('ok', '✓', 'Ready to print', s.warnings.includes('ink-low') ? 'Ink is low — keep a cartridge handy' : `${s.devices.length} phone${s.devices.length > 1 ? 's' : ''} connected`);

  $('pcName').textContent = s.helper_name || '';
  $('version').textContent = 'v' + s.version;

  $('printer').textContent = s.printer || 'No printer found';
  const pill = $('printerPill');
  pill.className = 'pill ' + (!s.printer ? 'bad' : s.ready ? 'ok' : 'warn');
  pill.textContent = !s.printer ? 'Missing' : s.ready ? 'Ready' : 'Attention';
  if (listOpen) renderPrinters(s.printers, s.printer);

  $('devices').innerHTML = paired
    ? s.devices.map((d) => `<div class="item"><div class="dev"><span class="dev-ic">📱</span><div><b>${esc(d.name)}</b><small>${ago(d.last_seen)}</small></div></div><button class="btn ghost sm danger" data-rm="${d.id}" data-name="${esc(d.name)}">Remove</button></div>`).join('')
    : '<div class="empty">No phone connected yet</div>';

  const showPair = pairOpen ?? !paired;
  $('pairCard').classList.toggle('hidden', !showPair);
  $('closePair').classList.toggle('hidden', !paired);
  if (showPair) {
    if (s.qr_svg !== lastQr) { $('qr').innerHTML = s.qr_svg; lastQr = s.qr_svg; }
    $('ip').textContent = `${s.ip}:${s.port}`;
    $('code').textContent = s.code.replace(/(\d{3})(\d{3})/, '$1 $2');
    const mins = Math.ceil(s.seconds_left / 60);
    $('expires').textContent = `Code changes in ${mins} min`;
    const others = (s.ips || []).slice(1);
    $('altIps').textContent = others.length ? `Not working? Try: ${others.map((i) => `${i}:${s.port}`).join(', ')}` : '';
  }

  $('today').textContent = s.today;
  $('queue').textContent = s.queue;
  $('last').textContent = s.last
    ? (s.last.state === 'done' ? `Printed ✓${s.last.ago_min != null ? ` · ${s.last.ago_min} min ago` : ''}`
      : s.last.state === 'unknown' ? 'Not confirmed — check the printer' : 'Failed — ' + (s.last.message || 'try again'))
    : '—';
  $('autostart').checked = !!s.autostart;
}

function renderPrinters(list, cur) {
  $('printerList').innerHTML = (list || []).map((p) => {
    const st = p.status !== 'ready' ? `<small class="${p.status === 'offline' ? 'bad' : 'warn'}">${p.status === 'offline' ? 'Offline' : 'Needs attention'}</small>` : '<small class="ok">Ready</small>';
    const laser = p.laser ? '<small class="warn">Laser — not for photo paper</small>' : '';
    return `<button class="item pick ${p.name === cur ? 'sel' : ''}" data-pick="${esc(p.name)}"><div><b>${esc(p.name)}</b>${st}${laser}</div><span>${p.name === cur ? '✓' : ''}</span></button>`;
  }).join('') || '<div class="empty">No printers found — check the USB cable and that the printer is on</div>';
}

$('changePrinter').onclick = async () => {
  listOpen = !listOpen;
  $('printerList').classList.toggle('hidden', !listOpen);
  $('changePrinter').textContent = listOpen ? 'Done' : 'Change';
  if (listOpen) { $('printerList').innerHTML = '<div class="empty">Looking for printers…</div>'; renderPrinters(await invoke('refresh_printers'), $('printer').textContent); }
};
$('printerList').onclick = async (e) => {
  const name = e.target.closest('[data-pick]')?.dataset.pick;
  if (!name) return;
  await invoke('set_printer', { name });
  listOpen = false; $('printerList').classList.add('hidden'); $('changePrinter').textContent = 'Change';
  toast('Printer selected: ' + name);
  refresh();
};
$('devices').onclick = async (e) => {
  const b = e.target.closest('[data-rm]');
  if (!b) return;
  if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Confirm?'; setTimeout(() => { b.dataset.confirm = ''; b.textContent = 'Remove'; }, 3000); return; }
  await invoke('revoke_device', { id: Number(b.dataset.rm) });
  toast(`${b.dataset.name} removed — it must scan a QR to print again`);
  refresh();
};
$('testPrint').onclick = async () => {
  const b = $('testPrint'); b.disabled = true; b.textContent = 'Sending…';
  try { await invoke('test_print'); toast('Test sheet sent — check the printer'); } catch (e) { toast(String(e)); }
  setTimeout(() => { b.disabled = false; b.textContent = 'Print test sheet'; refresh(); }, 1500);
};
$('addPhone').onclick = () => { pairOpen = true; refresh().then(() => $('pairCard').scrollIntoView({ behavior: 'smooth' })); };
$('closePair').onclick = () => { pairOpen = false; refresh(); };
$('newQr').onclick = async () => { await invoke('new_pairing'); lastQr = ''; toast('New code ready'); refresh(); };
$('autostart').onchange = async (e) => {
  try {
    const on = await invoke('set_autostart', { on: e.target.checked });
    e.target.checked = on;
    toast(on ? 'Will start with Windows' : 'Won\'t start with Windows — phones can\'t print until you open it');
  } catch (err) { toast('Could not change: ' + err); refresh(); }
};
$('logs').onclick = () => invoke('open_logs');

const dlg = $('quitDlg');
$('quitNo').onclick = () => dlg.close();
$('quitYes').onclick = () => invoke('quit_app');
listen('ask-quit', () => dlg.showModal());
listen('show-pairing', () => { pairOpen = true; refresh().then(() => $('pairCard').scrollIntoView({ behavior: 'smooth' })); });
listen('hidden-to-tray', () => {});
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 3000);
