# Local Pro Realty — Real Estate Automation Platform

A real-time property listing and automation platform for real estate agents. Properties flow through a live pipeline — from creation to scheduled launch to marketing to live on market — with automated email alerts, social media notifications, and animated stage transitions.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Server | Node.js + Express |
| Real-time | Socket.io (WebSockets) |
| Database | SQLite via better-sqlite3 |
| Auth | express-session + bcryptjs |
| Email | Nodemailer (Ethereal SMTP for testing) |
| File uploads | Multer |
| Address validation | OpenStreetMap Nominatim API |
| Frontend | Vanilla HTML/CSS/JS (no framework) |

---

## Project Structure

```
real-estate-automation/
├── server.js               # Express server, all API routes, Socket.io
├── db/
│   └── database.js         # SQLite schema, seed data, query helpers
├── services/
│   ├── emailService.js     # Sends HTML emails to elite buyers via Ethereal
│   └── scheduler.js        # setTimeout-based pipeline automation
├── public/
│   ├── index.html          # Single-page app (all sections)
│   ├── css/style.css       # All styles + animations
│   └── js/app.js           # All frontend logic + Socket.io client
└── uploads/                # Property images (served statically)
```

---

## Getting Started

**Prerequisites:** Node.js 18+

```bash
# Install dependencies
npm install

# Start (production)
npm start

# Start with auto-reload (development)
npm run dev
```

Then open **http://localhost:3000**

### Demo Credentials

| Role | Username | Password |
|---|---|---|
| Agent | sarah.johnson | agent123 |
| Agent | mike.chen | agent123 |
| Team Lead | team.lead | team123 |
| Social Media | social.media | social123 |

---

## Features

### Public (no login required)
- Browse all property listings with filter pills (All / New / Scheduled / Marketing / Live)
- Horizontal property carousel at the top — auto-scrolls, click any card to open detail
- Featured listing card (always shows the most recent property)
- Real-time property pipeline board — watch cards move between stages live
- Animated connectors with flowing particles between pipeline stages
- Real-time toast notifications pushed via WebSocket

### Agent Portal (login required)
- Add new listings with title, address, price, beds/baths/sqft, description, keywords, images
- Real-world address validation via OpenStreetMap (rejects fake addresses)
- Schedule a go-live date/time — the platform automates the rest
- Live countdown timer on scheduled cards in the pipeline

### Automated Pipeline
When a property is scheduled, the platform automatically:
1. Waits until the scheduled time
2. Moves it to **Marketing** — fires a notification to the social media team
3. Sends HTML email alerts to all 7 elite buyer contacts
4. After 5 seconds, moves it to **Live** — fires a "property is live" notification
5. All transitions trigger the FLIP card animation and connector burst effect

### Notification Panel
Click the bell icon (top right) to open the notification panel. Three tabs:
- **Team** — new listing added, property went live
- **Social** — social media team posting alerts
- **Emails** — email dispatch confirmations (shows how many members notified)

### UI Animations
- Animated gradient orbs in the hero background
- Gold shimmer text on the hero headline
- Typewriter effect cycling through taglines
- FLIP card animation — cards physically fly across the screen between pipeline stages
- Connector burst — the pipeline connector pulses bright when a card crosses it
- 3D tilt effect on listing cards (mouse-tracked perspective transform)
- Scroll reveal — sections fade up as you scroll
- Countdown timer on scheduled properties (live seconds ticking)
- Flash sale banner with marquee scroll at the top

---

## API Reference

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | /auth/login | — | Agent login |
| POST | /auth/logout | — | Destroy session |
| GET | /auth/me | — | Current session info |
| GET | /api/properties | — | All properties (or ?status=live) |
| GET | /api/properties/:id | — | Single property |
| POST | /api/properties | ✓ | Create property (multipart/form-data) |
| PATCH | /api/properties/:id/status | ✓ | Update pipeline status |
| POST | /api/validate-address | ✓ | Geocode-validate an address |
| GET | /api/notifications | — | Last 60 notifications |
| PATCH | /api/notifications/:id/read | ✓ | Mark one as read |
| PATCH | /api/notifications/read-all | ✓ | Mark all as read |

### Socket.io Events (server → client)
| Event | Payload | Description |
|---|---|---|
| property_created | { property } | New listing added |
| property_status_changed | { property } | Pipeline stage changed |
| property_went_live | { property } | Property reached Live stage |
| new_notification | { notification } | New notification |
| all_notifications_read | — | All notifications cleared |

---

## 5-Minute Video Walkthrough Script

Use this as your talking track for a Loom recording. Each section is timed. Start the server fresh so Beverly Hills Grand Estate is scheduled to auto-launch in ~2 minutes — that gives you the live pipeline demo mid-way through.

---

### 0:00 – 0:30 | Open with the live site

**Show:** Open http://localhost:3000 in a fresh browser tab. Let the hero load.

**Say:**
> "This is Local Pro Realty — a real estate automation platform I built from scratch. It's a fully public site, so anyone can browse listings, but agents have to verify their identity before they can add anything. Let me give you a quick tour of how it all works."

Point out the flash banner at the top, the animated orbs in the background, and the gold shimmer text on "Real Estate."

---

### 0:30 – 1:15 | Property carousel and listings

**Show:** Scroll down slowly past the hero. The carousel section comes into view — point to the auto-scrolling cards. Click the next arrow to manually advance. Click one card to open the detail modal, then close it. Continue scrolling to the listings grid.

**Say:**
> "Right below the hero you get a scrollable strip of every listing — it auto-advances every few seconds. Click any card for full details. Below that is the full listings grid. I can filter by status — New, Scheduled, Marketing, Live — and each card has a 3D tilt effect when you hover."

Hover over a listing card slowly to show the perspective tilt.

---

### 1:15 – 2:00 | Adding a listing (agent verification)

**Show:** Click "Add Listing" in the header. The agent verification modal appears. Type `sarah.johnson` / `agent123` and click Verify. The add property form opens immediately.

**Say:**
> "The site is public for browsers, but adding a listing requires agent credentials. Once verified, the form validates the address against the real world — if I type a fake street, it'll reject it. Let me add a quick test listing."

Fill in: Title = "Demo Test Property", Address = "500 Fifth Ave, New York, NY 10110", Price = 950000, Beds = 3, Baths = 2. Watch the address validation spinner turn green. Submit.

**Show:** The toast notification fires and the new card appears in the pipeline and carousel instantly — no page reload.

---

### 2:00 – 3:00 | Real-time pipeline — the automated sequence

**Show:** Scroll down to the Pipeline section. Point to the four stages: New → Scheduled → Marketing → Live. Point out the Beverly Hills Grand Estate in the Scheduled column with its countdown timer ticking.

**Say:**
> "This is the pipeline board. Every listing passes through four stages automatically. That Beverly Hills Estate was scheduled to launch two minutes after the server started — watch what happens when the timer hits zero."

Wait for the countdown to reach zero (or narrate while it counts down). When it fires:

**Show:** The card physically flies from Scheduled to Marketing as a floating ghost — the connector between stages bursts bright. Then 5 seconds later it flies again to Live. Point out the connector burst animation and the live stage glow.

**Say:**
> "The platform moved it through Marketing — where it sends an email alert to all seven elite buyer contacts and fires a social media notification — then straight to Live, all automatically. No one had to click anything."

---

### 3:00 – 3:45 | Notification panel and tabs

**Show:** Click the bell icon in the header. The notification panel slides in from the right.

**Say:**
> "The notification panel separates everything by team. The Team tab shows property created and went-live events. The Social tab shows exactly what the social media team needs to post. And the Emails tab confirms which elite members received the listing email and how many were notified."

Click through Team → Social → Emails tabs. Point to the unread count badges on each tab. Click a notification to mark it read and watch the badge count drop. Click "Mark all read."

---

### 3:45 – 4:30 | Email preview (optional — include if time allows)

**Show:** Go back to your terminal where the server is running. Find the Ethereal email preview URL printed in the logs (looks like `https://ethereal.email/message/...`). Open it in the browser.

**Say:**
> "For the email side, I'm using Ethereal — a test SMTP inbox — so I can show what the elite buyer emails actually look like without spamming anyone. Here's what gets sent: the property details, price, the agent's name, and a call to action. In production you'd swap this for any real email provider."

Show the rendered HTML email in the Ethereal preview.

---

### 4:30 – 5:00 | Wrap-up

**Show:** Scroll back to the top of the page. Point to the "LOCAL PRO REALTY" logo, the live KPI counters in the hero (properties total, live now, scheduled).

**Say:**
> "So to recap — public browsing with a real-time carousel and listings grid, agent-authenticated listing creation with address validation, a fully automated pipeline that runs on a schedule without anyone touching it, team-specific notification tabs, and live animated updates pushed to every connected browser simultaneously over WebSocket. The whole backend is Node and Express with SQLite, and the frontend is plain HTML, CSS, and JavaScript — no framework. Thanks for watching."

---

## Resetting Demo Data

To wipe the database and start fresh with the 7 demo properties:

```bash
rm db/realestate.db
npm start
```

The server re-seeds automatically on first boot.
