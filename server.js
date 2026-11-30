const express = require('express');
const path = require('path');

const app = express();
app.use(express.json());

// ================================================================
// JOBS
// ================================================================
let jobs = [];
let nextJobId = 1;

app.get('/api/config', (req, res) => {
  res.json({ hasAIKey: !!(process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY) });
});

app.get('/api/jobs', (req, res) => {
  let result = [...jobs];
  if (req.query.building) result = result.filter(j => j.building === req.query.building);
  if (req.query.status)   result = result.filter(j => j.status   === req.query.status);
  res.json(result.reverse());
});

app.post('/api/jobs', (req, res) => {
  const job = {
    id: nextJobId++,
    building:      req.body.building      || null,
    room:          req.body.room          || null,
    trade:         req.body.trade         || null,
    time:          req.body.time          || null,
    urgency:       req.body.urgency       || false,
    transcript:    req.body.transcript    || '',
    workerName:    req.body.workerName    || null,
    confirmedTime: req.body.confirmedTime || null,
    price:         req.body.price         || null,
    status:        req.body.status        || 'Requested',
    createdAt: new Date().toISOString()
  };
  jobs.push(job);
  res.json(job);
});

app.patch('/api/jobs/:id', (req, res) => {
  const id  = parseInt(req.params.id, 10);
  const idx = jobs.findIndex(j => j.id === id);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  jobs[idx] = { ...jobs[idx], ...req.body };
  res.json(jobs[idx]);
});

// ================================================================
// CALL SESSIONS + SSE
// ================================================================
const calls = {};
let nextCallId = 1;
const sseClients = {}; // callId → Set of res objects

// IMPORTANT: specific sub-paths must come BEFORE the /:id wildcard

// Active call lookup by worker name (tradesman page entry point)
app.get('/api/calls/active', (req, res) => {
  const { name } = req.query;
  if (!name) return res.status(400).json({ error: 'name required' });
  const active = Object.values(calls).find(c =>
    c.workerName === name && ['ringing', 'answered'].includes(c.status)
  );
  res.json(active || null);
});

// Create a call session (owner initiates)
app.post('/api/calls', (req, res) => {
  const id = `call_${nextCallId++}`;
  calls[id] = {
    id,
    jobId:       req.body.jobId       || null,
    workerName:  req.body.workerName  || '',
    workerPhone: req.body.workerPhone || '',
    building:    req.body.building    || '',
    room:        req.body.room        || '',
    trade:       req.body.trade       || '',
    issueDesc:   req.body.issueDesc   || '',
    timeLabel:   req.body.timeLabel   || '',
    urgency:     req.body.urgency     || false,
    language:    req.body.language    || 'English',
    callScript:  req.body.callScript  || '',
    ownerName:   req.body.ownerName   || 'the owner',
    status:      'ringing',
    confirmedTime: null,
    price:         null,
    createdAt: Date.now()
  };
  res.json(calls[id]);
});

// Get call by ID
app.get('/api/calls/:id', (req, res) => {
  const c = calls[req.params.id];
  if (!c) return res.status(404).json({ error: 'Not found' });
  res.json(c);
});

// Tradesman answers the phone
app.post('/api/calls/:id/answer', (req, res) => {
  const c = calls[req.params.id];
  if (!c) return res.status(404).json({ error: 'Not found' });
  c.status     = 'answered';
  c.answeredAt = Date.now();
  _pushSSE(req.params.id, { type: 'answered', workerName: c.workerName });
  res.json(c);
});

// Tradesman accepts or declines
app.post('/api/calls/:id/respond', (req, res) => {
  const c = calls[req.params.id];
  if (!c) return res.status(404).json({ error: 'Not found' });
  const { accepted, confirmedTime, price } = req.body;
  c.status        = accepted ? 'accepted' : 'declined';
  c.confirmedTime = confirmedTime || null;
  c.price         = price        || null;
  c.respondedAt   = Date.now();
  _pushSSE(req.params.id, {
    type: c.status,
    confirmedTime: c.confirmedTime,
    price: c.price
  });
  res.json(c);
});

// Owner subscribes to real-time call events via SSE
app.get('/api/calls/:id/events', (req, res) => {
  const id = req.params.id;
  if (!calls[id]) return res.status(404).end();

  res.setHeader('Content-Type',  'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection',    'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // nginx passthrough
  res.flushHeaders();

  if (!sseClients[id]) sseClients[id] = new Set();
  sseClients[id].add(res);

  // Send current state immediately so a reconnect doesn't miss events
  res.write(`data: ${JSON.stringify({ type: 'state', status: calls[id].status })}\n\n`);

  // Heartbeat to prevent proxy timeouts
  const hb = setInterval(() => {
    try { res.write(': ping\n\n'); } catch (_) { clearInterval(hb); }
  }, 20000);

  req.on('close', () => {
    clearInterval(hb);
    if (sseClients[id]) sseClients[id].delete(res);
  });
});

function _pushSSE(callId, event) {
  const data = `data: ${JSON.stringify(event)}\n\n`;
  (sseClients[callId] || new Set()).forEach(r => {
    try { r.write(data); } catch (_) {}
  });
}

// ================================================================
// ROOM HISTORY
// ================================================================
const roomHistory = [];
let nextHistoryId = 1;

app.post('/api/rooms', (req, res) => {
  const entry = {
    id:           nextHistoryId++,
    building:     req.body.building     || null,
    room:         req.body.room         || null,
    trade:        req.body.trade        || null,
    issueDesc:    req.body.issueDesc    || null,
    workerName:   req.body.workerName   || null,
    confirmedTime:req.body.confirmedTime|| null,
    cost:         req.body.cost         || null,
    appliance:    req.body.appliance    || null,
    jobId:        req.body.jobId        || null,
    date:         new Date().toISOString()
  };
  roomHistory.push(entry);
  res.json(entry);
});

app.get('/api/rooms', (req, res) => {
  res.json(roomHistory);
});

app.get('/api/rooms/:building/:room', (req, res) => {
  const history = roomHistory.filter(e =>
    e.building === req.params.building &&
    String(e.room) === String(req.params.room)
  );
  res.json(history);
});

// ================================================================
// PAGES
// ================================================================
app.get('/tradesman', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'tradesman.html'));
});

app.get('/team-phones', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'team-phones.html'));
});

app.get('/rooms', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'rooms.html'));
});

// Static files last
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`FixCall running → http://localhost:${PORT}`);
});
