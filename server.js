require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const bcrypt = require('bcryptjs');
const https  = require('https');
const crypto = require('crypto');

const db = require('./db/database');
const { sendEliteUserEmails, sendWelcomeEmail, sendSubscriberStageEmails, sendLeadNotificationEmail } = require('./services/emailService');
const emailService = require('./services/emailService');
const { initScheduler, scheduleProperty } = require('./services/scheduler');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// ── Middleware ───────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'change-me-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000 },
}));

// ── File uploads ─────────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, path.join(__dirname, 'uploads')),
  filename: (_, file, cb) => cb(null, Date.now() + '-' + file.originalname.replace(/\s/g, '_')),
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

// ── Address validation (OpenStreetMap Nominatim) ─────────────────────────────
function nominatimSearch(address) {
  return new Promise(resolve => {
    const req = https.get({
      hostname: 'nominatim.openstreetmap.org',
      path: `/search?q=${encodeURIComponent(address)}&format=json&limit=1`,
      headers: { 'User-Agent': 'EliteProperties/1.0' },
    }, res => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve([]); } });
    });
    req.on('error', () => resolve(null));
    req.setTimeout(6000, () => { req.destroy(); resolve(null); });
  });
}

// ── n8n webhook trigger ──────────────────────────────────────────────────────
async function triggerN8nWebhook(event, property, extra = {}) {
  const webhookUrl = process.env.N8N_WEBHOOK_URL;
  if (!webhookUrl) return;
  const payload = JSON.stringify({ event, status: property.status, property, ...extra, timestamp: new Date().toISOString() });
  try {
    const url = new URL(webhookUrl);
    const mod = url.protocol === 'https:' ? https : http;
    await new Promise((resolve, reject) => {
      const req = mod.request({
        hostname: url.hostname, port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + (url.search || ''), method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      }, res => { res.on('data', () => {}); res.on('end', resolve); });
      req.on('error', reject);
      req.setTimeout(5000, () => { req.destroy(); resolve(); });
      req.write(payload);
      req.end();
    });
    console.log(`🔗 n8n webhook triggered: ${event} (${property.status})`);
  } catch (err) {
    console.error('n8n webhook failed:', err.message);
  }
}

// ── Auth middleware ──────────────────────────────────────────────────────────
function requireAuth(req, res, next) {
  if (req.session && req.session.agent) return next();
  res.status(401).json({ error: 'Not authenticated' });
}

// ── n8n API key middleware ───────────────────────────────────────────────────
function requireApiKey(req, res, next) {
  const key = req.headers['x-api-key'];
  const expected = process.env.N8N_API_KEY;
  if (key === expected) return next();
  // Fall back to session auth for admin use
  if (req.session && req.session.agent) return next();
  res.status(401).json({ error: 'Unauthorized' });
}

// ── Auth routes ──────────────────────────────────────────────────────────────
app.post('/auth/login', (req, res) => {
  const { username, password } = req.body;
  const agent = db.getAgentByUsername.get(username);
  if (!agent || !bcrypt.compareSync(password, agent.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  req.session.agent = { id: agent.id, name: agent.name, role: agent.role, email: agent.email };
  res.json({ agent: req.session.agent });
});

app.post('/auth/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/auth/me', (req, res) => {
  if (req.session && req.session.agent) return res.json({ agent: req.session.agent });
  res.status(401).json({ error: 'Not authenticated' });
});

// ── Address validation endpoint (requireAuth so public can't spam Nominatim) ─
app.post('/api/validate-address', requireAuth, async (req, res) => {
  const { address } = req.body;
  if (!address || address.trim().length < 5) return res.json({ valid: false, message: 'Enter a complete address.' });
  const results = await nominatimSearch(address.trim());
  if (results === null) return res.json({ valid: true });           // Nominatim unreachable — fail open
  if (!results.length)  return res.json({ valid: false, message: 'Address not found. Please enter a real, existing address.' });
  res.json({ valid: true, display: results[0].display_name });
});

// ── Property routes ──────────────────────────────────────────────────────────
app.get('/api/properties', (req, res) => {
  const { status } = req.query;
  const props = status ? db.getPropertiesByStatus(status) : db.getAllProperties();
  res.json(props);
});

app.get('/api/properties/:id', (req, res) => {
  const prop = db.getPropertyById(+req.params.id);
  if (!prop) return res.status(404).json({ error: 'Not found' });
  res.json(prop);
});

app.post('/api/properties', requireAuth, upload.array('images', 10), async (req, res) => {
  const { title, address, price, bedrooms, bathrooms, sqft, propertyType, description, keywords, scheduledAt } = req.body;
  if (!title || !address || !price) {
    return res.status(400).json({ error: 'title, address, price are required' });
  }

  // Validate address against real-world geocoding
  const addrResults = await nominatimSearch(address.trim());
  if (addrResults !== null && addrResults.length === 0) {
    return res.status(400).json({ error: 'Address not found on the map. Please enter a real, existing address.' });
  }

  const images = (req.files || []).map(f => `/uploads/${f.filename}`);
  const status = 'new'; // always start in new; scheduler moves it to scheduled at the right time

  const { id } = db.createProperty({
    title, address,
    price: parseFloat(price),
    bedrooms: parseInt(bedrooms) || 0,
    bathrooms: parseInt(bathrooms) || 0,
    sqft: parseInt(sqft) || 0,
    propertyType: propertyType || 'House',
    description: description || '',
    keywords: JSON.stringify(keywords ? keywords.split(',').map(k => k.trim()) : []),
    images: JSON.stringify(images),
    status,
    agentId: req.session.agent.id,
    scheduledAt: scheduledAt || null,
  });

  const property = db.getPropertyById(id);

  const schedMsg = scheduledAt ? ` — scheduled for ${new Date(scheduledAt).toLocaleString()}` : '';
  const notif = db.createNotification({
    type: 'property_created',
    message: `🏠 New property "${title}" added by ${req.session.agent.name}${schedMsg}`,
    propertyId: id,
    targetRole: 'all',
  });

  io.emit('property_created', { property });
  io.emit('new_notification', { notification: notif });

  // Schedule the pipeline transition if a scheduled date was provided
  if (scheduledAt) scheduleProperty(property);

  triggerN8nWebhook('property_created', property);
  res.status(201).json(property);
});

app.patch('/api/properties/:id/status', requireApiKey, (req, res) => {
  const { status } = req.body;
  const valid = ['new', 'scheduled', 'marketing', 'live', 'archived'];
  if (!valid.includes(status)) return res.status(400).json({ error: 'Invalid status' });

  db.updatePropertyStatus(+req.params.id, status);
  const property = db.getPropertyById(+req.params.id);
  if (!property) return res.status(404).json({ error: 'Not found' });

  io.emit('property_status_changed', { id: property.id, status, property });

  // Don't re-trigger n8n if n8n itself changed the status — prevents infinite loops
  if (!req.headers['x-api-key']) {
    triggerN8nWebhook('property_status_changed', property);
  }

  res.json(property);
});

app.patch('/api/properties/:id/social-posted', requireAuth, (req, res) => {
  const property = db.getPropertyById(+req.params.id);
  if (!property) return res.status(404).json({ error: 'Not found' });
  db.markSocialMediaPosted(+req.params.id);
  const updated = db.getPropertyById(+req.params.id);
  io.emit('property_status_changed', { id: updated.id, status: updated.status, property: updated });
  res.json({ ok: true, property: updated });
});

// ── n8n email batch trigger ───────────────────────────────────────────────────
// n8n calls this to send emails at each pipeline stage.
// stage: 'new' | 'scheduled' | 'marketing' | 'live'
app.post('/api/n8n/send-emails', requireApiKey, async (req, res) => {
  const { stage, propertyId } = req.body;
  if (!stage || !propertyId) return res.status(400).json({ error: 'stage and propertyId required' });

  const property = db.getPropertyById(+propertyId);
  if (!property) return res.status(404).json({ error: 'Property not found' });

  const results = { elite: 0, subscribers: 0 };

  try {
    if (['marketing', 'live'].includes(stage)) {
      const eliteUsers = db.getEliteUsers();
      await emailService.sendEliteUserEmails(property, eliteUsers, stage);
      results.elite = eliteUsers.length;
    }

    const subscribers = db.getSubscribers();
    if (subscribers.length) {
      await emailService.sendSubscriberStageEmails(property, subscribers, stage);
      results.subscribers = subscribers.length;
    }

    console.log(`📧 n8n email batch [${stage}]: ${results.elite} elite, ${results.subscribers} subscribers`);
    res.json({ ok: true, stage, ...results });
  } catch (err) {
    console.error('n8n email batch failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Subscriber routes ────────────────────────────────────────────────────────
app.post('/api/subscribe', async (req, res) => {
  const { name, email } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'name and email required' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Invalid email address' });

  const existing = db.getSubscriberByEmail(email.toLowerCase());
  if (existing) {
    if (existing.is_active) return res.json({ ok: true, message: "You're already subscribed!" });
    db.reactivateSubscriber(existing.id);
    return res.json({ ok: true, message: 'Welcome back! You\'re resubscribed.' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  db.createSubscriber({ name: name.trim(), email: email.toLowerCase(), token });

  try { await emailService.sendWelcomeEmail({ name: name.trim(), email: email.toLowerCase(), token }); }
  catch (err) { console.error('Welcome email failed:', err.message); }

  const notif = db.createNotification({
    type: 'new_subscriber',
    message: `🔔 New subscriber: ${name.trim()} (${email.toLowerCase()})`,
    propertyId: null,
    targetRole: 'team',
  });
  io.emit('new_notification', { notification: notif });
  res.json({ ok: true, message: 'Subscribed! Check your inbox for a welcome email.' });
});

app.get('/api/unsubscribe', (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).send('<h2 style="font-family:Arial;text-align:center;padding:60px">Invalid unsubscribe link.</h2>');
  const sub = db.getSubscriberByToken(token);
  if (!sub) return res.status(404).send('<h2 style="font-family:Arial;text-align:center;padding:60px">Subscription not found.</h2>');
  db.deactivateSubscriber(token);
  res.send(`<!DOCTYPE html><html><body style="font-family:'Segoe UI',Arial,sans-serif;text-align:center;padding:80px 20px;background:#f4f5f7"><div style="max-width:480px;margin:0 auto;background:#fff;border-radius:16px;padding:48px;box-shadow:0 4px 24px rgba(0,0,0,.1)"><h2 style="color:#1a2744;margin:0 0 16px">You've been unsubscribed</h2><p style="color:#718096;margin:0 0 24px">We'll miss you, ${sub.name}. You can resubscribe anytime from our website.</p><a href="/" style="display:inline-block;background:linear-gradient(135deg,#1a2744,#243560);color:#c9a84c;text-decoration:none;padding:12px 28px;border-radius:8px;font-weight:600">Return to PropPilot →</a></div></body></html>`);
});

app.get('/api/subscribers', requireApiKey, (req, res) => {
  res.json(db.getSubscribers());
});

app.get('/api/elite-users', requireApiKey, (req, res) => {
  res.json(db.getEliteUsers());
});

// ── n8n callback webhook ─────────────────────────────────────────────────────
app.post('/api/webhooks/n8n', (req, res) => {
  const { event, propertyId, message } = req.body || {};
  if (event && message) {
    console.log('🤖 n8n callback:', event, message);
    const notif = db.createNotification({
      type: 'n8n_automation',
      message: `🤖 n8n: ${message}`,
      propertyId: propertyId || null,
      targetRole: 'all',
    });
    io.emit('new_notification', { notification: notif });
  }
  res.json({ ok: true });
});

// ── Notification routes ──────────────────────────────────────────────────────
app.get('/api/notifications', (req, res) => {
  res.json(db.getNotifications());
});

app.patch('/api/notifications/:id/read', requireAuth, (req, res) => {
  db.markNotificationRead(+req.params.id);
  res.json({ ok: true });
});

app.patch('/api/notifications/read-all', requireAuth, (req, res) => {
  db.markAllNotificationsRead();
  io.emit('all_notifications_read');
  res.json({ ok: true });
});

// ── Lead (chat contact form) ─────────────────────────────────────────────────
app.post('/api/leads', (req, res) => {
  const { name, email, phone, message } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'name and email are required' });

  const lead = db.createLead({ name, email, phone, message });
  const preview = message ? ` — "${message.slice(0, 60)}${message.length > 60 ? '…' : ''}"` : '';
  const notif = db.createNotification({
    type: 'new_lead',
    message: `📬 New inquiry from ${name} (${email})${preview}`,
    propertyId: null,
    targetRole: 'team',
  });
  io.emit('new_notification', { notification: notif });
  sendLeadNotificationEmail({ name, email, phone, message }).catch(err =>
    console.error('Lead notification email failed:', err.message)
  );
  res.json({ ok: true, id: lead.id });
});

// ── Socket.io ────────────────────────────────────────────────────────────────
io.on('connection', socket => {
  console.log(`🔌 Client connected: ${socket.id}`);
  socket.on('disconnect', () => console.log(`🔌 Client disconnected: ${socket.id}`));
});

// ── Init scheduler with live references ─────────────────────────────────────
initScheduler({ db, io, emailService });

// ── Restart: reschedule pending properties ───────────────────────────────────
(function rescheduleOnBoot() {
  // 'scheduled' properties: timer may have already fired — run pipeline now
  const alreadyScheduled = db.getPropertiesByStatus('scheduled');
  // 'new' properties with a scheduled date: waiting to transition
  const pendingNew = db.getNewPropertiesWithSchedule();
  const all = [...alreadyScheduled, ...pendingNew];
  if (all.length) {
    console.log(`\n♻  Rescheduling ${all.length} pending propert${all.length === 1 ? 'y' : 'ies'}…`);
    all.forEach(p => scheduleProperty(p));
  }
})();

// ── Start ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n✅  PropPilot running at http://localhost:${PORT}`);
  console.log(`\n   Demo logins:`);
  console.log(`   Agent:        sarah.johnson / agent123`);
  console.log(`   Team Lead:    team.lead / team123`);
  console.log(`   Social Media: social.media / social123\n`);
});



