/* ── State ───────────────────────────────────────────────────────────────── */
let currentAgent   = null;
let properties     = [];
let currentFilter  = '';
const timers       = {};
let allNotifs      = [];
let activeNotifTab = 'all';
const TAB_TYPES    = {
  team:   ['property_created', 'property_live', 'new_lead', 'new_subscriber'],
  social: ['social_media_alert'],
  emails: ['emails_sent', 'n8n_automation'],
};

/* ── Socket.io ───────────────────────────────────────────────────────────── */
const socket = io();

socket.on('property_created', ({ property }) => {
  properties.unshift(property);
  addCardToStage(property);
  updateCounts();
  updateHeroKpis();
  renderListings();
  renderFeatured();
  toast(`🏠 New listing: ${property.title}`);
});

socket.on('property_status_changed', ({ property }) => {
  const old = properties.find(p => p.id === property.id);
  const fromStatus = old ? old.status : null;
  const idx = properties.findIndex(p => p.id === property.id);
  if (idx >= 0) properties[idx] = property; else properties.unshift(property);

  if (fromStatus && fromStatus !== property.status) {
    animateCardMove(property.id, fromStatus, property.status);
    burstConnector(fromStatus, property.status);
  } else {
    renderPipeline();
  }
  updateCounts();
  updateHeroKpis();
  renderListings();
  renderFeatured();
});

socket.on('property_went_live', ({ property }) => {
  toast(`🏡 "${property.title}" is now LIVE!`, 'success');
});

socket.on('new_notification', ({ notification }) => {
  prependNotif(notification);
  bumpBadge();
  toast(notification.message.slice(0, 80));
});

socket.on('all_notifications_read', () => {
  allNotifs.forEach(n => { n.is_read = 1; });
  renderCurrentNotifTab();
  renderNotifTabs();
  hideBadge();
});

/* ── Data ────────────────────────────────────────────────────────────────── */
async function init() {
  await checkAuth();
  await loadProperties();
  loadNotifications();
  setupScrollReveal();
  startTypewriter();
  startScrollGlass();
  setupRipple();
  setupFlashBanner();
  setupAddressValidation();
  setupNotifTabs();
  initChat();
}

async function checkAuth() {
  try {
    const res = await fetch('/auth/me');
    if (res.ok) { const d = await res.json(); setAgent(d.agent); }
  } catch (_) {}
}

async function loadProperties() {
  const res = await fetch('/api/properties');
  if (!res.ok) return;
  properties = await res.json();
  renderPipeline();
  renderListings();
  renderFeatured();
  updateCounts();
  updateHeroKpis();
}

async function loadNotifications() {
  const res = await fetch('/api/notifications');
  if (!res.ok) return;
  allNotifs = await res.json();
  renderCurrentNotifTab();
  renderNotifTabs();
  const unread = allNotifs.filter(n => !n.is_read).length;
  if (unread) showBadge(unread);
}

/* ── Auth ────────────────────────────────────────────────────────────────── */
function setAgent(agent) {
  currentAgent = agent;
  const chip = document.getElementById('agent-chip');
  chip.classList.remove('hidden');
  document.getElementById('chip-avatar').textContent = agent.name[0].toUpperCase();
  document.getElementById('chip-name').textContent = agent.name;
}

document.getElementById('chip-logout').addEventListener('click', async () => {
  await fetch('/auth/logout', { method: 'POST' });
  currentAgent = null;
  document.getElementById('agent-chip').classList.add('hidden');
  toast('Signed out');
});

document.getElementById('add-listing-btn').addEventListener('click', () => {
  if (currentAgent) { openModal('add'); }
  else              { openModal('auth'); }
});

document.getElementById('auth-form').addEventListener('submit', async e => {
  e.preventDefault();
  const errEl = document.getElementById('auth-err');
  errEl.classList.add('hidden');
  const btn = e.target.querySelector('button[type=submit]');
  btn.textContent = 'Verifying…'; btn.disabled = true;

  try {
    const res = await fetch('/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: document.getElementById('auth-user').value, password: document.getElementById('auth-pass').value }),
    });
    const data = await res.json();
    if (!res.ok) {
      errEl.textContent = data.error || 'Invalid credentials';
      errEl.classList.remove('hidden');
      shakeEl(document.getElementById('auth-modal'));
    } else {
      setAgent(data.agent);
      closeModal('auth');
      setTimeout(() => openModal('add'), 120);
    }
  } catch (_) {
    errEl.textContent = 'Connection error.'; errEl.classList.remove('hidden');
  } finally { btn.textContent = 'Verify Identity'; btn.disabled = false; }
});

/* ── Add property form ───────────────────────────────────────────────────── */
document.getElementById('property-form').addEventListener('submit', async e => {
  e.preventDefault();
  const msgEl = document.getElementById('form-msg');
  msgEl.className = 'form-msg hidden';

  if (!addrValid) {
    msgEl.textContent = '✗ Please enter a valid, real-world address before submitting.';
    msgEl.className = 'form-msg error';
    document.getElementById('addr-input').focus();
    return;
  }

  const btn = e.target.querySelector('button[type=submit]');
  btn.textContent = 'Listing…'; btn.disabled = true;

  try {
    const res = await fetch('/api/properties', { method: 'POST', body: new FormData(e.target) });
    const data = await res.json();
    if (!res.ok) {
      msgEl.textContent = data.error || 'Failed'; msgEl.className = 'form-msg error';
    } else {
      msgEl.textContent = `✅ "${data.title}" listed successfully!`; msgEl.className = 'form-msg success';
      e.target.reset();
      document.getElementById('img-previews').innerHTML = '';
      document.getElementById('addr-status').textContent = '';
      addrValid = true;
      setTimeout(() => closeModal('add'), 2000);
    }
  } catch (_) {
    msgEl.textContent = 'Network error.'; msgEl.className = 'form-msg error';
  } finally { btn.textContent = 'List Property →'; btn.disabled = false; }
});

document.getElementById('img-input').addEventListener('change', e => {
  const el = document.getElementById('img-previews');
  el.innerHTML = '';
  Array.from(e.target.files).forEach(f => {
    const img = new Image(); img.className = 'img-prev';
    img.src = URL.createObjectURL(f); el.appendChild(img);
  });
});
const dz = document.getElementById('drop-zone');
dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag'); });
dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
dz.addEventListener('drop', e => {
  e.preventDefault(); dz.classList.remove('drag');
  const dt = new DataTransfer();
  Array.from(e.dataTransfer.files).forEach(f => dt.items.add(f));
  document.getElementById('img-input').files = dt.files;
  document.getElementById('img-input').dispatchEvent(new Event('change'));
});

/* ── Pipeline rendering ──────────────────────────────────────────────────── */
function renderPipeline() {
  Object.values(timers).forEach(clearInterval);
  Object.keys(timers).forEach(k => delete timers[k]);

  ['new', 'scheduled', 'marketing', 'live'].forEach(status => {
    const col = document.getElementById(`scol-${status}`);
    col.innerHTML = '';
    const all = properties.filter(p => p.status === status);
    const visible = all.slice(0, 3);
    visible.forEach((p, i) => {
      const card = buildPipelineCard(p);
      card.style.animationDelay = `${i * 60}ms`;
      col.appendChild(card);
    });
    if (all.length > 3 && !['marketing', 'live'].includes(status)) {
      const more = document.createElement('div');
      more.className = 'pc-more';
      more.innerHTML = `+${all.length - 3} more — <a href="javascript:void(0)" class="pc-more-link" onclick="toggleChat(true)">Contact Agent</a>`;
      col.appendChild(more);
    }
  });
  updateCounts();
}

function addCardToStage(property) {
  const col = document.getElementById(`scol-${property.status}`);
  if (!col) return;
  const existing = col.querySelector(`[data-id="${property.id}"]`);
  if (existing) { existing.replaceWith(buildPipelineCard(property)); return; }
  const card = buildPipelineCard(property);
  col.prepend(card);
}

function buildPipelineCard(p) {
  const div = document.createElement('div');
  div.className = 'p-card';
  div.dataset.id = p.id;
  div.innerHTML = `
    <div class="pc-title">${esc(p.title)}</div>
    <div class="pc-address">${esc(p.address)}</div>
    <div class="pc-price">${fmtPrice(p.price)}</div>
    <div class="pc-meta">
      ${p.bedrooms  ? `<span>🛏 ${p.bedrooms}</span>` : ''}
      ${p.bathrooms ? `<span>🛁 ${p.bathrooms}</span>` : ''}
      ${p.sqft      ? `<span>📐 ${Number(p.sqft).toLocaleString()}</span>` : ''}
    </div>
    ${p.status === 'scheduled' && p.scheduled_at ? `<div class="pc-timer" id="timer-${p.id}"></div>` : ''}
    ${p.status === 'live' ? `<div class="pc-live-badge">Live</div>` : ''}
    ${p.status === 'marketing' ? `
      <div class="pc-social-row">
        ${p.social_media_posted
          ? `<span class="pc-social-badge posted">📱 Posted on Social</span>`
          : `<span class="pc-social-badge pending">📱 Not Posted Yet</span>
             <button class="pc-social-btn" data-id="${p.id}">Mark as Posted</button>`}
      </div>` : ''}
  `;
  div.addEventListener('click', () => openDetail(p.id));
  div.querySelector('.pc-social-btn')?.addEventListener('click', async e => {
    e.stopPropagation();
    await fetch(`/api/properties/${p.id}/social-posted`, { method: 'PATCH' });
  });
  if (p.status === 'scheduled' && p.scheduled_at) startCountdown(p);
  return div;
}

function updateCounts() {
  ['new', 'scheduled', 'marketing', 'live'].forEach(s => {
    const n = properties.filter(p => p.status === s).length;
    document.getElementById(`cnt-${s}`).textContent = n;
  });
}

/* ── Countdown timers ────────────────────────────────────────────────────── */
function startCountdown(p) {
  function tick() {
    const el = document.getElementById(`timer-${p.id}`);
    if (!el) { clearInterval(timers[p.id]); delete timers[p.id]; return; }
    const diff = new Date(p.scheduled_at) - Date.now();
    if (diff <= 0) { el.textContent = '⚡ Launching now…'; return; }
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    el.textContent = `⏰ ${h ? h + 'h ' : ''}${m}m ${s}s`;
  }
  tick();
  timers[p.id] = setInterval(tick, 1000);
}

/* ── FLIP card animation between stages ─────────────────────────────────── */
function animateCardMove(propId, fromStatus, toStatus) {
  const fromCol = document.getElementById(`scol-${fromStatus}`);
  const toCol   = document.getElementById(`scol-${toStatus}`);
  if (!fromCol || !toCol) { renderPipeline(); return; }

  const srcCard = fromCol.querySelector(`[data-id="${propId}"]`);
  if (!srcCard) { renderPipeline(); return; }

  const r1 = srcCard.getBoundingClientRect();

  const ghost = srcCard.cloneNode(true);
  Object.assign(ghost.style, {
    position: 'fixed', left: r1.left + 'px', top: r1.top + 'px',
    width: r1.width + 'px', margin: '0', zIndex: '500',
    pointerEvents: 'none', transition: 'none',
  });
  ghost.classList.add('flying-card');
  document.body.appendChild(ghost);

  srcCard.style.opacity = '0';
  srcCard.style.transform = 'scale(.9)';
  srcCard.style.transition = 'all .25s';
  setTimeout(() => srcCard.remove(), 250);

  const property = properties.find(p => p.id === propId);
  const newCard  = property ? buildPipelineCard(property) : null;
  if (newCard) {
    newCard.style.opacity = '0';
    newCard.style.transform = 'scale(.9)';
    toCol.prepend(newCard);
  }

  requestAnimationFrame(() => {
    const r2 = newCard ? newCard.getBoundingClientRect() : toCol.getBoundingClientRect();
    ghost.style.transition = 'all .55s cubic-bezier(.34,1.3,.64,1)';
    ghost.style.left = r2.left + 'px';
    ghost.style.top  = r2.top  + 'px';
    ghost.style.transform = 'scale(1.04)';
    ghost.style.boxShadow = '0 20px 60px rgba(0,0,0,.3)';

    setTimeout(() => {
      ghost.remove();
      if (newCard) {
        newCard.style.transition = 'all .35s cubic-bezier(.34,1.56,.64,1)';
        newCard.style.opacity = '1';
        newCard.style.transform = 'scale(1)';
      }
    }, 560);
  });
}

/* ── Connector burst animation ───────────────────────────────────────────── */
function burstConnector(from, to) {
  const map = { 'new-scheduled': 'conn-1', 'scheduled-marketing': 'conn-2', 'marketing-live': 'conn-3' };
  const el = document.getElementById(map[`${from}-${to}`]);
  if (!el) return;
  el.classList.add('conn-burst');
  setTimeout(() => el.classList.remove('conn-burst'), 1200);
}

/* ── Listings grid ───────────────────────────────────────────────────────── */
function renderListings() {
  const grid = document.getElementById('listings-grid');
  const all  = currentFilter ? properties.filter(p => p.status === currentFilter) : properties;
  const list = all.slice(0, 5);
  if (!list.length) {
    grid.innerHTML = '<p style="color:var(--light);font-size:14px;grid-column:1/-1;padding:20px 0">No properties found.</p>';
    return;
  }
  let html = list.map((p, i) => listingCard(p, i)).join('');
  if (all.length > 5) {
    html += `
      <div class="listings-more" style="grid-column:1/-1;text-align:center;padding:28px 0 8px">
        <p style="color:var(--light);font-size:14px;margin:0 0 12px">${all.length - 5} more properties available</p>
        <a href="javascript:void(0)" class="listings-more-btn" onclick="toggleChat(true)">Get Exclusive Access →</a>
      </div>`;
  }
  grid.innerHTML = html;
  grid.querySelectorAll('.l-card').forEach(card => {
    card.addEventListener('click', () => openDetail(+card.dataset.id));
    add3dTilt(card);
  });
}

function listingCard(p, i) {
  return `
    <div class="l-card" data-id="${p.id}" style="animation-delay:${i * 55}ms">
      <div class="lc-body">
        <div class="lc-top">
          <div class="lc-title">${esc(p.title)}</div>
          <span class="status-pill s-${p.status}">${p.status}</span>
        </div>
        <div class="lc-addr">📍 ${esc(p.address)}</div>
        <div class="lc-price">${fmtPrice(p.price)}</div>
        <div class="lc-stats">
          ${p.bedrooms  ? `<span>🛏 ${p.bedrooms} bed</span>` : ''}
          ${p.bathrooms ? `<span>🛁 ${p.bathrooms} bath</span>` : ''}
          ${p.sqft      ? `<span>📐 ${Number(p.sqft).toLocaleString()} sqft</span>` : ''}
        </div>
        ${p.agent_name ? `<div class="lc-agent">Agent: ${esc(p.agent_name)}</div>` : ''}
      </div>
    </div>`;
}

/* ── 3D tilt on listing cards ────────────────────────────────────────────── */
function add3dTilt(el) {
  el.addEventListener('mousemove', e => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width  - .5;
    const y = (e.clientY - r.top)  / r.height - .5;
    el.style.transform = `perspective(900px) rotateX(${-y * 10}deg) rotateY(${x * 10}deg) scale(1.02)`;
  });
  el.addEventListener('mouseleave', () => { el.style.transform = ''; });
}

/* ── Filter pills ────────────────────────────────────────────────────────── */
document.querySelectorAll('.pill').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.pill').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    renderListings();
  });
});

/* ── Hero KPIs count-up ──────────────────────────────────────────────────── */
function updateHeroKpis() {
  countUp('kpi-total', properties.length);
  countUp('kpi-live',  properties.filter(p => p.status === 'live').length);
  countUp('kpi-sched', properties.filter(p => p.status === 'scheduled').length);
}

function countUp(id, target) {
  const el = document.getElementById(id);
  if (!el) return;
  const start = parseInt(el.textContent) || 0;
  if (start === target) return;
  const dur = 600, steps = 30, step = (target - start) / steps;
  let cur = start, n = 0;
  const iv = setInterval(() => {
    n++; cur += step;
    el.textContent = Math.round(n >= steps ? target : cur);
    if (n >= steps) clearInterval(iv);
  }, dur / steps);
}

/* ── Typewriter ──────────────────────────────────────────────────────────── */
const phrases = [
  'Where luxury listings go live.',
  'Real-time pipeline. Real results.',
  'Local experts. Exceptional homes.',
  'Automated marketing. Zero friction.',
];
let twIdx = 0, twChar = 0, twDeleting = false;
function startTypewriter() {
  const el = document.getElementById('tw-text');
  function tick() {
    const phrase = phrases[twIdx];
    if (!twDeleting) {
      el.textContent = phrase.slice(0, ++twChar);
      if (twChar === phrase.length) { twDeleting = true; setTimeout(tick, 1800); return; }
      setTimeout(tick, 52);
    } else {
      el.textContent = phrase.slice(0, --twChar);
      if (twChar === 0) { twDeleting = false; twIdx = (twIdx + 1) % phrases.length; setTimeout(tick, 400); return; }
      setTimeout(tick, 28);
    }
  }
  setTimeout(tick, 900);
}

/* ── Detail modal ────────────────────────────────────────────────────────── */
function openDetail(id) {
  const p = properties.find(x => x.id === id);
  if (!p) return;
  const images = tryParse(p.images, []);
  const kws    = tryParse(p.keywords, []);
  document.getElementById('detail-body').innerHTML = `
    <div class="detail-hdr">
      <span class="status-pill s-${p.status}">${p.status}</span>
      <div class="detail-title">${esc(p.title)}</div>
      <div class="detail-addr">📍 ${esc(p.address)}</div>
      <div class="detail-price">${fmtPrice(p.price)}</div>
      <div class="detail-stats">
        ${p.bedrooms  ? `<div><div class="detail-stat-val">${p.bedrooms}</div><div class="detail-stat-lbl">Beds</div></div>` : ''}
        ${p.bathrooms ? `<div><div class="detail-stat-val">${p.bathrooms}</div><div class="detail-stat-lbl">Baths</div></div>` : ''}
        ${p.sqft      ? `<div><div class="detail-stat-val">${Number(p.sqft).toLocaleString()}</div><div class="detail-stat-lbl">Sqft</div></div>` : ''}
      </div>
    </div>
    ${images.map(src => `<img class="detail-img" src="${esc(src)}" alt="property">`).join('')}
    ${p.description ? `<p class="detail-desc">${esc(p.description)}</p>` : ''}
    <div class="detail-meta">
      ${p.agent_name   ? `<div><div class="dm-lbl">Agent</div><div class="dm-val">${esc(p.agent_name)}</div></div>` : ''}
      <div><div class="dm-lbl">Added</div><div class="dm-val">${fmtDate(p.created_at)}</div></div>
      ${p.scheduled_at ? `<div><div class="dm-lbl">Scheduled</div><div class="dm-val">${fmtDate(p.scheduled_at)}</div></div>` : ''}
      ${p.live_at      ? `<div><div class="dm-lbl">Went Live</div><div class="dm-val">${fmtDate(p.live_at)}</div></div>` : ''}
      ${kws.length     ? `<div style="grid-column:1/-1"><div class="dm-lbl">Keywords</div><div class="dm-val">${kws.join(', ')}</div></div>` : ''}
    </div>`;
  openModal('detail');
}

/* ── Modal helpers ───────────────────────────────────────────────────────── */
function openModal(name) {
  document.getElementById(`${name}-modal`).classList.add('active');
  document.getElementById(`${name}-overlay`).classList.add('active');
}
function closeModal(name) {
  document.getElementById(`${name}-modal`).classList.remove('active');
  document.getElementById(`${name}-overlay`).classList.remove('active');
}
document.querySelectorAll('.modal-x').forEach(btn => {
  btn.addEventListener('click', () => closeModal(btn.dataset.target));
});
document.querySelectorAll('.overlay').forEach(el => {
  const name = el.id.replace('-overlay', '');
  el.addEventListener('click', () => closeModal(name));
});

function shakeEl(el) {
  el.style.animation = 'none';
  requestAnimationFrame(() => { el.style.animation = 'shake .4s ease'; });
}

/* ── Notifications ───────────────────────────────────────────────────────── */
function filterNotifs(notifs, tab) {
  if (tab === 'all') return notifs;
  return notifs.filter(n => (TAB_TYPES[tab] || []).includes(n.type));
}

function renderCurrentNotifTab() {
  const list     = document.getElementById('notif-list');
  const filtered = filterNotifs(allNotifs, activeNotifTab);
  if (!filtered.length) {
    const msg = activeNotifTab === 'all' ? 'No notifications yet.' : `No ${activeNotifTab} notifications.`;
    list.innerHTML = `<div class="n-empty">${msg}</div>`;
    return;
  }
  list.innerHTML = filtered.map(notifHtml).join('');
  attachNotifClicks();
}

function renderNotifTabs() {
  const counts = { all: 0, team: 0, social: 0, emails: 0 };
  allNotifs.forEach(n => {
    if (n.is_read) return;
    counts.all++;
    if (TAB_TYPES.team.includes(n.type))   counts.team++;
    if (TAB_TYPES.social.includes(n.type)) counts.social++;
    if (TAB_TYPES.emails.includes(n.type)) counts.emails++;
  });
  Object.entries(counts).forEach(([tab, count]) => {
    const badge = document.getElementById(`ntab-badge-${tab}`);
    if (!badge) return;
    badge.textContent = count || '';
    badge.classList.toggle('show', count > 0);
  });
}

function setupNotifTabs() {
  document.querySelectorAll('.ntab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.ntab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeNotifTab = btn.dataset.tab;
      renderCurrentNotifTab();
    });
  });
}

function closeNotifPanel() { document.getElementById('notif-panel').classList.remove('open'); }
function openNotifPanel()  { document.getElementById('notif-panel').classList.add('open'); }

document.getElementById('notif-btn').addEventListener('click', e => {
  e.stopPropagation();
  document.getElementById('notif-panel').classList.toggle('open');
});
document.getElementById('notif-close').addEventListener('click', closeNotifPanel);
document.addEventListener('click', e => {
  const panel = document.getElementById('notif-panel');
  if (panel.classList.contains('open') && !panel.contains(e.target) && e.target.id !== 'notif-btn') {
    closeNotifPanel();
  }
});
document.getElementById('mark-all-read').addEventListener('click', async () => {
  await fetch('/api/notifications/read-all', { method: 'PATCH' });
  allNotifs.forEach(n => { n.is_read = 1; });
  renderCurrentNotifTab();
  renderNotifTabs();
  hideBadge();
});

function renderNotifList(notifs) {
  allNotifs = notifs;
  renderCurrentNotifTab();
  renderNotifTabs();
}

function prependNotif(n) {
  allNotifs.unshift(n);
  renderCurrentNotifTab();
  renderNotifTabs();
}

function notifHtml(n) {
  return `<div class="n-item ${n.is_read ? '' : 'unread'}" data-id="${n.id}">
    <div class="n-msg">${esc(n.message)}</div>
    <div class="n-time">${fmtDate(n.created_at)}</div>
  </div>`;
}

function attachNotifClicks() {
  document.querySelectorAll('.n-item').forEach(el => {
    el.onclick = async () => {
      if (!el.classList.contains('unread')) return;
      el.classList.remove('unread');
      const id = +el.dataset.id;
      const notif = allNotifs.find(x => x.id === id);
      if (notif) notif.is_read = 1;
      renderNotifTabs();
      await fetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      decrementBadge();
    };
  });
}

function bumpBadge() {
  const b = document.getElementById('notif-badge');
  b.textContent = (parseInt(b.textContent) || 0) + 1;
  b.classList.remove('hidden');
  b.style.animation = 'none';
  requestAnimationFrame(() => { b.style.animation = 'badgePop .3s cubic-bezier(.34,1.56,.64,1)'; });
}
function showBadge(n)   { const b = document.getElementById('notif-badge'); b.textContent = n; b.classList.remove('hidden'); }
function hideBadge()    { document.getElementById('notif-badge').classList.add('hidden'); }
function decrementBadge() {
  const b = document.getElementById('notif-badge');
  const v = (parseInt(b.textContent) || 1) - 1;
  if (v <= 0) hideBadge(); else b.textContent = v;
}

/* ── Chat widget ─────────────────────────────────────────────────────────── */
const CHAT_RESPONSES = {
  // ── Conversational ────────────────────────────────────────────────────────
  greeting: {
    exact: true,
    keywords: ['hi', 'hello', 'hey', 'howdy', 'hiya', 'heya', 'sup', 'yo'],
    reply: `Hi there! 👋 Great to hear from you! How can I help you today?`,
  },
  howAreYou: {
    keywords: ['how are you', 'how r u', "how're you", 'how do you do', 'you doing', "hows it going", "how's it going"],
    reply: `I'm good, thank you for asking! 😊 How are you? Let me know if there's anything I can help you with.`,
  },
  imGood: {
    keywords: ["i'm good", "i'm fine", "i'm great", "i'm doing well", 'im good', 'im fine', 'im great', 'doing well', 'not bad', 'pretty good'],
    reply: `That's great to hear! 😊 Is there anything I can help you with today?`,
  },
  thanks: {
    keywords: ['thank you', 'thanks a lot', 'thanks so much', 'many thanks', 'appreciate it', 'much appreciated'],
    reply: `You're very welcome! 😊 Feel free to ask anytime.`,
  },
  thanksShort: {
    exact: true,
    keywords: ['thanks', 'thx', 'ty'],
    reply: `You're very welcome! 😊 Feel free to ask anytime.`,
  },
  goodbye: {
    keywords: ['goodbye', 'good bye', 'see you later', 'see ya', 'take care', 'good night', 'goodnight', 'farewell'],
    reply: `Goodbye! 👋 Have a wonderful day. We're here whenever you need us!`,
    showReplies: false,
  },
  byeShort: {
    exact: true,
    keywords: ['bye', 'cya'],
    reply: `Goodbye! 👋 Have a wonderful day. We're here whenever you need us!`,
    showReplies: false,
  },
  whoAreYou: {
    keywords: ['who are you', 'what are you', 'your name', 'about yourself', 'what is your name'],
    reply: `I'm the <strong>PropPilot</strong> virtual assistant! 🏡<br>I can help with our location, working hours, available properties, or connect you with one of our agents.`,
  },
  // ── Business ──────────────────────────────────────────────────────────────
  location: {
    keywords: ['location', 'located', 'where', 'address', 'find you', 'office', 'visit', 'directions'],
    reply: `We're located at:<br><br>📍 <strong>123 Main Street, Suite 400<br>Austin, TX 78701</strong><br><br>Right in the heart of downtown Austin, with parking available in the adjacent garage on 2nd Street.`,
  },
  hours: {
    keywords: ['hour', 'time', 'timing', 'open', 'close', 'schedule', 'when', 'available', 'weekend', 'saturday', 'sunday'],
    reply: `Our office hours are:<br><br>🗓 <strong>Monday – Friday:</strong> 9:00 AM – 6:00 PM<br>🗓 <strong>Saturday:</strong> 10:00 AM – 4:00 PM<br>🗓 <strong>Sunday:</strong> Closed<br><br>You can also reach us anytime at <strong>hello@localprorealty.com</strong>`,
  },
  listings: {
    keywords: ['listing', 'property', 'properties', 'home', 'house', 'buy', 'sale', 'price', 'browse'],
    reply: `We have some great properties available right now! 🏡<br><br>Scroll down on this page to browse all our listings, or use the <strong>filter buttons</strong> (New · Scheduled · Marketing · Live) to find exactly what you're looking for. Click any card for full details.`,
  },
  connect: {
    keywords: ['connect', 'representative', 'agent', 'contact', 'speak', 'talk', 'call', 'reach', 'help', 'appointment', 'inquiry', 'interested'],
    reply: null,
  },
};

const QUICK_REPLIES = [
  { label: '📍 Our Location',     key: 'location' },
  { label: '🕐 Working Hours',    key: 'hours' },
  { label: '💬 Talk to an Agent', key: 'connect' },
];

let chatOpen = false;

function initChat() {
  document.getElementById('chat-bubble').addEventListener('click', () => toggleChat());
  document.getElementById('chat-close').addEventListener('click', () => toggleChat(false));
  document.getElementById('chat-send').addEventListener('click', sendChatMessage);
  document.getElementById('chat-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') sendChatMessage();
  });

  setTimeout(() => {
    addBotMessage(`👋 Hi there! Welcome to <strong>PropPilot</strong>.<br>How can I help you today?`);
    renderQuickReplies();
    document.getElementById('chat-notif-dot').classList.add('show');
  }, 1200);
}

function toggleChat(force) {
  chatOpen = force !== undefined ? force : !chatOpen;
  document.getElementById('chat-panel').classList.toggle('open', chatOpen);
  if (chatOpen) {
    document.getElementById('chat-notif-dot').classList.remove('show');
    scrollChatToBottom();
    setTimeout(() => document.getElementById('chat-input').focus(), 320);
  }
}

function sendChatMessage() {
  const input = document.getElementById('chat-input');
  const text  = input.value.trim();
  if (!text) return;
  input.value = '';
  addUserMessage(text);
  clearQuickReplies();
  setTimeout(() => handleChatInput(text.toLowerCase()), 450);
}

function handleChatInput(text) {
  // exact: true uses word-boundary matching so "hi" doesn't fire inside "this"
  const matchKw = (kw, exact) => {
    if (!exact) return text.includes(kw);
    return new RegExp(`(?:^|[\\s!?.,])${kw}(?:[\\s!?.,]|$)`).test(` ${text} `);
  };

  for (const [key, data] of Object.entries(CHAT_RESPONSES)) {
    if (data.keywords.some(kw => matchKw(kw, data.exact))) {
      if (key === 'connect') { showConnectFlow(); return; }
      addBotMessage(data.reply);
      if (data.showReplies !== false) renderQuickReplies();
      return;
    }
  }
  addBotMessage(`I'm not sure about that, but I can help with our <strong>location</strong>, <strong>working hours</strong>, or connecting you with one of our agents.`);
  renderQuickReplies();
}

function handleQuickReply(key) {
  const labels = { location: '📍 Our Location', hours: '🕐 Working Hours', connect: '💬 Talk to an Agent' };
  addUserMessage(labels[key] || key);
  clearQuickReplies();
  setTimeout(() => {
    if (key === 'connect') { showConnectFlow(); return; }
    const data = CHAT_RESPONSES[key];
    addBotMessage(data.reply);
    if (data.showReplies !== false) renderQuickReplies();
  }, 450);
}

function showConnectFlow() {
  addBotMessage(`Happy to connect you! Fill in your details below and one of our agents will reach out within <strong>24 hours</strong>. 📞`);
  setTimeout(() => {
    const wrap = document.getElementById('chat-messages');
    const formWrap = document.createElement('div');
    formWrap.className = 'chat-msg bot';
    formWrap.innerHTML = `
      <div class="chat-contact-form" id="chat-contact-form">
        <input type="text"  id="cf-name"    placeholder="Your name *">
        <input type="email" id="cf-email"   placeholder="Email address *">
        <input type="tel"   id="cf-phone"   placeholder="Phone (optional)">
        <textarea           id="cf-message" placeholder="How can we help you?"></textarea>
        <button class="cf-submit" id="cf-submit">Send Message →</button>
      </div>`;
    wrap.appendChild(formWrap);
    scrollChatToBottom();
    document.getElementById('cf-submit').addEventListener('click', submitContactForm);
    document.getElementById('cf-name').focus();
  }, 600);
}

async function submitContactForm() {
  const name    = document.getElementById('cf-name').value.trim();
  const email   = document.getElementById('cf-email').value.trim();
  const phone   = document.getElementById('cf-phone').value.trim();
  const message = document.getElementById('cf-message').value.trim();

  if (!name)  { document.getElementById('cf-name').focus(); return; }
  if (!email) { document.getElementById('cf-email').focus(); return; }

  const btn = document.getElementById('cf-submit');
  btn.textContent = 'Sending…'; btn.disabled = true;

  try {
    const res = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, phone, message }),
    });
    if (res.ok) {
      document.getElementById('chat-contact-form').closest('.chat-msg').remove();
      addBotMessage(`✅ Thank you, <strong>${esc(name)}</strong>! We've received your details and an agent will reach out to <strong>${esc(email)}</strong> within 24 hours.<br><br>Is there anything else I can help you with?`);
      renderQuickReplies();
    } else {
      btn.textContent = 'Try again'; btn.disabled = false;
    }
  } catch {
    btn.textContent = 'Try again'; btn.disabled = false;
  }
}

function addBotMessage(html) {
  const wrap = document.getElementById('chat-messages');
  const div  = document.createElement('div');
  div.className = 'chat-msg bot';
  div.innerHTML  = `<div class="chat-bubble-msg">${html}</div><div class="chat-ts">${chatNow()}</div>`;
  wrap.appendChild(div);
  scrollChatToBottom();
}

function addUserMessage(text) {
  const wrap = document.getElementById('chat-messages');
  const div  = document.createElement('div');
  div.className = 'chat-msg user';
  div.innerHTML  = `<div class="chat-bubble-msg">${esc(text)}</div><div class="chat-ts">${chatNow()}</div>`;
  wrap.appendChild(div);
  scrollChatToBottom();
}

function renderQuickReplies() {
  const el = document.getElementById('chat-quick-replies');
  el.innerHTML = QUICK_REPLIES.map(qr =>
    `<button class="qr-btn" data-key="${qr.key}">${qr.label}</button>`
  ).join('');
  el.querySelectorAll('.qr-btn').forEach(btn => {
    btn.addEventListener('click', () => handleQuickReply(btn.dataset.key));
  });
}

function clearQuickReplies() {
  document.getElementById('chat-quick-replies').innerHTML = '';
}

function scrollChatToBottom() {
  const el = document.getElementById('chat-messages');
  setTimeout(() => { el.scrollTop = el.scrollHeight; }, 50);
}

function chatNow() {
  return new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

/* ── Flash sale banner ───────────────────────────────────────────────────── */
function setupFlashBanner() {
  if (sessionStorage.getItem('flash-dismissed')) {
    document.getElementById('flash-banner').style.display = 'none';
    document.documentElement.style.setProperty('--banner-h', '0px');
    return;
  }
  document.getElementById('flash-close').addEventListener('click', () => {
    const banner = document.getElementById('flash-banner');
    banner.style.transition = 'opacity .3s, transform .3s';
    banner.style.opacity = '0';
    banner.style.transform = 'translateY(-100%)';
    setTimeout(() => {
      banner.style.display = 'none';
      document.documentElement.style.setProperty('--banner-h', '0px');
    }, 300);
    sessionStorage.setItem('flash-dismissed', '1');
  });
}

/* ── Featured listing ────────────────────────────────────────────────────── */
function renderFeatured() {
  const wrap = document.getElementById('featured-card-wrap');
  if (!wrap) return;
  const p = properties[0];
  if (!p) { wrap.innerHTML = '<div class="featured-empty">No properties listed yet.</div>'; return; }

  const statusColor = { new:'#7c3aed', scheduled:'#ea580c', marketing:'#16a34a', live:'#0891b2', archived:'#94a3b8' };
  const color = statusColor[p.status] || '#94a3b8';
  const badgeLabel = p.status === 'live' ? '● LIVE NOW' : p.status === 'scheduled' ? '⏰ SCHEDULED' : '✨ LATEST LISTING';

  wrap.innerHTML = `
    <div class="featured-card" id="featured-card-inner">
      <div class="fc-left">
        <div class="fc-badge">
          <span class="live-dot" style="background:${color};box-shadow:0 0 8px ${color}40"></span>
          ${badgeLabel}
        </div>
        <div class="fc-title">${esc(p.title)}</div>
        <div class="fc-addr">📍 ${esc(p.address)}</div>
        <div class="fc-price">${fmtPrice(p.price)}</div>
        <div class="fc-stats">
          ${p.bedrooms  ? `<div class="fc-stat">🛏 <strong>${p.bedrooms}</strong> Beds</div>` : ''}
          ${p.bathrooms ? `<div class="fc-stat">🛁 <strong>${p.bathrooms}</strong> Baths</div>` : ''}
          ${p.sqft      ? `<div class="fc-stat">📐 <strong>${Number(p.sqft).toLocaleString()}</strong> sqft</div>` : ''}
          ${p.property_type ? `<div class="fc-stat">🏠 ${esc(p.property_type)}</div>` : ''}
        </div>
      </div>
      <div class="fc-right">
        <span class="fc-status-pill" style="background:${color}22;color:${color};border:1px solid ${color}55">
          ${p.status.toUpperCase()}
        </span>
        ${p.agent_name ? `<div class="fc-agent">Listed by<br><strong>${esc(p.agent_name)}</strong></div>` : ''}
      </div>
    </div>`;
  document.getElementById('featured-card-inner').addEventListener('click', () => openDetail(p.id));
}

/* ── Address validation (debounced) ─────────────────────────────────────── */
let addrValid = true;
let addrTimer = null;

function setupAddressValidation() {
  const input  = document.getElementById('addr-input');
  const status = document.getElementById('addr-status');
  if (!input || !status) return;

  input.addEventListener('blur', () => {
    clearTimeout(addrTimer);
    const val = input.value.trim();
    if (!val || val.length < 5) { status.textContent = ''; addrValid = true; return; }
    validateAddress(val, status);
  });

  input.addEventListener('input', () => {
    clearTimeout(addrTimer);
    status.textContent = '';
    addrValid = true;
    const val = input.value.trim();
    if (val.length < 6) return;
    addrTimer = setTimeout(() => validateAddress(val, status), 900);
  });
}

async function validateAddress(address, statusEl) {
  statusEl.className = 'addr-status checking';
  statusEl.innerHTML = '<span class="addr-spinner"></span> Checking address…';
  addrValid = true;
  try {
    const res = await fetch('/api/validate-address', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address }),
    });
    if (res.status === 401) { statusEl.textContent = ''; return; }
    const data = await res.json();
    if (data.valid) {
      addrValid = true;
      statusEl.className = 'addr-status valid';
      statusEl.textContent = '✓ ' + (data.display ? data.display.slice(0, 60) + '…' : 'Valid address');
    } else {
      addrValid = false;
      statusEl.className = 'addr-status invalid';
      statusEl.textContent = '✗ ' + (data.message || 'Address not found.');
    }
  } catch {
    statusEl.textContent = ''; addrValid = true;
  }
}

/* ── Toast ───────────────────────────────────────────────────────────────── */
function toast(msg, type = '') {
  const wrap = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<div class="toast-body">${esc(msg)}</div><div class="toast-bar"></div>`;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 4600);
}

/* ── Scroll glassmorphism header ─────────────────────────────────────────── */
function startScrollGlass() {
  const hdr = document.getElementById('site-header');
  window.addEventListener('scroll', () => {
    hdr.classList.toggle('scrolled', window.scrollY > 60);
  }, { passive: true });
}

/* ── Scroll reveal ───────────────────────────────────────────────────────── */
function setupScrollReveal() {
  const obs = new IntersectionObserver(entries => {
    entries.forEach((e, i) => {
      if (e.isIntersecting) {
        e.target.style.transitionDelay = `${i * 80}ms`;
        e.target.classList.add('visible');
        obs.unobserve(e.target);
      }
    });
  }, { threshold: .12 });
  document.querySelectorAll('.reveal').forEach(el => obs.observe(el));
}

/* ── Ripple ──────────────────────────────────────────────────────────────── */
function setupRipple() {
  document.querySelectorAll('.ripple').forEach(btn => {
    btn.addEventListener('click', function (e) {
      const r = this.getBoundingClientRect();
      const size = Math.max(r.width, r.height);
      const wave = document.createElement('span');
      wave.className = 'ripple-wave';
      Object.assign(wave.style, {
        width: size + 'px', height: size + 'px',
        left: e.clientX - r.left - size / 2 + 'px',
        top:  e.clientY - r.top  - size / 2 + 'px',
      });
      this.appendChild(wave);
      setTimeout(() => wave.remove(), 600);
    });
  });
}

/* ── CSS shake keyframe ──────────────────────────────────────────────────── */
const style = document.createElement('style');
style.textContent = `@keyframes shake {
  0%,100%{transform:translate(-50%,-50%) scale(1)}
  20%{transform:translate(calc(-50% - 8px),-50%) scale(1)}
  40%{transform:translate(calc(-50% + 8px),-50%) scale(1)}
  60%{transform:translate(calc(-50% - 5px),-50%) scale(1)}
  80%{transform:translate(calc(-50% + 5px),-50%) scale(1)}
}`;
document.head.appendChild(style);

/* ── Utils ───────────────────────────────────────────────────────────────── */
function fmtPrice(n) { return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n); }
function fmtDate(d)  { if (!d) return '—'; return new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
function esc(s)      { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function tryParse(s, fb) { try { return JSON.parse(s); } catch { return fb; } }

/* ── Subscribe form ──────────────────────────────────────────────────────── */
async function loadSubscriberCount() {
  try {
    const res = await fetch('/api/properties'); // reuse existing endpoint
    if (!res.ok) return;
    // Show a static community message — exact count requires a separate endpoint
  } catch (_) {}
}

const subForm = document.getElementById('sub-form');
if (subForm) {
  subForm.addEventListener('submit', async e => {
    e.preventDefault();
    const name   = document.getElementById('sub-name').value.trim();
    const email  = document.getElementById('sub-email').value.trim();
    const msgEl  = document.getElementById('sub-msg');
    const btn    = document.getElementById('sub-btn');

    if (!name || !email) return;

    msgEl.className = 'sub-msg hidden';
    btn.textContent = 'Subscribing…';
    btn.disabled = true;

    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        msgEl.textContent = '🎉 ' + data.message;
        msgEl.className = 'sub-msg success';
        subForm.reset();
        document.getElementById('sub-count-text').textContent = 'You\'re on the list! Check your inbox for a welcome email.';
        document.querySelector('.sub-count-dot').style.background = '#22c55e';
      } else {
        msgEl.textContent = data.error || 'Something went wrong.';
        msgEl.className = 'sub-msg error';
      }
    } catch (_) {
      msgEl.textContent = 'Connection error. Please try again.';
      msgEl.className = 'sub-msg error';
    } finally {
      btn.innerHTML = '<svg viewBox="0 0 24 24" style="width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:2"><path d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z"/></svg> Subscribe for Free';
      btn.disabled = false;
    }
  });
}

/* ── Boot ────────────────────────────────────────────────────────────────── */
init();
