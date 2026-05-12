const nodemailer = require('nodemailer');

// Use a single promise to avoid race conditions when multiple emails fire concurrently
let _transporterPromise = null;

async function getTransporter() {
  if (_transporterPromise) return _transporterPromise;

  _transporterPromise = (async () => {
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      const t = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || '587'),
        secure: process.env.SMTP_PORT === '465',
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      });
      console.log(`\n📬 Email via SMTP: ${process.env.SMTP_HOST} (user: ${process.env.SMTP_USER})\n`);
      return t;
    }

    // Ethereal test mode — emails captured but NOT delivered to real inboxes
    const testAccount = await nodemailer.createTestAccount();
    const t = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: { user: testAccount.user, pass: testAccount.pass },
    });
    console.log('\n📬 TEST EMAIL MODE (Ethereal — emails won\'t arrive in real inboxes)');
    console.log(`   Account: ${testAccount.user}`);
    console.log('   To receive real emails: add SMTP_HOST/SMTP_USER/SMTP_PASS to .env\n');
    return t;
  })();

  return _transporterPromise;
}

function getFrom() {
  const addr = process.env.SMTP_FROM || process.env.SMTP_USER || 'noreply@localprorealty.com';
  return `"PropPilot" <${addr}>`;
}

function logEmailSent(label, toEmail, info) {
  const preview = nodemailer.getTestMessageUrl(info);
  if (preview) {
    console.log(`  📧 ${label} → ${toEmail}`);
    console.log(`     🔗 Preview: ${preview}`);
  } else {
    console.log(`  📧 ${label} → ${toEmail} (delivered via SMTP)`);
  }
}

async function sendEliteUserEmails(property, eliteUsers, stage = 'live') {
  const t = await getTransporter();
  const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(property.price);

  const stageConfig = {
    marketing: {
      subject: `🔐 Elite Early Access: ${property.title} — Preview Before It Goes Live`,
      badge: '⭐ ELITE EARLY ACCESS',
      headline: 'As a preferred client, you get an exclusive preview before this listing opens to the public.',
      body: 'This property is in active marketing and will be live imminently. As an elite member, you have the advantage of viewing it now. Act quickly — opportunities at this level are rare.',
      cta: 'View Exclusive Preview →',
    },
    live: {
      subject: `🏡 Now Live: ${property.title} — ${price}`,
      badge: '⭐ ELITE NOTIFICATION — NOW LIVE',
      headline: 'A new property that matches your elite profile just went live. Take a peek — opportunities like this move fast.',
      body: property.description || 'A premium property is now available on the market.',
      cta: 'View Property →',
    },
  };

  const cfg = stageConfig[stage] || stageConfig.live;
  const results = [];

  for (const user of eliteUsers) {
    const info = await t.sendMail({
      from: getFrom(),
      to: user.email,
      subject: cfg.subject,
      html: `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Segoe UI',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:40px 20px">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.1)">
        <tr><td style="background:linear-gradient(135deg,#1a2744 0%,#243560 100%);padding:36px 40px;text-align:center">
          <h1 style="color:#c9a84c;margin:0;font-size:28px;letter-spacing:2px">PROP PILOT</h1>
          <p style="color:rgba(255,255,255,.7);margin:8px 0 0;font-size:13px;letter-spacing:1px">${cfg.badge}</p>
        </td></tr>
        <tr><td style="padding:36px 40px 0">
          <p style="color:#666;margin:0 0 6px">Dear ${user.name},</p>
          <p style="color:#1a202c;font-size:16px;line-height:1.6;margin:0">${cfg.headline}</p>
        </td></tr>
        <tr><td style="padding:24px 40px">
          <div style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
            <div style="background:linear-gradient(135deg,#1a2744,#2d4a8a);padding:24px;border-left:5px solid #c9a84c">
              <h2 style="color:#fff;margin:0 0 6px;font-size:20px">${property.title}</h2>
              <p style="color:#a0aec0;margin:0 0 16px;font-size:13px">📍 ${property.address}</p>
              <p style="color:#c9a84c;font-size:28px;font-weight:700;margin:0 0 16px">${price}</p>
              <div style="display:flex;gap:20px;flex-wrap:wrap">
                ${property.bedrooms  ? `<span style="color:#cbd5e0;font-size:13px">🛏 ${property.bedrooms} Bed</span>` : ''}
                ${property.bathrooms ? `<span style="color:#cbd5e0;font-size:13px">🛁 ${property.bathrooms} Bath</span>` : ''}
                ${property.sqft      ? `<span style="color:#cbd5e0;font-size:13px">📐 ${Number(property.sqft).toLocaleString()} sqft</span>` : ''}
              </div>
            </div>
            <div style="padding:20px 24px;background:#f8fafc">
              <p style="color:#555;line-height:1.7;margin:0;font-size:14px">${cfg.body}</p>
            </div>
          </div>
        </td></tr>
        <tr><td style="padding:0 40px 36px;text-align:center">
          <a href="http://localhost:3000" style="display:inline-block;background:linear-gradient(135deg,#1a2744,#243560);color:#c9a84c;text-decoration:none;padding:14px 36px;border-radius:8px;font-weight:600;letter-spacing:.5px;margin-top:8px">${cfg.cta}</a>
        </td></tr>
        <tr><td style="background:#f8fafc;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0">
          <p style="color:#a0aec0;font-size:12px;margin:0">You're receiving this as a preferred client of PropPilot.<br>
          <a href="#" style="color:#c9a84c">Unsubscribe</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
    });
    logEmailSent(`elite[${stage}]`, user.email, info);
    results.push({ email: user.email, url: nodemailer.getTestMessageUrl(info) || null });
  }
  return results;
}

async function sendWelcomeEmail(subscriber) {
  const t = await getTransporter();
  const info = await t.sendMail({
    from: getFrom(),
    to: subscriber.email,
    subject: '🏡 Welcome to PropPilot — You\'re In!',
    html: `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Segoe UI',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:40px 20px">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.1)">
        <tr><td style="background:linear-gradient(135deg,#1a2744 0%,#243560 100%);padding:36px 40px;text-align:center">
          <h1 style="color:#c9a84c;margin:0;font-size:28px;letter-spacing:2px">PROP PILOT</h1>
          <p style="color:rgba(255,255,255,.7);margin:8px 0 0;font-size:13px;letter-spacing:1px">YOU'RE ON THE LIST</p>
        </td></tr>
        <tr><td style="padding:36px 40px">
          <p style="color:#1a202c;font-size:18px;font-weight:600;margin:0 0 8px">Welcome, ${subscriber.name}! 🎉</p>
          <p style="color:#4a5568;line-height:1.7;margin:0 0 20px">You're now subscribed to <strong>PropPilot</strong> alerts. Here's what you'll receive:</p>
          <ul style="color:#4a5568;line-height:2;padding-left:20px;margin:0 0 24px">
            <li>✨ <strong>New listing alerts</strong> — first to know when properties drop</li>
            <li>⏰ <strong>Scheduled listing reminders</strong> — mark your calendar before they launch</li>
            <li>🔥 <strong>Marketing previews</strong> — exclusive early looks before properties go live</li>
            <li>🏡 <strong>Live announcements</strong> — instant alerts the moment a property hits the market</li>
          </ul>
          <div style="text-align:center;margin:28px 0">
            <a href="http://localhost:3000" style="display:inline-block;background:linear-gradient(135deg,#1a2744,#243560);color:#c9a84c;text-decoration:none;padding:14px 36px;border-radius:8px;font-weight:600;letter-spacing:.5px">Browse Current Listings →</a>
          </div>
        </td></tr>
        <tr><td style="background:#f8fafc;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0">
          <p style="color:#a0aec0;font-size:12px;margin:0">You're receiving this because you subscribed at localprorealty.com.<br>
          <a href="http://localhost:3000/api/unsubscribe?token=${subscriber.token}" style="color:#c9a84c">Unsubscribe</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  });
  logEmailSent('welcome', subscriber.email, info);
}

async function sendSubscriberStageEmails(property, subscribers, stage) {
  if (!subscribers.length) return 0;
  const t = await getTransporter();
  const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(property.price);

  const stageConfig = {
    new: {
      subject: `✨ New Listing Alert: ${property.title}`,
      badge: 'NEW LISTING',
      headline: 'A stunning new property just joined our portfolio.',
      body: `This property has just been added and is in the early stages. Stay tuned — it could be going live soon!`,
      cta: 'See All Properties',
    },
    scheduled: {
      subject: `⏰ Coming Soon: ${property.title} — Mark Your Calendar`,
      badge: 'COMING SOON',
      headline: 'An exciting listing is on its way.',
      body: `<strong>${property.title}</strong> has been scheduled to go live. Don't miss your chance — premium properties like this one move fast once they hit the market.`,
      cta: 'View Pipeline',
    },
    marketing: {
      subject: `🔥 Almost Live: ${property.title} — Exclusive Preview`,
      badge: 'EXCLUSIVE PREVIEW',
      headline: 'This listing is almost live. Be ready.',
      body: `<strong>${property.title}</strong> is entering its final marketing phase and will be live very soon. This is your exclusive heads-up before the wider market sees it.`,
      cta: 'Preview Now',
    },
    live: {
      subject: `🏡 It's Live! ${property.title} — Available Now`,
      badge: 'NOW LIVE',
      headline: 'A luxury property just hit the market.',
      body: `<strong>${property.title}</strong> is now officially live on PropPilot. Don't wait — properties in this caliber sell quickly.`,
      cta: 'View Property Now',
    },
  };

  const cfg = stageConfig[stage] || stageConfig.live;
  const results = [];

  for (const sub of subscribers) {
    const info = await t.sendMail({
      from: getFrom(),
      to: sub.email,
      subject: cfg.subject,
      html: `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Segoe UI',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:40px 20px">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.1)">
        <tr><td style="background:linear-gradient(135deg,#1a2744 0%,#243560 100%);padding:36px 40px;text-align:center">
          <h1 style="color:#c9a84c;margin:0;font-size:28px;letter-spacing:2px">PROP PILOT</h1>
          <p style="color:rgba(255,255,255,.7);margin:8px 0 0;font-size:13px;letter-spacing:1px">${cfg.badge}</p>
        </td></tr>
        <tr><td style="padding:36px 40px 0">
          <p style="color:#666;margin:0 0 6px">Dear ${sub.name},</p>
          <p style="color:#1a202c;font-size:16px;line-height:1.6;margin:0">${cfg.headline}</p>
        </td></tr>
        <tr><td style="padding:24px 40px">
          <div style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
            <div style="background:linear-gradient(135deg,#1a2744,#2d4a8a);padding:24px;border-left:5px solid #c9a84c">
              <h2 style="color:#fff;margin:0 0 6px;font-size:20px">${property.title}</h2>
              <p style="color:#a0aec0;margin:0 0 16px;font-size:13px">📍 ${property.address}</p>
              <p style="color:#c9a84c;font-size:28px;font-weight:700;margin:0 0 16px">${price}</p>
              <div>
                ${property.bedrooms  ? `<span style="color:#cbd5e0;font-size:13px;margin-right:16px">🛏 ${property.bedrooms} Bed</span>` : ''}
                ${property.bathrooms ? `<span style="color:#cbd5e0;font-size:13px;margin-right:16px">🛁 ${property.bathrooms} Bath</span>` : ''}
                ${property.sqft      ? `<span style="color:#cbd5e0;font-size:13px">📐 ${Number(property.sqft).toLocaleString()} sqft</span>` : ''}
              </div>
            </div>
            <div style="padding:20px 24px;background:#f8fafc">
              <p style="color:#555;line-height:1.7;margin:0;font-size:14px">${cfg.body}</p>
            </div>
          </div>
        </td></tr>
        <tr><td style="padding:0 40px 36px;text-align:center">
          <a href="http://localhost:3000" style="display:inline-block;background:linear-gradient(135deg,#1a2744,#243560);color:#c9a84c;text-decoration:none;padding:14px 36px;border-radius:8px;font-weight:600;letter-spacing:.5px;margin-top:8px">${cfg.cta} →</a>
        </td></tr>
        <tr><td style="background:#f8fafc;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0">
          <p style="color:#a0aec0;font-size:12px;margin:0">You're receiving this as a subscriber of PropPilot.<br>
          <a href="http://localhost:3000/api/unsubscribe?token=${sub.token}" style="color:#c9a84c">Unsubscribe</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
    });
    logEmailSent(`subscriber[${stage}]`, sub.email, info);
    results.push({ email: sub.email, url: nodemailer.getTestMessageUrl(info) || null });
  }

  console.log(`  📧 Subscriber [${stage}] batch complete → ${results.length} sent`);
  return results.length;
}

async function sendLeadNotificationEmail(lead) {
  const t = await getTransporter();
  const to = process.env.SMTP_USER || process.env.SMTP_FROM;
  if (!to) return;
  const info = await t.sendMail({
    from: getFrom(),
    to,
    subject: `📬 New Inquiry from ${lead.name}`,
    html: `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:'Segoe UI',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:40px 20px">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.1)">
        <tr><td style="background:linear-gradient(135deg,#1a2744 0%,#243560 100%);padding:36px 40px;text-align:center">
          <h1 style="color:#c9a84c;margin:0;font-size:28px;letter-spacing:2px">PROP PILOT</h1>
          <p style="color:rgba(255,255,255,.7);margin:8px 0 0;font-size:13px;letter-spacing:1px">NEW CLIENT INQUIRY</p>
        </td></tr>
        <tr><td style="padding:36px 40px">
          <p style="color:#1a202c;font-size:18px;font-weight:600;margin:0 0 20px">You have a new inquiry</p>
          <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
            <tr><td style="background:#f8fafc;padding:14px 20px;border-bottom:1px solid #e2e8f0">
              <p style="margin:0;font-size:12px;color:#a0aec0;text-transform:uppercase;letter-spacing:1px">Name</p>
              <p style="margin:4px 0 0;font-size:15px;color:#1a202c;font-weight:600">${lead.name}</p>
            </td></tr>
            <tr><td style="background:#fff;padding:14px 20px;border-bottom:1px solid #e2e8f0">
              <p style="margin:0;font-size:12px;color:#a0aec0;text-transform:uppercase;letter-spacing:1px">Email</p>
              <p style="margin:4px 0 0;font-size:15px;color:#1a202c"><a href="mailto:${lead.email}" style="color:#1a2744">${lead.email}</a></p>
            </td></tr>
            ${lead.phone ? `<tr><td style="background:#f8fafc;padding:14px 20px;border-bottom:1px solid #e2e8f0">
              <p style="margin:0;font-size:12px;color:#a0aec0;text-transform:uppercase;letter-spacing:1px">Phone</p>
              <p style="margin:4px 0 0;font-size:15px;color:#1a202c">${lead.phone}</p>
            </td></tr>` : ''}
            ${lead.message ? `<tr><td style="background:#fff;padding:14px 20px">
              <p style="margin:0;font-size:12px;color:#a0aec0;text-transform:uppercase;letter-spacing:1px">Message</p>
              <p style="margin:4px 0 0;font-size:15px;color:#4a5568;line-height:1.6">${lead.message}</p>
            </td></tr>` : ''}
          </table>
          <div style="text-align:center;margin:28px 0 0">
            <a href="mailto:${lead.email}" style="display:inline-block;background:linear-gradient(135deg,#1a2744,#243560);color:#c9a84c;text-decoration:none;padding:14px 36px;border-radius:8px;font-weight:600;letter-spacing:.5px">Reply to ${lead.name} →</a>
          </div>
        </td></tr>
        <tr><td style="background:#f8fafc;padding:20px 40px;text-align:center;border-top:1px solid #e2e8f0">
          <p style="color:#a0aec0;font-size:12px;margin:0">PropPilot — Internal Notification</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  });
  logEmailSent('lead-inquiry', to, info);
}

module.exports = { sendEliteUserEmails, sendWelcomeEmail, sendSubscriberStageEmails, sendLeadNotificationEmail };
