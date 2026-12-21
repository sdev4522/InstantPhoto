// One Hindi screen (pc-helper-build-spec.md §2.3). Data comes from the Rust side via invoke().
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const $ = (id) => document.getElementById(id);
let listOpen = false;

function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3500);
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

async function refresh() {
  let s;
  try { s = await invoke('ui_state'); } catch (e) { return; }
  const st = $('status');
  if (!s.server_ok) { st.className = 'status red'; $('statusText').textContent = '✕ Helper रुका हुआ है'; $('statusWhy').textContent = 'कंप्यूटर दोबारा चालू करो या Helper फिर खोलो'; }
  else if (s.ready) { st.className = 'status green'; $('statusText').textContent = '✓ प्रिंट के लिए तैयार है'; $('statusWhy').textContent = s.warnings.includes('ink-low') ? '⚠ स्याही कम है' : ''; }
  else { st.className = 'status yellow'; $('statusText').textContent = '⚠ ' + (s.message_hi || 'प्रिंटर देखो'); $('statusWhy').textContent = 'ठीक करते ही अपने आप हरा हो जाएगा'; }

  $('printer').textContent = s.printer || 'कोई प्रिंटर नहीं मिला';
  renderPrinters(s.printers, s.printer);

  $('qr').innerHTML = s.qr_svg;
  $('ip').textContent = s.ip;
  $('code').textContent = s.code;
  $('expires').textContent = `यह QR ${Math.ceil(s.seconds_left / 60)} मिनट तक चलेगा`;
  $('pairCard').classList.toggle('pairedSmall', s.devices.length > 0);

  $('devices').innerHTML = s.devices.length
    ? s.devices.map((d) => `<div class="item"><span>📱 ${esc(d.name)}</span><button class="ghost" data-rm="${d.id}">हटाओ</button></div>`).join('')
    : '<div class="hint">अभी कोई फ़ोन नहीं जुड़ा — ऊपर का QR स्कैन करो</div>';

  $('today').textContent = s.today;
  $('last').textContent = s.last
    ? 'आखिरी प्रिंट: ' + (s.last.state === 'done' ? 'हो गया ✓' : s.last.state === 'unknown' ? 'पता नहीं — प्रिंटर देखो' : 'नहीं हुआ — ' + (s.last.message_hi || ''))
    : '';
  $('version').textContent = 'v' + s.version;
}

function renderPrinters(list, cur) {
  $('printerList').innerHTML = (list || []).map((p) =>
    `<div class="item ${p.name === cur ? 'sel' : ''}"><span>${p.name === cur ? '✓ ' : ''}${esc(p.name)}${p.status !== 'ready' ? ' · ' + (p.status === 'offline' ? 'बंद' : 'दिक्कत') : ''}${p.laser ? ' · ⚠ लेज़र (फोटो पेपर नहीं)' : ''}</span><button class="ghost" data-pick="${esc(p.name)}">चुनो</button></div>`
  ).join('') || '<div class="hint">कोई प्रिंटर नहीं मिला — USB केबल और प्रिंटर चालू है?</div>';
}

$('changePrinter').onclick = async () => {
  listOpen = !listOpen;
  $('printerList').classList.toggle('hidden', !listOpen);
  if (listOpen) renderPrinters(await invoke('refresh_printers'), $('printer').textContent);
};
$('printerList').onclick = async (e) => {
  const name = e.target.dataset?.pick;
  if (!name) return;
  await invoke('set_printer', { name });
  listOpen = false; $('printerList').classList.add('hidden');
  toast('प्रिंटर चुना गया: ' + name);
  refresh();
};
$('devices').onclick = async (e) => {
  const id = e.target.dataset?.rm;
  if (!id) return;
  await invoke('revoke_device', { id: Number(id) });
  toast('फ़ोन हटा दिया');
  refresh();
};
$('testPrint').onclick = async () => {
  try { await invoke('test_print'); toast('टेस्ट शीट भेजी — प्रिंटर देखो'); } catch (e) { toast(String(e)); }
  setTimeout(refresh, 1500);
};
$('newQr').onclick = async () => { await invoke('new_pairing'); refresh(); };
$('logs').onclick = () => invoke('open_logs');

const dlg = $('quitDlg');
$('quitNo').onclick = () => dlg.close();
$('quitYes').onclick = () => invoke('quit_app');
listen('ask-quit', () => dlg.showModal());
listen('show-pairing', () => $('pairCard').scrollIntoView({ behavior: 'smooth' }));

refresh();
setInterval(refresh, 4000);
