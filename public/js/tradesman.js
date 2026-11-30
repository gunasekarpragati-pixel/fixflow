/* ------------------------------------------------------------------ *
 *  FixCall – tradesman incoming-call page                            *
 * ------------------------------------------------------------------ */

const params = new URLSearchParams(location.search);
const callId = params.get('callId');
const name   = params.get('name');

let callData         = null;
let ringTimer        = null;
let standbyPollTimer = null;

// ----------------------------------------------------------------
// Boot
// ----------------------------------------------------------------
(async function init() {
  if (callId) {
    await loadCallById(callId);
  } else if (name) {
    await pollActiveCall(name);
  } else {
    showError('No call link found. Ask the owner to resend.');
  }
})();

async function loadCallById(id) {
  try {
    const r = await fetch(`/api/calls/${id}`);
    if (!r.ok) { showError('This call link has expired or is invalid.'); return; }
    callData = await r.json();
    renderForState(callData.status);
  } catch (_) {
    showError('Could not connect to FixCall server.');
  }
}

async function pollActiveCall(workerName, attempts = 0) {
  if (attempts >= 3) {
    showStandby(workerName);
    standbyPollTimer = setInterval(() => checkForCallStandby(workerName), 3000);
    return;
  }
  try {
    const r = await fetch(`/api/calls/active?name=${encodeURIComponent(workerName)}`);
    const c = await r.json();
    if (c) { callData = c; renderForState(c.status); }
    else {
      showState('loading');
      setTimeout(() => pollActiveCall(workerName, attempts + 1), 1500);
    }
  } catch (_) {
    setTimeout(() => pollActiveCall(workerName, attempts + 1), 2000);
  }
}

async function checkForCallStandby(workerName) {
  try {
    const r = await fetch(`/api/calls/active?name=${encodeURIComponent(workerName)}`);
    const c = await r.json();
    if (c) {
      clearInterval(standbyPollTimer);
      standbyPollTimer = null;
      callData = c;
      renderForState(c.status);
    }
  } catch (_) {}
}

// ----------------------------------------------------------------
// State routing
// ----------------------------------------------------------------
function renderForState(status) {
  if (status === 'ringing' || status === 'answered') {
    showRinging();
  } else if (status === 'accepted') {
    showDone('✅', `You confirmed this job. See you at ${callData.building} Room ${callData.room}!`);
  } else if (status === 'declined') {
    showDone('👋', 'You declined this job. No worries!');
  } else {
    showError('This call has already ended.');
  }
}

// ----------------------------------------------------------------
// RINGING screen
// ----------------------------------------------------------------
function showRinging() {
  const c = callData;
  document.getElementById('caller-sub').textContent =
    `on behalf of ${c.ownerName || 'the owner'}`;
  document.getElementById('worker-greeting').textContent = `Hello, ${c.workerName}!`;
  showState('ringing');
  startRingAnimation();
}

function startRingAnimation() {
  const fill      = document.getElementById('ring-timeout-fill');
  const countdown = document.getElementById('ring-countdown');
  let remaining   = 30;

  fill.style.transition = 'none';
  fill.style.width      = '100%';
  void fill.offsetWidth;
  fill.style.transition = 'width 30s linear';
  fill.style.width      = '0%';

  ringTimer = setInterval(() => {
    remaining--;
    countdown.textContent = remaining;
    if (remaining <= 0) {
      clearInterval(ringTimer);
      ringTimer = null;
      doDecline();
    }
  }, 1000);
}

function stopRingAnimation() {
  if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
}

document.getElementById('btn-answer').addEventListener('click', async () => {
  stopRingAnimation();
  try { await fetch(`/api/calls/${callData.id}/answer`, { method: 'POST' }); } catch (_) {}
  showActiveVoice();
});

document.getElementById('btn-decline-ring').addEventListener('click', () => {
  stopRingAnimation();
  doDecline();
});

async function doDecline() {
  await respond(false, null, null);
  showDone('👋', 'You declined the call. FixCall will try someone else.');
}

// ----------------------------------------------------------------
// ACTIVE CALL – voice-only flow
// ----------------------------------------------------------------
function showActiveVoice() {
  document.getElementById('active-worker-name').textContent = callData.workerName || '';
  showState('active');

  const lang = callData.language === 'Tamil' ? 'ta-IN' : 'en-IN';
  setVoiceStatus('🔊', 'FixCall is speaking…', '');

  speakText(callData.callScript || '', lang, () => listenForReply(lang, 0, {}));
}

function setVoiceStatus(icon, label, heard) {
  document.getElementById('voice-icon').textContent  = icon;
  document.getElementById('voice-label').textContent = label;
  document.getElementById('voice-heard').textContent = heard;
}

// ----------------------------------------------------------------
// Voice reply extraction
// ----------------------------------------------------------------
const YES_WORDS = ['seri', 'aamam', 'aa', 'aama', 'yes', 'ok', 'okay', 'correct',
                   'ha', 'haan', 'right', 'will come', 'coming', 'noted', 'fine',
                   'sari', 'sure'];
const NO_WORDS  = ['mudiyadhu', 'mudiyathu', 'busy', 'no', 'nope', 'illa', 'illai',
                   'nahi', 'not available', "can't", 'cant', 'unable'];

function parseReply(text) {
  const lo  = text.toLowerCase();
  const yes = YES_WORDS.some(k => lo.includes(k));
  const no  = NO_WORDS.some(k => lo.includes(k));

  const tMatch = lo.match(/(\d{1,2})\s*(mani|am|pm)/i)
              || lo.match(/\b(morning|evening|afternoon|noon|subah|maalai|kalai)\b/i);
  const time = tMatch ? tMatch[0].trim() : null;

  const pMatch = lo.match(/(?:rs\.?\s*|rupees?\s*)(\d+)/i)
              || lo.match(/(\d+)\s*(?:rs\.?|rupees?)/i)
              || lo.match(/\b(\d{3,5})\b/);
  const price = pMatch ? (pMatch[1] || pMatch[0]).replace(/\D/g, '') : null;

  return { yes, no, time, price };
}

function listenForReply(lang, attempt, collected) {
  if (attempt >= 2) { showFallback(); return; }

  setVoiceStatus('🎤', 'Listening…', '');

  listenOnce(lang, 8000, (transcript, err) => {
    if (err || !transcript) {
      listenForReply(lang, attempt + 1, collected);
      return;
    }

    setVoiceStatus('🎤', 'Got it…', `"${transcript}"`);
    const { yes, no, time, price } = parseReply(transcript);
    const got = {
      time:  collected.time  || time,
      price: collected.price || price
    };

    if (no && !yes && !got.time && !got.price) { decline(); return; }

    if (got.time && got.price) {
      confirmWithWorker(lang, got.time, got.price);
      return;
    }

    if (!got.time) {
      const q = lang === 'ta-IN'
        ? 'Eppo vara mudiyum? Time sollunga.'
        : 'What time can you come?';
      speakText(q, lang, () => listenForReply(lang, attempt + 1, got));
      return;
    }

    const q = lang === 'ta-IN' ? 'Evlo aagum?' : 'What is the approximate charge?';
    speakText(q, lang, () => listenForReply(lang, attempt + 1, got));
  });
}

function confirmWithWorker(lang, time, price) {
  const isTamil  = lang === 'ta-IN';
  const confirmMsg = isTamil
    ? `${time} la ${price} rupees. Correct-aa?`
    : `${time}, ${price} rupees. Is that correct?`;

  setVoiceStatus('🔊', 'Confirming…', '');

  speakText(confirmMsg, lang, () => {
    setVoiceStatus('🎤', 'Listening for confirmation…', '');
    listenOnce(lang, 6000, (transcript, err) => {
      if (!transcript || err) { accept(time, price); return; } // silence = confirm
      const { no, yes } = parseReply(transcript);
      if (no && !yes) decline();
      else accept(time, price);
    });
  });
}

async function accept(time, price) {
  setVoiceStatus('✅', 'Accepted!', `${time} · ₹${price}`);
  await respond(true, time, price);
  setTimeout(() => {
    showDone('✅',
      `Confirmed! See you at ${callData.building} Room ${callData.room} at ${time}. Rs ${price}.`);
  }, 1500);
}

async function decline() {
  setVoiceStatus('👋', 'Declining…', '');
  await respond(false, null, null);
  showDone('👋', 'You declined this job. FixCall will try someone else.');
}

function showFallback() {
  const card = document.getElementById('fallback-card');
  card.style.display = 'flex';
  setVoiceStatus('⌨️', 'Type your reply below:', '');

  document.getElementById('btn-fallback-accept').onclick = async () => {
    const time  = document.getElementById('fallback-time').value.trim()  || 'soon';
    const price = document.getElementById('fallback-price').value.trim() || '0';
    await accept(time, price);
  };
  document.getElementById('btn-fallback-decline').onclick = () => decline();
}

// ----------------------------------------------------------------
// API helper
// ----------------------------------------------------------------
async function respond(accepted, confirmedTime, price) {
  try {
    await fetch(`/api/calls/${callData.id}/respond`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ accepted, confirmedTime, price })
    });
  } catch (_) {}
}

// ----------------------------------------------------------------
// Speech helpers
// ----------------------------------------------------------------
function speakText(text, lang, onEnd) {
  if (!window.speechSynthesis) { onEnd && onEnd(); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.rate = 0.9;
  const voices = speechSynthesis.getVoices();
  const v = voices.find(v => v.lang === lang)
         || voices.find(v => v.lang.startsWith(lang.split('-')[0]));
  if (v) u.voice = v;
  u.onend  = () => onEnd && onEnd();
  u.onerror = () => onEnd && onEnd();
  speechSynthesis.speak(u);
}

function listenOnce(lang, timeoutMs, cb) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { cb(null, 'not_supported'); return; }

  const r = new SR();
  r.lang = lang;
  r.interimResults = false;
  r.maxAlternatives = 1;

  let done = false;
  const finish = (t, e) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    cb(t, e);
  };

  const timer = setTimeout(() => { try { r.abort(); } catch (_) {} finish(null, 'timeout'); }, timeoutMs);

  r.onresult = e => {
    const t = Array.from(e.results).map(r => r[0].transcript).join(' ');
    finish(t, null);
  };
  r.onerror = e  => finish(null, e.error);
  r.onend   = () => finish(null, 'no_speech');

  try { r.start(); } catch (_) { finish(null, 'start_error'); }
}

// ----------------------------------------------------------------
// State helpers
// ----------------------------------------------------------------
function showState(name) {
  ['loading','standby','ringing','active','done','error'].forEach(s => {
    const el = document.getElementById('state-' + s);
    if (el) el.style.display = s === name ? 'flex' : 'none';
  });
}

function showStandby(workerName) {
  document.getElementById('standby-name').textContent = workerName;
  showState('standby');
}

function showDone(icon, msg) {
  document.getElementById('done-icon').textContent    = icon;
  document.getElementById('done-message').textContent = msg;
  showState('done');
}

function showError(msg) {
  document.getElementById('error-message').textContent = msg;
  showState('error');
}

if (window.speechSynthesis) {
  speechSynthesis.getVoices();
  speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices();
}
