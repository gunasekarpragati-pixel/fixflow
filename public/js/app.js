/* ------------------------------------------------------------------ *
 *  FixCall – main app logic / screen orchestration                   *
 * ------------------------------------------------------------------ */

const sm   = new SpeechManager();
const call = new CallSimulator(sm);
call.enableServerMode(); // responses come via SSE, not mic

let currentLang   = 'en-IN';
let currentJob    = null;
let allJobs       = [];
let confirmVoice  = false;

// Active SSE connection for the current call
let activeSSE = null;

// ----------------------------------------------------------------
// Screen management
// ----------------------------------------------------------------
const SCREENS = ['home','listening','confirm','calling','confirmed','jobs'];
function show(name) {
  SCREENS.forEach(s => {
    const el = document.getElementById('screen-' + s);
    if (el) el.classList.toggle('active', s === name);
  });
}

// ----------------------------------------------------------------
// Boot
// ----------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  checkConfig();
  loadJobs();
  bindEvents();
  show('home');

  if (!sm.isSupported) {
    document.getElementById('no-speech-notice').style.display = 'block';
    document.getElementById('mic-btn').style.display = 'none';
  }
});

function checkConfig() {
  fetch('/api/config')
    .then(r => r.json())
    .then(c => { if (!c.hasAIKey) document.getElementById('ai-banner').style.display = 'block'; })
    .catch(() => document.getElementById('ai-banner').style.display = 'block');
}

// ----------------------------------------------------------------
// Event bindings
// ----------------------------------------------------------------
function bindEvents() {
  q('#lang-toggle').addEventListener('click', toggleLang);
  q('#jobs-nav-btn').addEventListener('click', openJobsScreen);

  q('#mic-btn').addEventListener('click', beginListening);
  q('#fallback-submit').addEventListener('click', () => {
    const t = q('#fallback-input').value.trim();
    if (t) handleTranscript(t);
  });
  q('#fallback-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); q('#fallback-submit').click(); }
  });

  q('#cancel-listen').addEventListener('click', () => { sm.stop(); sm.cancelSpeak(); show('home'); });
  q('#edit-transcript-btn').addEventListener('click', openTranscriptEdit);
  q('#transcript-edit-save').addEventListener('click', saveTranscriptEdit);
  q('#noise-submit').addEventListener('click', () => {
    const t = q('#noise-input').value.trim();
    if (t) handleTranscript(t);
  });

  q('#btn-yes-call').addEventListener('click', beginCall);
  q('#btn-change').addEventListener('click', () => {
    confirmVoice = false; sm.stop(); sm.cancelSpeak(); beginListening();
  });
  q('#btn-cancel-job').addEventListener('click', () => {
    confirmVoice = false; sm.stop(); sm.cancelSpeak();
    currentJob = null; show('home');
  });

  q('#btn-manual-accept').addEventListener('click', () => {
    call.manualAccept(q('#btn-manual-accept').dataset.time || 'morning');
  });
  q('#btn-manual-decline').addEventListener('click', () => call.manualDecline());

  q('#btn-new-request').addEventListener('click', () => { sm.resetFailCount(); show('home'); });
  q('#btn-view-jobs').addEventListener('click', openJobsScreen);

  q('#close-jobs').addEventListener('click', () => show('home'));
  q('#filter-building').addEventListener('change', renderJobsList);
  q('#filter-status').addEventListener('change', renderJobsList);
}

function q(sel) { return document.querySelector(sel); }

// ----------------------------------------------------------------
// Language toggle
// ----------------------------------------------------------------
function toggleLang() {
  currentLang = currentLang === 'en-IN' ? 'ta-IN' : 'en-IN';
  sm.setLang(currentLang);
  q('#lang-toggle').textContent = currentLang === 'en-IN' ? 'EN' : 'TA';
}

// ----------------------------------------------------------------
// LISTENING FLOW
// ----------------------------------------------------------------
let liveTranscript = '';

function beginListening() {
  liveTranscript = '';
  q('#live-transcript').textContent = '';
  q('#transcript-edit-area').style.display = 'none';
  q('#noise-fallback').style.display = 'none';
  q('#mic-btn-listen').classList.add('active');
  show('listening');

  sm.listen({
    onStart: () => {
      q('#listen-status').textContent = currentLang === 'ta-IN' ? 'கேக்குறேன்…' : 'Listening…';
    },
    onInterim: (t) => { q('#live-transcript').textContent = liveTranscript + t; },
    onFinal: (t) => {
      liveTranscript += (liveTranscript ? ' ' : '') + t;
      q('#live-transcript').textContent = liveTranscript;
      handleTranscript(liveTranscript);
    },
    onNoSpeech: (showFallback) => {
      if (showFallback) {
        q('#noise-fallback').style.display = 'block';
        sm.speak("Sorry, it's a bit noisy. Please type your request.", 'en-IN');
      } else {
        sm.speak("Sorry, I didn't catch that. Please say it again.", 'en-IN', () => beginListening());
      }
    },
    onError: (err) => {
      if (err === 'not_allowed') {
        q('#noise-fallback').style.display = 'block';
        q('#noise-fallback-label').textContent = 'Microphone access denied. Please type your request:';
      } else if (err === 'not_supported') {
        q('#no-speech-notice').style.display = 'block';
        q('#mic-btn').style.display = 'none';
        show('home');
      } else {
        q('#noise-fallback').style.display = 'block';
      }
    }
  });
}

function openTranscriptEdit() {
  q('#transcript-edit-area').style.display = 'block';
  q('#transcript-textarea').value = liveTranscript;
  q('#transcript-textarea').focus();
}

function saveTranscriptEdit() {
  const t = q('#transcript-textarea').value.trim();
  if (!t) return;
  liveTranscript = t;
  q('#live-transcript').textContent = t;
  q('#transcript-edit-area').style.display = 'none';
  handleTranscript(t);
}

// ----------------------------------------------------------------
// PARSING & CONFIRM
// ----------------------------------------------------------------
function handleTranscript(transcript) {
  sm.stop();
  const parsed = parseRequest(transcript);
  const workers = DATA.workers.filter(w =>
    w.trade === parsed.trade && parsed.building && w.buildings.includes(parsed.building)
  );
  currentJob = {
    ...parsed, transcript, workers,
    primaryWorker: workers[0] || null,
    confirmedTime: null, price: null, apiId: null, status: 'Requested'
  };
  showConfirmScreen();
}

function showConfirmScreen() {
  const j = currentJob;
  show('confirm');

  q('#c-building').textContent = j.building || '—';
  q('#c-room').textContent     = j.room     || '—';
  q('#c-issue').textContent    = j.issueDesc || (j.trade ? j.trade + ' issue' : '—');
  q('#c-trade').textContent    = j.trade    || '—';
  q('#c-time').textContent     = fmtTime(j.time) || '—';
  q('#c-worker').textContent   = j.primaryWorker
    ? `${j.primaryWorker.name} (${j.primaryWorker.trade})`
    : (j.building ? 'No technician for this building' : 'Choose building first');
  q('#c-urgency-row').style.display = j.urgency ? 'flex' : 'none';
  q('#missing-info').style.display  = 'none';
  q('#confirm-buttons').style.display = 'flex';

  const fuzz = q('#fuzzy-notice');
  if (j.buildingFuzzy && j.building) {
    fuzz.textContent = `I heard something close — did you mean ${j.building}?`;
    fuzz.style.display = 'block';
  } else {
    fuzz.style.display = 'none';
  }

  const missing = getMissing(j);
  if (missing) {
    renderMissingChips(missing);
  } else if (j.primaryWorker) {
    const timeStr  = fmtTime(j.time) || 'as soon as possible';
    const confirmMsg =
      `${j.issueDesc || j.trade} at ${j.building}, Room ${j.room}, ${timeStr}. ` +
      `Shall I call ${j.primaryWorker.name}, ${DATA.ownerName}'s ${j.primaryWorker.trade}?`;
    setTimeout(() => sm.speak(confirmMsg, 'en-IN'), 400);
    listenForConfirmVoice();
  }
}

function getMissing(j) {
  if (!j.building) return 'building';
  if (!j.room)     return 'room';
  if (!j.trade)    return 'trade';
  return null;
}

function renderMissingChips(field) {
  q('#confirm-buttons').style.display = 'none';
  q('#missing-info').style.display    = 'block';
  const qEl = q('#missing-question');
  const ch  = q('#missing-chips');
  ch.innerHTML = '';

  if (field === 'building') {
    qEl.textContent = 'Which building? / எந்த building?';
    sm.speak('Which building? Adyar, Velachery, or Thoraipakkam?', 'en-IN');
    DATA.buildings.forEach(b => addChip(ch, b, () => {
      currentJob.building = b;
      currentJob.workers  = DATA.workers.filter(w =>
        w.trade === currentJob.trade && w.buildings.includes(b));
      currentJob.primaryWorker = currentJob.workers[0] || null;
      showConfirmScreen();
    }));
  } else if (field === 'room') {
    qEl.textContent = 'Which room number? / Room எத்தனை?';
    sm.speak('Which room number?', 'en-IN');
    const inp = document.createElement('input');
    inp.type = 'number'; inp.placeholder = 'Room no.'; inp.className = 'chip-input';
    const btn = document.createElement('button');
    btn.textContent = 'OK'; btn.className = 'chip';
    btn.onclick = () => { if (!inp.value) return; currentJob.room = inp.value; showConfirmScreen(); };
    ch.appendChild(inp); ch.appendChild(btn);
  } else if (field === 'trade') {
    qEl.textContent = 'What type of repair?';
    sm.speak('What type of repair? AC, Electrical, Plumbing, Carpentry, Housekeeping, or Security?', 'en-IN');
    ['AC mechanic','Electrician','Plumber','Carpenter','Housekeeping','Security'].forEach(t =>
      addChip(ch, t, () => {
        currentJob.trade   = t;
        currentJob.workers = DATA.workers.filter(w =>
          w.trade === t && currentJob.building && w.buildings.includes(currentJob.building));
        currentJob.primaryWorker = currentJob.workers[0] || null;
        showConfirmScreen();
      })
    );
  }
}

function addChip(container, label, onClick) {
  const btn = document.createElement('button');
  btn.className = 'chip'; btn.textContent = label; btn.onclick = onClick;
  container.appendChild(btn);
}

function listenForConfirmVoice() {
  confirmVoice = true;
  setTimeout(() => {
    if (!confirmVoice) return;
    sm.listen({
      onFinal: (t) => {
        if (!confirmVoice) return;
        const lo = t.toLowerCase();
        const isYes  = ['yes','aamam','haan','ha','ok','call','sure','correct','aaama'].some(k => lo.includes(k));
        const isNo   = ['no','illa','nahi','cancel'].some(k => lo.includes(k));
        const change = ['change','edit','modify'].some(k => lo.includes(k));
        if (isYes && !isNo)  { confirmVoice = false; beginCall(); }
        else if (change)     { confirmVoice = false; q('#btn-change').click(); }
        else if (isNo)       { confirmVoice = false; q('#btn-cancel-job').click(); }
      }
    });
  }, 2800);
}

// ----------------------------------------------------------------
// CALL SCRIPT BUILDER  (shared with tradesman page via server)
// ----------------------------------------------------------------
function buildCallScript(worker, job) {
  const isTamil = worker.language === 'Tamil';
  const { building, room, issueDesc, trade, time, urgency } = job;
  const timeLabel = fmtTime(time) || 'as soon as possible';
  const urgStr    = urgency ? (isTamil ? 'Emergency issue. ' : 'This is urgent. ') : '';
  const problem   = issueDesc || trade;
  const owner     = DATA.ownerName;

  return isTamil
    ? `Vanakkam ${worker.name}, naan FixCall pesuren, ${owner} koopittar. ` +
      `${building} building Room ${room} la ${problem} irukku. ` +
      `${urgStr}${timeLabel} vara mudiyuma?`
    : `Hello ${worker.name}, this is FixCall calling on behalf of ${owner}. ` +
      `${building} building, Room ${room} — ${problem}. ` +
      `${urgStr}Can you come ${timeLabel}?`;
}

// ----------------------------------------------------------------
// CALL FLOW
// ----------------------------------------------------------------
let _calling = false;
async function beginCall() {
  if (_calling) return;
  _calling = true;
  confirmVoice = false;
  sm.stop(); sm.cancelSpeak();

  if (!currentJob.workers || !currentJob.workers.length) {
    _calling = false;
    sm.speak('Sorry, no technician is available for this trade and building.', 'en-IN');
    return;
  }

  const saved = await apiPost('/api/jobs', {
    building:   currentJob.building,
    room:       currentJob.room,
    trade:      currentJob.trade,
    time:       currentJob.time,
    urgency:    currentJob.urgency,
    transcript: currentJob.transcript,
    workerName: currentJob.primaryWorker?.name,
    status: 'Calling'
  });
  currentJob.apiId = saved.id;

  _calling = false;
  show('calling');
  // Hide demo link until a server call is created
  q('#demo-link').style.display = 'none';
  q('#tradesman-responded').style.display = 'none';

  const job = currentJob;
  const timeLabel = fmtTime(job.time) || 'as soon as possible';

  call.start(job.workers, {
    building:  job.building,
    room:      job.room,
    trade:     job.trade,
    issueDesc: job.issueDesc,
    timeLabel,
    urgency:   job.urgency,
    scriptOverride: {} // filled per-worker in onCallingAsync
  }, {
    // Sync: immediate UI update
    onCalling: (w) => {
      q('#calling-avatar').textContent   = w.name[0];
      q('#calling-name').textContent     = `Calling ${w.name}…`;
      q('#calling-trade').textContent    = w.trade;
      q('#calling-phone').textContent    = w.phone;
      q('#call-status-text').textContent = 'Ringing…';
      q('#call-script-box').style.display   = 'none';
      q('#tradesman-reply').style.display   = 'none';
      q('#call-buttons').style.display      = 'none';
      q('#call-timer').style.display        = 'none';
      q('#tradesman-responded').style.display = 'none';
      q('#demo-link').style.display         = 'none';
      if (currentJob.apiId) apiPatch(`/api/jobs/${currentJob.apiId}`, { status: 'Calling', workerName: w.name });
    },

    // Async: create server call + subscribe SSE before ring delay fires
    onCallingAsync: async (w) => {
      try {
      // Close any previous SSE connection
      if (activeSSE) { activeSSE.close(); activeSSE = null; }

      const script = buildCallScript(w, job);
      // Store for callSimulator to pick up
      call.job.scriptOverride[w.name] = script;

      const serverCall = await apiPost('/api/calls', {
        jobId:       currentJob.apiId,
        workerName:  w.name,
        workerPhone: w.phone,
        building:    job.building,
        room:        job.room,
        trade:       job.trade,
        issueDesc:   job.issueDesc,
        timeLabel,
        urgency:     job.urgency,
        language:    w.language,
        callScript:  script,
        ownerName:   DATA.ownerName
      });

      // Show demo link
      const demoLink = q('#demo-link');
      demoLink.href        = `/tradesman?callId=${serverCall.id}`;
      demoLink.textContent = `Demo: open ${w.name}'s phone ↗`;
      demoLink.style.display = 'inline';

      // Subscribe to SSE for this call
      activeSSE = new EventSource(`/api/calls/${serverCall.id}/events`);
      activeSSE.onmessage = (e) => {
        const ev = JSON.parse(e.data);
        if (ev.type === 'state') return; // reconnect echo, ignore

        if (ev.type === 'answered') {
          q('#call-status-text').textContent = `${w.name} answered…`;
          const responded = q('#tradesman-responded');
          responded.textContent = `📱 ${w.name} picked up`;
          responded.style.display = 'block';
        } else if (ev.type === 'accepted') {
          activeSSE.close(); activeSSE = null;
          call.resolveFromServer(true, ev.confirmedTime, ev.price);
        } else if (ev.type === 'declined') {
          activeSSE.close(); activeSSE = null;
          call.resolveFromServer(false, null, null);
        }
      };
      activeSSE.onerror = () => {
        // SSE dropped — owner can still use manual buttons
      };
      } catch (err) {
        console.error('[FixCall] onCallingAsync error:', err && err.message, err);
      }
    },

    onScript: (script) => {
      q('#call-script-text').textContent  = script;
      q('#call-script-box').style.display = 'block';
      q('#call-status-text').textContent  = 'FixCall is speaking…';
    },

    onListening: () => {
      q('#tradesman-reply').style.display   = 'block';
      q('#call-buttons').style.display      = 'flex';
      q('#call-timer').style.display        = 'block';
      q('#call-status-text').textContent    = 'Waiting for reply…';
      const defaultTime = fmtTime(job.time) || 'morning';
      q('#btn-manual-accept').textContent   = `✓ Accept (${defaultTime})`;
      q('#btn-manual-accept').dataset.time  = defaultTime;
    },

    onReplyInterim: (t) => { q('#reply-transcript').textContent = t; },
    onReplyFinal:   (t) => {
      q('#reply-transcript').textContent = t;
      q('#call-buttons').style.display   = 'none';
    },

    onTimer: (n) => {
      q('#timer-display').textContent    = n;
      q('#timer-display').style.color    = n <= 5 ? '#C62828' : '';
    },

    onAccepted: (w, time, price) => confirmBooking(w, time, price),

    onTryingNext: (w) => {
      const prevName = call.workers[call.idx - 1]?.name || 'Technician';
      q('#call-status-text').textContent = `${prevName} unavailable. Trying ${w.name}…`;
      q('#call-buttons').style.display   = 'none';
      q('#call-timer').style.display     = 'none';
      q('#tradesman-responded').style.display = 'none';
    },

    onNoOne: () => {
      q('#call-status-text').textContent = 'No one available today.';
      sm.speak('No technician is available right now. Would you like to try tomorrow?', 'en-IN');
      if (currentJob.apiId) apiPatch(`/api/jobs/${currentJob.apiId}`, { status: 'Failed' });
      loadJobs();
      setTimeout(() => show('home'), 3500);
    },

    onAmbiguous: () => {
      q('#call-buttons').style.display   = 'flex';
      q('#call-status-text').textContent = 'Reply unclear — use buttons below';
    }
  });
}

// ----------------------------------------------------------------
// BOOKING CONFIRMED
// ----------------------------------------------------------------
function buildConfirmedTime(detectedTime, jobTime) {
  const t   = (jobTime || '').toLowerCase();
  const day = t.includes('tomorrow') ? 'tomorrow' : t.includes('today') ? 'today' : null;
  if (detectedTime && day) return `${day} at ${detectedTime}`;
  if (detectedTime) return `at ${detectedTime}`;
  return fmtTime(jobTime) || 'soon';
}

function confirmBooking(worker, detectedTime, price) {
  if (activeSSE) { activeSSE.close(); activeSSE = null; }

  const job = currentJob;
  job.confirmedTime  = buildConfirmedTime(detectedTime, job.time);
  job.price          = price ? `Rs ${price}` : null;
  job.assignedWorker = worker;

  if (job.apiId) {
    apiPatch(`/api/jobs/${job.apiId}`, {
      status:        'Confirmed',
      workerName:    worker.name,
      confirmedTime: job.confirmedTime,
      price:         job.price
    });
  }

  show('confirmed');

  let msg = `Done. ${worker.name} will come to ${job.building} Room ${job.room} ${job.confirmedTime}`;
  if (job.price) msg += `, around ${job.price}`;
  msg += '.';

  q('#confirmed-message').textContent = msg;
  q('#confirmed-time').textContent    = new Date().toLocaleTimeString('en-IN',
    { hour: '2-digit', minute: '2-digit' });

  sm.speak(msg, 'en-IN');
  loadJobs();
}

// ----------------------------------------------------------------
// JOBS LIST
// ----------------------------------------------------------------
async function loadJobs() {
  try { const r = await fetch('/api/jobs'); allJobs = await r.json(); renderTodayJobs(); }
  catch (_) {}
}

function renderTodayJobs() {
  const wrap = q('#jobs-by-building');
  if (!allJobs.length) {
    wrap.innerHTML = '<p class="no-jobs">No jobs yet · இன்னும் வேலை இல்ல</p>';
    return;
  }
  const byBuilding = {};
  allJobs.forEach(j => { if (!byBuilding[j.building]) byBuilding[j.building] = []; byBuilding[j.building].push(j); });
  wrap.innerHTML = '';
  for (const [bld, list] of Object.entries(byBuilding)) {
    const sec = document.createElement('div');
    sec.className = 'building-section';
    sec.innerHTML = `<h3>${bld}</h3>`;
    list.slice(0, 5).forEach(j => sec.appendChild(jobCard(j, true)));
    wrap.appendChild(sec);
  }
}

function openJobsScreen() { show('jobs'); renderJobsList(); }

function renderJobsList() {
  const bld = q('#filter-building').value;
  const st  = q('#filter-status').value;
  let list  = allJobs;
  if (bld) list = list.filter(j => j.building === bld);
  if (st)  list = list.filter(j => j.status   === st);
  const wrap = q('#jobs-list');
  wrap.innerHTML = '';
  if (!list.length) { wrap.innerHTML = '<p class="no-jobs">No jobs found</p>'; return; }
  list.forEach(j => wrap.appendChild(jobCard(j, false)));
}

function jobCard(j, compact) {
  const card = document.createElement('div');
  card.className = `job-card-item status-border-${j.status.toLowerCase()}`;
  const badgeCls = { Requested:'badge-requested', Calling:'badge-calling',
    Confirmed:'badge-confirmed', Done:'badge-done', Failed:'badge-failed' }[j.status] || 'badge-requested';
  card.innerHTML = `
    <div class="jc-row">
      <div>
        <span class="jc-trade">${j.trade || '—'}</span>
        <span class="jc-loc"> · Room ${j.room || '—'}</span>
        ${j.urgency ? '<span class="urgent-dot">🔴</span>' : ''}
      </div>
      <span class="status-badge ${badgeCls}">${j.status}</span>
    </div>
    ${!compact ? `
      <div class="jc-details">
        <span>🏢 ${j.building || '—'}</span>
        ${j.workerName    ? `<span>👷 ${j.workerName}</span>`     : ''}
        ${j.confirmedTime ? `<span>🕐 ${j.confirmedTime}</span>`  : ''}
        ${j.price         ? `<span>💰 ${j.price}</span>`          : ''}
      </div>
      ${j.status !== 'Done' && j.status !== 'Failed'
        ? `<button class="btn-mark-done" data-id="${j.id}">Mark Done ✓</button>` : ''}
    ` : ''}
  `;
  if (!compact) {
    const btn = card.querySelector('.btn-mark-done');
    if (btn) btn.addEventListener('click', () => markDoneWithFollowup(j));
  }
  return card;
}

async function markDoneWithFollowup(job) {
  await apiPatch(`/api/jobs/${job.id}`, { status: 'Done' });
  loadJobs(); renderJobsList();

  if (!job.building || !job.room) return;

  const isTamil = currentLang === 'ta-IN';
  const q = isTamil
    ? 'என்ன brand, model?'
    : 'What was the brand and model of the appliance?';

  sm.stop(); sm.cancelSpeak();
  sm.speak(q, isTamil ? 'ta-IN' : 'en-IN', () => {
    sm.listen({
      onFinal: async (t) => {
        if (!t || !t.trim()) return;
        await apiPost('/api/rooms', {
          building:     job.building,
          room:         job.room,
          trade:        job.trade,
          issueDesc:    job.issueDesc,
          workerName:   job.workerName,
          confirmedTime:job.confirmedTime,
          cost:         job.price,
          appliance:    t.trim(),
          jobId:        job.id
        });
        sm.speak('Saved!', 'en-IN');
      },
      onNoSpeech: () => {},
      onError:    () => {}
    });
  });
}

// ----------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------
function fmtTime(t) {
  const map = { today:'today', tomorrow:'tomorrow morning', morning:'this morning',
    evening:'this evening', 'today morning':'today morning', 'today evening':'today evening',
    'tomorrow morning':'tomorrow morning', 'tomorrow evening':'tomorrow evening' };
  return map[t] || t;
}

async function apiPost(url, body) {
  const r = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  return r.json();
}

async function apiPatch(url, body) {
  const r = await fetch(url, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  return r.json();
}
