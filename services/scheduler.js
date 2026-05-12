const https = require('https');
const http  = require('http');

const activeTimers = {};
let _db = null;
let _io = null;
let _emailService = null;

function initScheduler({ db, io, emailService }) {
  _db = db;
  _io = io;
  _emailService = emailService;
}

function fmtPrice(n) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
}

// Notify n8n of a status change so it can post to Slack, send emails, etc.
// Fire-and-forget — the built-in pipeline always handles emails as fallback.
async function notifyN8n(property) {
  const webhookUrl = process.env.N8N_WEBHOOK_URL;
  if (!webhookUrl) return;

  const payload = JSON.stringify({
    event: 'property_status_changed',
    status: property.status,      // n8n routes on this field
    property,
    timestamp: new Date().toISOString(),
  });

  try {
    const url = new URL(webhookUrl);
    const mod = url.protocol === 'https:' ? https : http;
    await new Promise((resolve, reject) => {
      const req = mod.request({
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + (url.search || ''),
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      }, res => {
        if (res.statusCode >= 400) { res.resume(); reject(new Error(`n8n ${res.statusCode}`)); return; }
        res.on('data', () => {}); res.on('end', resolve);
      });
      req.on('error', reject);
      req.setTimeout(5000, () => { req.destroy(); reject(new Error('timeout')); });
      req.write(payload); req.end();
    });
    console.log(`🔗 n8n notified: "${property.title}" → ${property.status}`);
  } catch (err) {
    console.log(`   n8n notification skipped (${err.message}) — emails already sent locally`);
  }
}

async function sendEmailsForStatus(property, status) {
  const eliteUsers = _db.getEliteUsers();

  try {
    if (status === 'marketing' && eliteUsers.length) {
      await _emailService.sendEliteUserEmails(property, eliteUsers, 'marketing');
      const n = _db.createNotification({
        type: 'emails_sent',
        message: `📧 Elite early-access emails sent for "${property.title}" → ${eliteUsers.length} members notified`,
        propertyId: property.id,
        targetRole: 'all',
      });
      _io.emit('new_notification', { notification: n });
    }

    if (status === 'live' && eliteUsers.length) {
      await _emailService.sendEliteUserEmails(property, eliteUsers, 'live');
      const n = _db.createNotification({
        type: 'emails_sent',
        message: `📧 Live announcement emails sent for "${property.title}" → ${eliteUsers.length} members notified`,
        propertyId: property.id,
        targetRole: 'all',
      });
      _io.emit('new_notification', { notification: n });
    }
  } catch (err) {
    console.error(`  ⚠  Email error at stage "${status}":`, err.message);
  }
}

async function moveToStatus(propertyId, newStatus) {
  _db.updatePropertyStatus(propertyId, newStatus);
  const property = _db.getPropertyById(propertyId);
  if (!property) return null;

  // Real-time UI update
  _io.emit('property_status_changed', { id: property.id, status: newStatus, property });

  // Dashboard notifications
  const notifMap = {
    scheduled: {
      type: 'property_status_changed',
      message: `⏰ "${property.title}" is now Scheduled — launching soon!`,
      role: 'all',
    },
    marketing: {
      type: 'social_media_alert',
      message: `📢 SOCIAL MEDIA TEAM: Post "${property.title}" NOW! — ${fmtPrice(property.price)} at ${property.address}`,
      role: 'social_media',
    },
    live: {
      type: 'property_live',
      message: `🏡 "${property.title}" is now LIVE on the website!`,
      role: 'all',
    },
  };
  const cfg = notifMap[newStatus];
  if (cfg) {
    const notif = _db.createNotification({ type: cfg.type, message: cfg.message, propertyId, targetRole: cfg.role });
    _io.emit('new_notification', { notification: notif });
  }

  if (newStatus === 'live') {
    _io.emit('property_went_live', { property });
  }

  // If n8n is configured it handles all emails — only send directly as fallback
  if (process.env.N8N_WEBHOOK_URL) {
    notifyN8n(property).catch(() => {});
  } else {
    await sendEmailsForStatus(property, newStatus);
  }

  console.log(`✅ Property #${propertyId} → ${newStatus}`);
  return property;
}

// Starts the timed marketing → live progression after a property enters 'scheduled'
function startTimingPipeline(propertyId) {
  const MARKETING_DELAY = parseInt(process.env.PIPELINE_MARKETING_DELAY_MS) || 15000;
  const LIVE_DELAY      = parseInt(process.env.PIPELINE_LIVE_DELAY_MS)      || 45000;

  console.log(`\n🔧 Pipeline for property #${propertyId}: marketing in ${MARKETING_DELAY / 1000}s, live ${(MARKETING_DELAY + LIVE_DELAY) / 1000}s after scheduled`);
  console.log(`   (customize with PIPELINE_MARKETING_DELAY_MS / PIPELINE_LIVE_DELAY_MS in .env)\n`);

  setTimeout(async () => {
    try {
      await moveToStatus(propertyId, 'marketing');
      setTimeout(async () => {
        try { await moveToStatus(propertyId, 'live'); }
        catch (err) { console.error('Pipeline: live stage error:', err.message); }
      }, LIVE_DELAY);
    } catch (err) {
      console.error('Pipeline: marketing stage error:', err.message);
    }
  }, MARKETING_DELAY);
}

function scheduleProperty(property) {
  if (!property.scheduled_at) return;

  if (activeTimers[property.id]) {
    clearTimeout(activeTimers[property.id]);
    delete activeTimers[property.id];
  }

  const delay = new Date(property.scheduled_at) - Date.now();

  const fire = async () => {
    delete activeTimers[property.id];
    const current = _db ? _db.getPropertyById(property.id) : null;
    if (!current) return;

    // Transition new → scheduled (sends emails + notifies n8n)
    if (current.status === 'new') {
      await moveToStatus(property.id, 'scheduled');
    }

    // Start the marketing → live timing pipeline
    const updated = _db.getPropertyById(property.id);
    if (updated && updated.status === 'scheduled') {
      startTimingPipeline(updated.id);
    }
  };

  if (delay <= 0) {
    console.log(`⚡ Property #${property.id} "${property.title}" schedule already passed — firing now`);
    if (property.status === 'scheduled') {
      // Already past new→scheduled; just start the timing pipeline
      startTimingPipeline(property.id);
    } else {
      fire().catch(err => console.error('scheduleProperty error:', err));
    }
    return;
  }

  const label = delay >= 120000 ? Math.round(delay / 60000) + 'm' : Math.round(delay / 1000) + 's';
  console.log(`⏰ Property #${property.id} "${property.title}" scheduled in ${label}`);
  activeTimers[property.id] = setTimeout(() => fire().catch(err => console.error('scheduleProperty error:', err)), delay);
}

module.exports = { initScheduler, scheduleProperty };
