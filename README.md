# 🌿 Remö Intranet

A beautiful, full-stack company intranet for Remö Hair Care.  
**Node.js + Express + SQLite + WebSockets** — deploy in minutes.

---

## Stack

| Layer | Tech |
|-------|------|
| Server | Node.js + Express |
| Database | SQLite via `better-sqlite3` (single file, zero config) |
| Real-time | WebSockets (`ws`) |
| Auth | JWT + bcrypt |
| Frontend | Vanilla JS SPA (no framework needed) |

---

## Local development

```bash
# 1. Install dependencies
npm install

# 2. Start the server
npm start
# → http://localhost:3000

# Hot-reload during dev
npm run dev
```

Default accounts (auto-created on first run):

| Username | Password | Role |
|----------|----------|------|
| `admin` | `admin123` | Admin |
| `mgr` | `mgr123` | Manager |
| `collab` | `collab123` | Collaborator |
| `mkt` | `mkt123` | Marketing |
| `prod` | `prod123` | Production |

---

## Deploy to Railway (recommended — free tier)

**One-time setup (~5 minutes):**

```bash
# 1. Push to GitHub
git init
git add .
git commit -m "Initial commit"
gh repo create remo-intranet --public --push
# (or push to your own GitHub manually)
```

**Then on railway.app:**

1. Go to [railway.app](https://railway.app) → **New Project**
2. Click **Deploy from GitHub repo** → select `remo-intranet`
3. Railway auto-detects Node.js and deploys
4. Go to **Settings → Variables** and add:
   ```
   JWT_SECRET = some-long-random-string-change-this
   ```
5. Go to **Settings → Networking** → **Generate Domain**
6. Share the URL with your team ✅

> The SQLite database file persists on Railway's ephemeral disk.  
> For production with many users, swap to Railway's Postgres plugin (free).

---

## Deploy to Render (alternative — free tier)

```bash
# 1. Push to GitHub (same as above)

# 2. On render.com:
#    New → Web Service → connect repo
#    Build Command: npm install
#    Start Command:  node server.js
#    Add env var:    JWT_SECRET = your-secret
```

---

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | Server port |
| `JWT_SECRET` | `remo-secret-change-in-production` | **Change this!** |
| `DB_PATH` | `./remo.db` | SQLite file path |

---

## API reference

### Auth
```
POST /api/auth/login     { username, password } → { token, user }
```

### Users
```
GET    /api/users            → User[]
POST   /api/users            → User          (admin only)
PUT    /api/users/:id        → User          (self or admin)
DELETE /api/users/:id        → ok            (admin only)
```

### Rooms
```
GET    /api/rooms            → Room[]
POST   /api/rooms            → Room          (admin only)
PUT    /api/rooms/:id        → Room          (admin only)
DELETE /api/rooms/:id        → ok            (admin only)
```

### Messages
```
GET    /api/rooms/:id/messages → Message[]
POST   /api/rooms/:id/messages → Message
PUT    /api/messages/:id       → ok           (own message)
DELETE /api/messages/:id       → ok           (own or admin)
POST   /api/messages/:id/react { emoji }      → { reactions }
```

### Products
```
GET    /api/products         → Product[]
POST   /api/products         → Product       (admin/manager)
PUT    /api/products/:id     → Product       (admin/manager)
DELETE /api/products/:id     → ok            (admin/manager)
```

### Carousel
```
GET    /api/carousel         → Slide[]
POST   /api/carousel         → Slide         (admin/manager)
DELETE /api/carousel/:id     → ok            (admin/manager)
```

### Search & Stats
```
GET    /api/search?q=...     → { messages, users, products, rooms }
GET    /api/stats            → { users, rooms, messages, products }
```

---

## WebSocket protocol

Connect to `ws://your-host` then:

```js
// Authenticate
ws.send(JSON.stringify({ type: 'auth', token: JWT_TOKEN, roomId: null }))

// Join a room (to receive its messages)
ws.send(JSON.stringify({ type: 'join_room', roomId: 3 }))

// Send typing indicator
ws.send(JSON.stringify({ type: 'typing', roomId: 3, userId: 1, name: 'Sophie' }))
```

**Events you receive:**
- `new_message` — someone sent a message in your room
- `message_edited` — a message was edited
- `message_deleted` — a message was deleted
- `reaction_updated` — emoji reaction changed
- `typing` — someone is typing
- `room_added / room_updated / room_deleted`
- `product_added / product_updated / product_deleted`
- `carousel_added / carousel_deleted`
- `user_added / user_updated / user_deleted`

---

## Upgrading to PostgreSQL (for scale)

Replace `better-sqlite3` with `pg` and update the DB queries.  
Railway provides a free Postgres instance — just add the plugin and set `DATABASE_URL`.

---

## License

MIT — build freely.
