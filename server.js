const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'portal_database.json');
const ADMIN_PIN = process.env.ADMIN_PIN || 'ADMIN2026';

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(__dirname));

// Default database seed
const DEFAULT_DB = {
  allowedMembers: [
    { rollId: '21951A0501', name: 'Karthik Kondoju', passcode: 'CTS101', active: true },
    { rollId: '21951A0502', name: 'Ananya Sharma', passcode: 'CTS102', active: true },
    { rollId: '21951A0503', name: 'Rahul Verma', passcode: 'CTS103', active: true }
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
    console.error('Error reading DB:', err);
    return JSON.parse(JSON.stringify(DEFAULT_DB));
  }
}

function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Cognizant Communication Assessment API Running' });
});

// Member Login Verification (supports both /api/login and /api/auth/member)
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
  const userObj = { rollId: member.rollId, name: member.name };
  res.json({
    ok: true,
    success: true,
    user: userObj,
    session: { role: 'member', ...userObj }
  });
});

// Admin PIN Verification (supports both /api/admin/verify and /api/auth/admin)
app.post(['/api/admin/verify', '/api/auth/admin'], (req, res) => {
  const { pin } = req.body || {};
  if (String(pin || '').trim().toUpperCase() === ADMIN_PIN.toUpperCase()) {
    return res.json({ ok: true, success: true });
  }
  res.status(401).json({ ok: false, success: false, error: 'Invalid Admin Master PIN.' });
});
// Get Portal Data (Leaderboard, Custom Questions, Members)
app.get('/api/portal-data', (req, res) => {
  const db = readDB();
  res.json({
    ok: true,
    attempts: db.attempts,
    customQuestions: db.customQuestions,
    allowedMembers: db.allowedMembers.map(({ rollId, name, active }) => ({ rollId, name, active }))
  });
});

// Admin: Get Full Whitelist (including passcodes)
app.post('/api/admin/members', (req, res) => {
  const { pin } = req.body || {};
  if (String(pin || '').trim() !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  const db = readDB();
  res.json({ ok: true, allowedMembers: db.allowedMembers });
});

// Admin: Add or Update Authorized Member
app.post('/api/admin/members/add', (req, res) => {
  const { pin, name, rollId, passcode } = req.body || {};
  if (String(pin || '').trim() !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  if (!name || !rollId || !passcode) {
    return res.status(400).json({ ok: false, error: 'Name, Roll ID, and Passcode are required.' });
  }
  const db = readDB();
  const normalizedId = String(rollId).trim().toUpperCase();
  const existingIdx = db.allowedMembers.findIndex(m => m.rollId.toUpperCase() === normalizedId);

  const memberObj = {
    rollId: normalizedId,
    name: String(name).trim(),
    passcode: String(passcode).trim(),
    active: true
  };

  if (existingIdx >= 0) {
    db.allowedMembers[existingIdx] = memberObj;
  } else {
    db.allowedMembers.push(memberObj);
  }
  writeDB(db);
  res.json({ ok: true, allowedMembers: db.allowedMembers });
});

// Admin: Remove Authorized Member
app.post('/api/admin/members/remove', (req, res) => {
  const { pin, rollId } = req.body || {};
  if (String(pin || '').trim() !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  const db = readDB();
  db.allowedMembers = db.allowedMembers.filter(
    m => m.rollId.toUpperCase() !== String(rollId || '').trim().toUpperCase()
  );
  writeDB(db);
  res.json({ ok: true, allowedMembers: db.allowedMembers });
});

// Save Submitted Assessment Attempt
app.post('/api/attempts', (req, res) => {
  const attempt = req.body;
  if (!attempt || !attempt.rollId) {
    return res.status(400).json({ ok: false, error: 'Invalid attempt payload.' });
  }
  const db = readDB();
  db.attempts.unshift({
    ...attempt,
    serverTimestamp: new Date().toISOString()
  });
  writeDB(db);
  res.json({ ok: true, attempts: db.attempts });
});

// Admin: Add Custom Question
app.post('/api/admin/questions', (req, res) => {
  const { pin, section, subCategory, item } = req.body || {};
  if (String(pin || '').trim() !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }
  const db = readDB();
  if (section === 'secA_read') {
    db.customQuestions.secA_read.push(item);
  } else if (section === 'secA_repeat') {
    db.customQuestions.secA_repeat.push(item);
  } else if (section === 'secB') {
    db.customQuestions.secB.push(item);
  } else if (section === 'secC' && subCategory && db.customQuestions.secC[subCategory]) {
    db.customQuestions.secC[subCategory].push(item);
  } else {
    return res.status(400).json({ ok: false, error: 'Invalid question section.' });
  }
  writeDB(db);
  res.json({ ok: true, customQuestions: db.customQuestions });
});

// Fallback route for front-end (Express v4 & v5 compatible)
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`=========================================================`);
  console.log(`Cognizant Communication Assessment Server Running!`);
  console.log(`Open in browser: http://localhost:${PORT}`);
  console.log(`Default Admin PIN: ${ADMIN_PIN}`);
  console.log(`=========================================================`);
});
