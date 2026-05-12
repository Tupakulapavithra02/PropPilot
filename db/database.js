const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');

const db = new Database(path.join(__dirname, 'realestate.db'));
db.pragma('journal_mode = WAL');

// Migrate existing databases
try { db.exec('ALTER TABLE properties ADD COLUMN social_media_posted INTEGER DEFAULT 0'); } catch {}
try { db.exec('ALTER TABLE properties ADD COLUMN social_posted_at DATETIME'); } catch {}

// ── Schema ──────────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS agents (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL,
    role          TEXT DEFAULT 'agent'
  );

  CREATE TABLE IF NOT EXISTS properties (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    title         TEXT NOT NULL,
    address       TEXT NOT NULL,
    price         REAL NOT NULL,
    bedrooms      INTEGER DEFAULT 0,
    bathrooms     INTEGER DEFAULT 0,
    sqft          INTEGER DEFAULT 0,
    property_type TEXT DEFAULT 'House',
    description   TEXT,
    keywords      TEXT DEFAULT '[]',
    images        TEXT DEFAULT '[]',
    status        TEXT DEFAULT 'new',
    agent_id      INTEGER,
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
    scheduled_at        DATETIME,
    marketed_at         DATETIME,
    live_at             DATETIME,
    social_media_posted INTEGER DEFAULT 0,
    social_posted_at    DATETIME,
    FOREIGN KEY (agent_id) REFERENCES agents(id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    type        TEXT NOT NULL,
    message     TEXT NOT NULL,
    property_id INTEGER,
    target_role TEXT DEFAULT 'all',
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_read     INTEGER DEFAULT 0,
    FOREIGN KEY (property_id) REFERENCES properties(id)
  );

  CREATE TABLE IF NOT EXISTS elite_users (
    id    INTEGER PRIMARY KEY AUTOINCREMENT,
    name  TEXT NOT NULL,
    email TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS leads (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    email      TEXT NOT NULL,
    phone      TEXT DEFAULT '',
    message    TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS subscribers (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    email         TEXT UNIQUE NOT NULL,
    token         TEXT NOT NULL,
    is_active     INTEGER DEFAULT 1,
    subscribed_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// ── Seed ─────────────────────────────────────────────────────────────────────
(function seed() {
  const agentCount = db.prepare('SELECT COUNT(*) as c FROM agents').get().c;
  if (agentCount === 0) {
    const ins = db.prepare('INSERT INTO agents (username,password_hash,name,email,role) VALUES (?,?,?,?,?)');
    [
      ['sarah.johnson', 'agent123',  'Sarah Johnson',      'sarah@localprorealty.com',  'agent'],
      ['mike.chen',     'agent123',  'Mike Chen',          'mike@localprorealty.com',   'agent'],
      ['team.lead',     'team123',   'Team Lead',          'team@localprorealty.com',   'team'],
      ['social.media',  'social123', 'Social Media Team',  'social@localprorealty.com', 'social_media'],
    ].forEach(([u, p, n, e, r]) => ins.run(u, bcrypt.hashSync(p, 10), n, e, r));
    console.log('✔ Seeded agents');
  }

  const eliteCount = db.prepare('SELECT COUNT(*) as c FROM elite_users').get().c;
  if (eliteCount === 0) {
    const ins = db.prepare('INSERT INTO elite_users (name,email) VALUES (?,?)');
    [
      ['Robert Sterling',    'robert@sterling.com'],
      ['Victoria Harmon',    'victoria@harmon.net'],
      ['James Crawford',     'james@crawford.io'],
      ['Elizabeth Thorne',   'elizabeth@thorne.com'],
      ['William Pierce',     'william@pierce.co'],
      ['Charlotte Whitfield','charlotte@whitfield.com'],
      ['Alexander Banks',    'alex@banks.net'],
    ].forEach(([n, e]) => ins.run(n, e));
    console.log('✔ Seeded elite users');
  }

  // ── Demo properties ──────────────────────────────────────────────────────────
  const propCount = db.prepare('SELECT COUNT(*) as c FROM properties').get().c;
  if (propCount === 0) {
    const insProp = db.prepare(`
      INSERT INTO properties
        (title,address,price,bedrooms,bathrooms,sqft,property_type,
         description,keywords,images,status,agent_id,scheduled_at,marketed_at,live_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `);

    const now     = Date.now();
    const ago     = m => new Date(now - m * 60000).toISOString();
    const schedAt = new Date(now + 2 * 60 * 1000).toISOString(); // ← goes live in 2 min!

    [
      // ── NEW (3 listings just added by agents) ────────────────────────────────
      ['Sunset Hills Estate',
       '1600 Sunset Plaza Dr, West Hollywood, CA 90069',
       2800000, 5, 5, 5800, 'Villa',
       'Perched above the Sunset Strip with panoramic city-to-ocean views. Infinity pool, home theater, and designer Boffi kitchen.',
       '["pool","city view","ocean view","smart home","chef kitchen"]', '[]',
       'new', 1, null, null, null],

      ['Downtown Austin Penthouse',
       '301 W 6th St, Austin, TX 78701',
       675000, 2, 2, 1420, 'Apartment',
       'Sleek industrial loft in the heart of 6th Street. Exposed concrete, floor-to-ceiling windows, and a private rooftop terrace with Austin skyline views.',
       '["rooftop","city view","concierge","walkable"]', '[]',
       'new', 2, null, null, null],

      ['Aspen Mountain Chalet',
       '834 W Hallam St, Aspen, CO 81611',
       4100000, 4, 4, 3900, 'House',
       'Ski-in/ski-out luxury steps from Aspen Mountain. Hand-hewn Douglas fir beams, heated stone floors, and a private hot tub under the Colorado stars.',
       '["ski access","hot tub","fireplace","mountain view","heated floors"]', '[]',
       'new', 1, null, null, null],

      // ── SCHEDULED (auto-launches in ~2 minutes — watch the pipeline animate!) ─
      ['Beverly Hills Grand Estate',
       '1011 N Beverly Dr, Beverly Hills, CA 90210',
       8750000, 7, 9, 11500, 'Villa',
       'An architectural landmark in 90210. Trophy estate with tennis court, private cinema, 2,000-bottle wine cellar, and a resort-size pool — all behind a guard gate.',
       '["pool","tennis court","cinema","wine cellar","guard gate","trophy estate"]', '[]',
       'scheduled', 2, schedAt, null, null],

      // ── MARKETING (social media team notified, emails going out) ─────────────
      ['South Beach Penthouse',
       '1 Collins Ave, Miami Beach, FL 33139',
       3400000, 4, 4, 3200, 'Condo',
       'Rare top-floor penthouse on iconic Collins Avenue. Direct Atlantic ocean views, wraparound 2,000 sqft terrace, and exclusive private beach access included.',
       '["beach access","ocean view","wraparound terrace","pool","concierge"]', '[]',
       'marketing', 1, null, ago(12), null],

      // ── LIVE (already on the market) ────────────────────────────────────────
      ['Central Park West Penthouse',
       '15 Central Park W, New York, NY 10023',
       12500000, 5, 5, 6200, 'Apartment',
       'The gold standard of New York luxury. Full-floor penthouse with 360° views of Central Park and Midtown skyline. White-glove building with private elevator.',
       '["park view","private elevator","doorman","valet","gym"]', '[]',
       'live', 2, null, ago(35), ago(30)],

      ['Napa Valley Vineyard Estate',
       '1000 Silverado Trail N, Napa, CA 94558',
       6800000, 6, 7, 9200, 'Villa',
       'World-class wine country compound. 8-acre private vineyard, olive grove, detached guest house, resort-style infinity pool, and panoramic valley views at every turn.',
       '["vineyard","guest house","infinity pool","wine cellar","8 acres","helipad"]', '[]',
       'live', 1, null, ago(90), ago(85)],
    ].forEach(r => insProp.run(...r));
    console.log('✔ Seeded 7 demo properties  (Beverly Hills Estate launches in ~2 min)');

    // Seed past notifications that match the already-transitioned properties
    const insN   = db.prepare('INSERT INTO notifications (type,message,property_id,target_role) VALUES (?,?,?,?)');
    const byName = t => db.prepare('SELECT id FROM properties WHERE title=?').get(t);

    const mktg = byName('South Beach Penthouse');
    if (mktg) {
      insN.run('social_media_alert',
        '📢 SOCIAL MEDIA TEAM: Post "South Beach Penthouse" NOW! — $3,400,000 at 1 Collins Ave, Miami Beach',
        mktg.id, 'social_media');
      insN.run('emails_sent',
        '📧 Elite emails dispatched for "South Beach Penthouse" → 7 members notified',
        mktg.id, 'all');
    }

    const cp = byName('Central Park West Penthouse');
    if (cp) {
      insN.run('emails_sent',
        '📧 Elite emails dispatched for "Central Park West Penthouse" → 7 members notified',
        cp.id, 'all');
      insN.run('property_live',
        '🏡 "Central Park West Penthouse" is now LIVE on the website!',
        cp.id, 'all');
    }

    const napa = byName('Napa Valley Vineyard Estate');
    if (napa) {
      insN.run('emails_sent',
        '📧 Elite emails dispatched for "Napa Valley Vineyard Estate" → 7 members notified',
        napa.id, 'all');
      insN.run('property_live',
        '🏡 "Napa Valley Vineyard Estate" is now LIVE on the website!',
        napa.id, 'all');
    }
    console.log('✔ Seeded demo notifications');
  }
})();

// ── Queries ───────────────────────────────────────────────────────────────────
const q = {
  // Agents
  getAgentByUsername: db.prepare('SELECT * FROM agents WHERE username = ?'),
  getAgentById:       db.prepare('SELECT * FROM agents WHERE id = ?'),

  // Properties (with agent name joined)
  _propSelect: `
    SELECT p.*, a.name AS agent_name
    FROM properties p
    LEFT JOIN agents a ON p.agent_id = a.id
  `,

  getAllProperties() {
    return db.prepare(this._propSelect + 'ORDER BY p.created_at DESC').all();
  },

  getPropertyById(id) {
    return db.prepare(this._propSelect + 'WHERE p.id = ?').get(id);
  },

  getPropertiesByStatus(status) {
    return db.prepare(this._propSelect + 'WHERE p.status = ? ORDER BY p.created_at DESC').all(status);
  },

  createProperty(d) {
    const r = db.prepare(`
      INSERT INTO properties
        (title,address,price,bedrooms,bathrooms,sqft,property_type,description,keywords,images,status,agent_id,scheduled_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(d.title, d.address, d.price, d.bedrooms, d.bathrooms, d.sqft,
           d.propertyType, d.description, d.keywords, d.images, d.status, d.agentId, d.scheduledAt);
    return { id: r.lastInsertRowid };
  },

  markSocialMediaPosted(id) {
    const now = new Date().toISOString();
    db.prepare('UPDATE properties SET social_media_posted=1, social_posted_at=? WHERE id=?').run(now, id);
  },

  updatePropertyStatus(id, status) {
    const now = new Date().toISOString();
    if (status === 'marketing') {
      db.prepare('UPDATE properties SET status=?, marketed_at=? WHERE id=?').run(status, now, id);
    } else if (status === 'live') {
      db.prepare('UPDATE properties SET status=?, live_at=? WHERE id=?').run(status, now, id);
    } else {
      db.prepare('UPDATE properties SET status=? WHERE id=?').run(status, id);
    }
  },

  // Notifications
  getNotifications() {
    return db.prepare(`
      SELECT n.*, p.title AS property_title
      FROM notifications n
      LEFT JOIN properties p ON n.property_id = p.id
      ORDER BY n.created_at DESC LIMIT 60
    `).all();
  },

  createNotification(d) {
    const r = db.prepare(
      'INSERT INTO notifications (type,message,property_id,target_role) VALUES (?,?,?,?)'
    ).run(d.type, d.message, d.propertyId, d.targetRole || 'all');
    return db.prepare('SELECT * FROM notifications WHERE id=?').get(r.lastInsertRowid);
  },

  markNotificationRead(id) {
    db.prepare('UPDATE notifications SET is_read=1 WHERE id=?').run(id);
  },

  markAllNotificationsRead() {
    db.prepare('UPDATE notifications SET is_read=1').run();
  },

  // Elite users
  getEliteUsers() {
    return db.prepare('SELECT * FROM elite_users').all();
  },

  // Leads (chat contact form)
  createLead(d) {
    const r = db.prepare(
      'INSERT INTO leads (name,email,phone,message) VALUES (?,?,?,?)'
    ).run(d.name, d.email, d.phone || '', d.message || '');
    return { id: r.lastInsertRowid };
  },

  getLeads() {
    return db.prepare('SELECT * FROM leads ORDER BY created_at DESC').all();
  },

  // Subscribers
  createSubscriber(d) {
    const r = db.prepare('INSERT INTO subscribers (name,email,token) VALUES (?,?,?)').run(d.name, d.email, d.token);
    return { id: r.lastInsertRowid };
  },

  getSubscribers() {
    return db.prepare('SELECT * FROM subscribers WHERE is_active=1 ORDER BY subscribed_at DESC').all();
  },

  getSubscriberByEmail(email) {
    return db.prepare('SELECT * FROM subscribers WHERE email=?').get(email);
  },

  getSubscriberByToken(token) {
    return db.prepare('SELECT * FROM subscribers WHERE token=?').get(token);
  },

  deactivateSubscriber(token) {
    db.prepare('UPDATE subscribers SET is_active=0 WHERE token=?').run(token);
  },

  reactivateSubscriber(id) {
    db.prepare('UPDATE subscribers SET is_active=1 WHERE id=?').run(id);
  },

  getSubscriberCount() {
    return db.prepare('SELECT COUNT(*) as c FROM subscribers WHERE is_active=1').get().c;
  },

  getNewPropertiesWithSchedule() {
    return db.prepare(this._propSelect + "WHERE p.status = 'new' AND p.scheduled_at IS NOT NULL ORDER BY p.created_at DESC").all();
  },
};

module.exports = q;
