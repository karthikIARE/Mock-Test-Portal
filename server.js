const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'portal_database.json');
const ADMIN_PIN = String(process.env.ADMIN_PIN || 'ADMIN2026').trim().toUpperCase();

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(__dirname));

const DEFAULT_DB = {
  allowedMembers: [
    { rollId: '23951A0206', name: 'K Karthik', passcode: '206', active: true },
    { rollId: '23951A0221', name: 'Sai teja', passcode: '221', active: true },
    { rollId: '23951A0225', name: 'Tapasi Maity', passcode: '225', active: true }
  ],
  attempts: [],
  customQuestions: {
    secA_read: [],
    secA_repeat: [],
    secB: [],
    secC: {
      sva: [],
      tenses: [],
      articles: [],
      prepositions: [],
      voice: [],
      correction: []
    }
  }
};

function readDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2), 'utf8');
      return JSON.parse(JSON.stringify(DEFAULT_DB));
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      allowedMembers: Array.isArray(parsed.allowedMembers) ? parsed.allowedMembers : DEFAULT_DB.allowedMembers,
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
      customQuestions: parsed.customQuestions || DEFAULT_DB.customQuestions
    };
  } catch (err) {
    console.error('Database read error:', err);
    return JSON.parse(JSON.stringify(DEFAULT_DB));
  }
}

function writeDB(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Database write error:', err);
  }
}

// Health Check
app.get('/api/health', (req, res) => {
  res.json({ ok: true, status: 'online', timestamp: new Date().toISOString() });
});

// Member Login Verification
app.post(['/api/login', '/api/auth/member'], (req, res) => {
  const { rollId, passcode } = req.body || {};
  if (!rollId || !passcode) {
    return res.status(400).json({ ok: false, success: false, error: 'Roll ID and Access Passcode are required.' });
  }
  const db = readDB();
  const member = db.allowedMembers.find(
    m => m.rollId.trim().toUpperCase() === String(rollId).trim().toUpperCase() &&
         m.passcode.trim() === String(passcode).trim() &&
         m.active !== false
  );
  if (!member) {
    return res.status(401).json({ ok: false, success: false, error: 'Access Denied: Invalid Roll ID or Passcode.' });
  }
  const session = { role: 'member', rollId: member.rollId, name: member.name };
  res.json({ ok: true, success: true, user: session, session });
});

// Admin Master PIN Verification
app.post(['/api/admin/verify', '/api/auth/admin'], (req, res) => {
  const { pin } = req.body || {};
  if (String(pin || '').trim().toUpperCase() === ADMIN_PIN) {
    return res.json({ ok: true, success: true });
  }
  res.status(401).json({ ok: false, success: false, error: 'Invalid Admin Master PIN.' });
});

// Portal Bootstrap Data
app.get('/api/portal-data', (req, res) => {
  const db = readDB();
  res.json({
    ok: true,
    attempts: db.attempts,
    customQuestions: db.customQuestions,
    allowedMembers: db.allowedMembers.map(({ rollId, name, active }) => ({ rollId, name, active }))
  });
});

// Get Whitelist Members
app.get('/api/members', (req, res) => {
  const db = readDB();
  res.json({ ok: true, members: db.allowedMembers });
});

app.post('/api/admin/members', (req, res) => {
  const { pin } = req.body || {};
  if (String(pin || '').trim().toUpperCase() !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  const db = readDB();
  res.json({ ok: true, allowedMembers: db.allowedMembers });
});

// Add or Update Member
app.post(['/api/members', '/api/admin/members/add'], (req, res) => {
  const { pin, name, rollId, passcode } = req.body || {};
  if (pin !== undefined && String(pin).trim().toUpperCase() !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  if (!name || !rollId || !passcode) {
    return res.status(400).json({ ok: false, error: 'Name, Roll ID, and Passcode are required.' });
  }
  const db = readDB();
  const normalizedId = String(rollId).trim().toUpperCase();
  const memberObj = {
    rollId: normalizedId,
    name: String(name).trim(),
    passcode: String(passcode).trim(),
    active: true
  };
  const idx = db.allowedMembers.findIndex(m => m.rollId.toUpperCase() === normalizedId);
  if (idx >= 0) db.allowedMembers[idx] = memberObj;
  else db.allowedMembers.unshift(memberObj);

  writeDB(db);
  res.json({ ok: true, members: db.allowedMembers, allowedMembers: db.allowedMembers });
});

// Remove Member
app.delete('/api/members/:rollId', (req, res) => {
  const rollId = String(req.params.rollId || '').trim().toUpperCase();
  const db = readDB();
  db.allowedMembers = db.allowedMembers.filter(m => m.rollId.toUpperCase() !== rollId);
  writeDB(db);
  res.json({ ok: true, members: db.allowedMembers, allowedMembers: db.allowedMembers });
});

app.post('/api/admin/members/remove', (req, res) => {
  const { pin, rollId } = req.body || {};
  if (String(pin || '').trim().toUpperCase() !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  const db = readDB();
  db.allowedMembers = db.allowedMembers.filter(
    m => m.rollId.toUpperCase() !== String(rollId || '').trim().toUpperCase()
  );
  writeDB(db);
  res.json({ ok: true, allowedMembers: db.allowedMembers });
});

// Attempts / Leaderboard
app.get('/api/attempts', (req, res) => {
  const db = readDB();
  res.json({ ok: true, attempts: db.attempts });
});

app.post('/api/attempts', (req, res) => {
  const attempt = req.body;
  if (!attempt || !attempt.candidate) {
    return res.status(400).json({ ok: false, error: 'Invalid attempt record.' });
  }
  const db = readDB();
  db.attempts.unshift({
    ...attempt,
    serverTimestamp: new Date().toISOString()
  });
  db.attempts = db.attempts.slice(0, 200);
  writeDB(db);
  res.json({ ok: true, attempts: db.attempts });
});

// Custom Questions
app.get('/api/questions/custom', (req, res) => {
  const db = readDB();
  res.json({ ok: true, customQuestions: db.customQuestions });
});

app.post(['/api/questions/custom', '/api/admin/questions'], (req, res) => {
  const payload = req.body || {};
  if (payload.pin !== undefined && String(payload.pin).trim().toUpperCase() !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  const db = readDB();
  if (payload.section && payload.item) {
    if (payload.section === 'secA_read') db.customQuestions.secA_read.push(payload.item);
    else if (payload.section === 'secA_repeat') db.customQuestions.secA_repeat.push(payload.item);
    else if (payload.section === 'secB') db.customQuestions.secB.push(payload.item);
    else if (payload.section === 'secC' && payload.subCategory && db.customQuestions.secC[payload.subCategory]) {
      db.customQuestions.secC[payload.subCategory].push(payload.item);
    }
  } else if (payload.prompt) {
    const sec = payload.sec || 'A_read';
    if (sec === 'A_read') db.customQuestions.secA_read.push(payload.prompt);
    else if (sec === 'A_repeat') db.customQuestions.secA_repeat.push(payload.prompt);
    else if (sec === 'B_speak') db.customQuestions.secB.push(payload.prompt);
    else if (sec === 'C_mcq') {
      db.customQuestions.secC.correction.push({
        q: payload.prompt,
        options: payload.options || [],
        answer: payload.answer || ''
      });
    }
  } else {
    return res.status(400).json({ ok: false, error: 'Question prompt is required.' });
  }
  writeDB(db);
  res.json({ ok: true, customQuestions: db.customQuestions });
});

// Front-End Fallback
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log('=========================================================');
  console.log(`Cognizant Communication Assessment Server Running on ${PORT}`);
  console.log('=========================================================');
});
