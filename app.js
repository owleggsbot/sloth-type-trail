/* Sloth Type Trail - no backend, local-only */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const LS_KEY = 'sloth_type_trail_v1';

const packs = {
  "Leaf Lines": [
    "slow hands, soft keys, leafy mind",
    "type like a sloth: fewer moves, better moves",
    "breathe in: canopy. breathe out: worry",
    "a quiet minute can change the whole trail",
    "accuracy is a hammock, not a test",
    "small progress is still progress",
    "one letter at a time; the branch will hold",
    "slow is smooth; smooth is cozy",
    "today’s trail is enough",
    "a sloth does not rush the sunrise"
  ],
  "Mossy Tongue Twisters": [
    "sloths slide slowly, silently, sideways",
    "leafy loops lull a lazy little sloth",
    "breezy branches bend, but sloths don’t break",
    "calm claws cling; chaos can’t",
    "soft steps, slow sips, sweet shade"
  ],
  "Cozy Micro-Mantras": [
    "go gently",
    "stay soft",
    "less, but better",
    "slow is allowed",
    "quiet counts",
    "small is real",
    "rest is work",
    "breathe and begin"
  ]
};

function nowIso(){
  const d = new Date();
  return d.toISOString();
}

function clamp(n, a, b){ return Math.max(a, Math.min(b, n)); }

function mulberry32(seed){
  let t = seed >>> 0;
  return function(){
    t += 0x6D2B79F5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }
}

function hashStrToSeed(str){
  let h = 2166136261;
  for(let i=0;i<str.length;i++){
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function formatDateUTC(d){
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth()+1).padStart(2,'0');
  const day = String(d.getUTCDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}

function getState(){
  try{
    const raw = localStorage.getItem(LS_KEY);
    if(!raw) return { history: [], bestWpm: null, bestAcc: null, completed: 0 };
    const s = JSON.parse(raw);
    if(!s || typeof s !== 'object') throw new Error('bad state');
    s.history = Array.isArray(s.history) ? s.history : [];
    s.completed = Number.isFinite(s.completed) ? s.completed : s.history.length;
    return s;
  }catch{
    return { history: [], bestWpm: null, bestAcc: null, completed: 0 };
  }
}

function setState(s){ localStorage.setItem(LS_KEY, JSON.stringify(s)); }

function escapeText(s){
  return (s||'').replace(/[&<>"']/g, (c)=>({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[c]));
}

// --- UI elements
const packSelect = $('#packSelect');
const modeSelect = $('#modeSelect');
const durationSelect = $('#durationSelect');
const promptTextEl = $('#promptText');
const promptPill = $('#promptPill');
const seedLabel = $('#seedLabel');
const typingInput = $('#typingInput');
const startBtn = $('#startBtn');
const newPromptBtn = $('#newPromptBtn');
const resetBtn = $('#resetBtn');
const exportBtn = $('#exportBtn');
const shareBtn = $('#shareBtn');
const installBtn = $('#installBtn');

const timeLeftEl = $('#timeLeft');
const wpmEl = $('#wpm');
const accEl = $('#acc');
const mistakesEl = $('#mistakes');
const slothLineEl = $('#slothLine');

const bestWpmEl = $('#bestWpm');
const bestAccEl = $('#bestAcc');
const trailsCompletedEl = $('#trailsCompleted');
const historyListEl = $('#historyList');

const postcard = $('#postcard');
const ctx = postcard.getContext('2d');

let active = {
  running: false,
  startedAtMs: null,
  endsAtMs: null,
  durationSec: 60,
  prompt: '',
  mode: 'daily',
  packName: 'Leaf Lines',
  seedTag: ''
};

function initPacks(){
  for(const name of Object.keys(packs)){
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    packSelect.appendChild(opt);
  }
  packSelect.value = 'Leaf Lines';
}

function choosePrompt({mode, packName}){
  const pack = packs[packName] || packs['Leaf Lines'];
  const url = new URL(location.href);

  if(mode === 'daily'){
    const dateParam = url.searchParams.get('d');
    const today = formatDateUTC(new Date());
    const date = (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) ? dateParam : today;
    const seed = hashStrToSeed('daily:'+date+':'+packName);
    const rand = mulberry32(seed);
    const idx = Math.floor(rand() * pack.length);
    return {
      prompt: pack[idx],
      seedTag: `Daily · ${date}`,
      shareUrl: `${location.origin}${location.pathname}?d=${date}`
    };
  }

  // random
  const seed = (crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random()*1e9);
  const rand = mulberry32(seed);
  const idx = Math.floor(rand() * pack.length);
  return {
    prompt: pack[idx],
    seedTag: `Random · ${seed.toString(16)}`,
    shareUrl: `${location.origin}${location.pathname}`
  };
}

function computeStats(prompt, typed, durationSec){
  const p = prompt || '';
  const t = typed || '';

  const len = Math.max(p.length, t.length);
  let mistakes = 0;
  let correct = 0;

  for(let i=0;i<len;i++){
    const pc = p[i] ?? '';
    const tc = t[i] ?? '';
    if(tc === '') continue;
    if(tc === pc) correct++;
    else mistakes++;
  }

  const totalTyped = t.length;
  const acc = totalTyped === 0 ? 0 : (correct / totalTyped);

  // WPM based on correct chars / 5
  const words = correct / 5;
  const minutes = durationSec / 60;
  const wpm = minutes === 0 ? 0 : (words / minutes);

  return {
    correct,
    mistakes,
    acc,
    wpm
  };
}

function slothSays({running, acc, wpm, timeLeft}){
  if(!running) return 'Find a leaf-line. When you’re ready, start the trail.';
  if(timeLeft <= 3) return '…and exhale. Trail ending.';
  if(acc >= 0.98) return 'Perfect canopy. Keep the calm.';
  if(acc >= 0.92) return 'Nice and steady. Slow is smooth.';
  if(acc >= 0.85) return 'Cozy enough. Fewer moves, better moves.';
  if(wpm <= 15) return 'You are in the hammock zone.';
  return 'Tiny corrections. Gentle hands.';
}

function renderPostcard({result, prompt, seedTag}){
  // background
  ctx.clearRect(0,0,postcard.width, postcard.height);
  const g = ctx.createLinearGradient(0,0,0,postcard.height);
  g.addColorStop(0, '#0b120f');
  g.addColorStop(1, '#0f1713');
  ctx.fillStyle = g;
  ctx.fillRect(0,0,postcard.width, postcard.height);

  // glow
  ctx.fillStyle = 'rgba(124,240,182,0.12)';
  ctx.beginPath();
  ctx.ellipse(240, 130, 260, 170, 0, 0, Math.PI*2);
  ctx.fill();

  // title
  ctx.fillStyle = '#e9f2ee';
  ctx.font = '700 54px system-ui, -apple-system, Segoe UI, Roboto, Arial';
  ctx.fillText('Sloth Type Trail', 64, 92);

  ctx.fillStyle = 'rgba(154,176,164,0.95)';
  ctx.font = '500 26px system-ui, -apple-system, Segoe UI, Roboto, Arial';
  ctx.fillText(seedTag || 'Daily', 64, 132);

  // stats box
  const boxX=64, boxY=170, boxW=560, boxH=310;
  roundRect(boxX, boxY, boxW, boxH, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const stat = (label, value, x, y) => {
    ctx.fillStyle = 'rgba(154,176,164,0.95)';
    ctx.font = '600 22px system-ui, -apple-system, Segoe UI, Roboto, Arial';
    ctx.fillText(label, x, y);
    ctx.fillStyle = '#e9f2ee';
    ctx.font = '800 46px system-ui, -apple-system, Segoe UI, Roboto, Arial';
    ctx.fillText(value, x, y+52);
  };

  stat('WPM', String(Math.round(result.wpm)), boxX+34, boxY+60);
  stat('Accuracy', `${Math.round(result.acc*100)}%`, boxX+310, boxY+60);
  stat('Mistakes', String(result.mistakes), boxX+34, boxY+175);
  stat('Duration', `${active.durationSec}s`, boxX+310, boxY+175);

  // prompt
  const promptX = 660;
  const promptY = 180;
  roundRect(promptX, promptY-10, 476, 440, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.stroke();

  ctx.fillStyle = 'rgba(124,240,182,0.95)';
  ctx.font = '800 20px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
  ctx.fillText('leaf-line', promptX+28, promptY+28);

  ctx.fillStyle = '#e9f2ee';
  ctx.font = '600 28px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
  wrapText(prompt || '', promptX+28, promptY+72, 420, 40);

  // sloth doodle (simple)
  drawSloth(promptX+310, promptY+345);

  // footer
  ctx.fillStyle = 'rgba(154,176,164,0.95)';
  ctx.font = '600 22px system-ui, -apple-system, Segoe UI, Roboto, Arial';
  ctx.fillText('owleggsbot.github.io/sloth-type-trail', 64, 608);
}

function roundRect(x,y,w,h,r){
  const rr = Math.min(r, w/2, h/2);
  ctx.beginPath();
  ctx.moveTo(x+rr, y);
  ctx.arcTo(x+w, y, x+w, y+h, rr);
  ctx.arcTo(x+w, y+h, x, y+h, rr);
  ctx.arcTo(x, y+h, x, y, rr);
  ctx.arcTo(x, y, x+w, y, rr);
  ctx.closePath();
}

function wrapText(text, x, y, maxWidth, lineHeight){
  const words = String(text).split(/\s+/g);
  let line = '';
  for(let n=0;n<words.length;n++){
    const testLine = line + (line? ' ':'') + words[n];
    const m = ctx.measureText(testLine);
    if(m.width > maxWidth && n>0){
      ctx.fillText(line, x, y);
      line = words[n];
      y += lineHeight;
    }else{
      line = testLine;
    }
  }
  ctx.fillText(line, x, y);
}

function drawSloth(cx, cy){
  // body
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(233,242,238,0.10)';
  ctx.strokeStyle = 'rgba(233,242,238,0.20)';
  ctx.lineWidth = 3;

  // branch
  ctx.beginPath();
  ctx.moveTo(-190, -40);
  ctx.quadraticCurveTo(-70, -70, 40, -40);
  ctx.quadraticCurveTo(140, -15, 220, -40);
  ctx.stroke();

  // sloth blob
  ctx.fillStyle = 'rgba(233,242,238,0.12)';
  ctx.beginPath();
  ctx.ellipse(0, 35, 110, 80, 0.2, 0, Math.PI*2);
  ctx.fill();

  // face
  ctx.fillStyle = 'rgba(124,240,182,0.20)';
  ctx.beginPath();
  ctx.ellipse(-15, 10, 55, 44, -0.1, 0, Math.PI*2);
  ctx.fill();

  // eyes
  ctx.fillStyle = 'rgba(233,242,238,0.85)';
  ctx.beginPath(); ctx.arc(-35, 0, 6, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(5, 4, 6, 0, Math.PI*2); ctx.fill();

  // smile
  ctx.strokeStyle = 'rgba(233,242,238,0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(-10, 20, 18, 0.15*Math.PI, 0.85*Math.PI);
  ctx.stroke();

  // tiny claws
  ctx.strokeStyle = 'rgba(124,240,182,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-55, -20); ctx.lineTo(-70, -48);
  ctx.moveTo(-40, -22); ctx.lineTo(-52, -50);
  ctx.stroke();

  ctx.restore();
}

function updateHistoryUI(){
  const s = getState();
  bestWpmEl.textContent = s.bestWpm == null ? '—' : `${s.bestWpm} WPM`;
  bestAccEl.textContent = s.bestAcc == null ? '—' : `${s.bestAcc}%`;
  trailsCompletedEl.textContent = String(s.completed || 0);

  const items = (s.history||[]).slice(-8).reverse();
  historyListEl.innerHTML = '';
  if(items.length === 0){
    const div = document.createElement('div');
    div.className = 'muted';
    div.textContent = 'No trails yet. Start one when you feel ready.';
    historyListEl.appendChild(div);
    return;
  }

  for(const it of items){
    const row = document.createElement('div');
    row.className = 'histItem';
    const left = document.createElement('div');
    left.className = 'left';
    left.innerHTML = `<div class="b">${Math.round(it.wpm)} WPM · ${Math.round(it.acc*100)}% · ${it.mistakes} mistakes</div><div class="t">${escapeText(it.seedTag)} · ${it.durationSec}s · ${new Date(it.at).toLocaleString()}</div>`;
    const right = document.createElement('div');
    right.className = 'muted';
    right.textContent = it.mode;
    row.appendChild(left);
    row.appendChild(right);
    historyListEl.appendChild(row);
  }
}

function setPrompt({prompt, seedTag}){
  active.prompt = prompt;
  active.seedTag = seedTag;
  promptTextEl.textContent = prompt;
  seedLabel.textContent = seedTag;
  promptPill.textContent = 'leaf-line';
  typingInput.value = '';
  setLiveStats({timeLeft:null, wpm:null, acc:null, mistakes:null});
  slothLineEl.textContent = slothSays({running:false});

  // postcard preview baseline
  const base = computeStats(prompt, '', active.durationSec);
  renderPostcard({result: base, prompt, seedTag});
}

function setLiveStats({timeLeft, wpm, acc, mistakes}){
  timeLeftEl.textContent = (timeLeft==null) ? '—' : `${timeLeft}s`;
  wpmEl.textContent = (wpm==null) ? '—' : String(Math.round(wpm));
  accEl.textContent = (acc==null) ? '—' : `${Math.round(acc*100)}%`;
  mistakesEl.textContent = (mistakes==null) ? '—' : String(mistakes);
}

function startRun(){
  if(active.running) return;
  active.durationSec = parseInt(durationSelect.value,10) || 60;
  active.mode = modeSelect.value;
  active.packName = packSelect.value;

  if(!active.prompt) setNewPrompt();

  active.running = true;
  typingInput.focus();
  const start = Date.now();
  active.startedAtMs = start;
  active.endsAtMs = start + active.durationSec * 1000;

  startBtn.disabled = true;
  newPromptBtn.disabled = true;
  modeSelect.disabled = true;
  packSelect.disabled = true;
  durationSelect.disabled = true;

  tick();
}

function finishRun(){
  active.running = false;

  startBtn.disabled = false;
  newPromptBtn.disabled = false;
  modeSelect.disabled = false;
  packSelect.disabled = false;
  durationSelect.disabled = false;

  const typed = typingInput.value;
  const result = computeStats(active.prompt, typed, active.durationSec);

  // persist
  const s = getState();
  s.history = Array.isArray(s.history) ? s.history : [];
  s.history.push({
    at: nowIso(),
    mode: active.mode,
    packName: active.packName,
    durationSec: active.durationSec,
    seedTag: active.seedTag,
    prompt: active.prompt,
    typed,
    wpm: result.wpm,
    acc: result.acc,
    mistakes: result.mistakes
  });
  s.completed = (s.completed || 0) + 1;

  const w = Math.round(result.wpm);
  const a = Math.round(result.acc*100);
  if(s.bestWpm == null || w > s.bestWpm) s.bestWpm = w;
  if(s.bestAcc == null || a > s.bestAcc) s.bestAcc = a;

  // keep history reasonable
  if(s.history.length > 60) s.history = s.history.slice(-60);
  setState(s);

  updateHistoryUI();

  slothLineEl.textContent = result.acc >= 0.92 ? 'Trail complete. Cozy accuracy.' : 'Trail complete. Gentle practice.';

  renderPostcard({result, prompt: active.prompt, seedTag: active.seedTag});
}

function tick(){
  if(!active.running) return;
  const now = Date.now();
  const timeLeft = Math.max(0, Math.ceil((active.endsAtMs - now)/1000));

  const typed = typingInput.value;
  const result = computeStats(active.prompt, typed, active.durationSec);

  setLiveStats({timeLeft, wpm: result.wpm, acc: result.acc, mistakes: result.mistakes});
  slothLineEl.textContent = slothSays({running:true, acc: result.acc, wpm: result.wpm, timeLeft});
  renderPostcard({result, prompt: active.prompt, seedTag: active.seedTag});

  if(now >= active.endsAtMs){
    finishRun();
    return;
  }

  requestAnimationFrame(tick);
}

function setNewPrompt(){
  const {prompt, seedTag} = choosePrompt({mode: modeSelect.value, packName: packSelect.value});
  setPrompt({prompt, seedTag});
}

async function exportPNG(){
  postcard.toBlob((blob)=>{
    if(!blob) return;
    const a = document.createElement('a');
    const safe = (active.seedTag || 'trail').replace(/[^a-z0-9\-_. ]/gi,'').trim().replace(/\s+/g,'-').toLowerCase();
    a.href = URL.createObjectURL(blob);
    a.download = `sloth-type-trail-${safe || 'postcard'}.png`;
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

async function shareResults(){
  const s = getState();
  const last = (s.history||[]).slice(-1)[0];
  const tag = last ? last.seedTag : active.seedTag;
  const wpm = last ? Math.round(last.wpm) : '—';
  const acc = last ? Math.round(last.acc*100) : '—';
  const dur = last ? last.durationSec : active.durationSec;

  const url = (modeSelect.value==='daily') ? `${location.origin}${location.pathname}?d=${formatDateUTC(new Date())}` : `${location.origin}${location.pathname}`;

  const text = `Sloth Type Trail — ${tag}\nWPM ${wpm} · Accuracy ${acc}% · ${dur}s\n${url}`;

  try{
    await navigator.clipboard.writeText(text);
    slothLineEl.textContent = 'Copied share text to clipboard.';
  }catch{
    prompt('Copy this:', text);
  }
}

function resetAll(){
  if(!confirm('Reset local Sloth Type Trail data on this device?')) return;
  localStorage.removeItem(LS_KEY);
  updateHistoryUI();
  setNewPrompt();
}

// PWA install
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e)=>{
  e.preventDefault();
  deferredPrompt = e;
  installBtn.hidden = false;
});
installBtn?.addEventListener('click', async()=>{
  if(!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.hidden = true;
});

// Service worker
if('serviceWorker' in navigator){
  window.addEventListener('load', ()=>{
    navigator.serviceWorker.register('./sw.js').catch(()=>{});
  });
}

// Events
startBtn.addEventListener('click', startRun);
newPromptBtn.addEventListener('click', ()=>{
  if(active.running) return;
  setNewPrompt();
});
resetBtn.addEventListener('click', resetAll);
exportBtn.addEventListener('click', exportPNG);
shareBtn.addEventListener('click', shareResults);

modeSelect.addEventListener('change', ()=>{ if(!active.running) setNewPrompt(); });
packSelect.addEventListener('change', ()=>{ if(!active.running) setNewPrompt(); });
durationSelect.addEventListener('change', ()=>{
  if(active.running) return;
  active.durationSec = parseInt(durationSelect.value,10) || 60;
  // re-render preview with new duration
  const base = computeStats(active.prompt, typingInput.value, active.durationSec);
  renderPostcard({result: base, prompt: active.prompt, seedTag: active.seedTag});
});

// init
initPacks();
updateHistoryUI();
setNewPrompt();
