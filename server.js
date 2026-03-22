// ─────────────────────────────────────────────────────────────
//  Remö Intranet — server.js
//  Express REST API + WebSocket real-time + SQLite via better-sqlite3
// ─────────────────────────────────────────────────────────────
'use strict';

const express    = require('express');
const http       = require('http');
const path       = require('path');
const fs         = require('fs');
const bcrypt     = require('bcryptjs');
const jwt        = require('jsonwebtoken');
const Database   = require('better-sqlite3');
const { WebSocketServer, WebSocket } = require('ws');

// ── Config ───────────────────────────────────────────────────
const PORT       = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'remo-secret-change-in-production';
const DB_PATH    = process.env.DB_PATH  || path.join(__dirname, 'remo.db');

// ── Database setup ───────────────────────────────────────────
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    username  TEXT    UNIQUE NOT NULL,
    password  TEXT    NOT NULL,
    name      TEXT    NOT NULL,
    email     TEXT    DEFAULT '',
    bio       TEXT    DEFAULT '',
    role      TEXT    NOT NULL DEFAULT 'collaborator',
    status    TEXT    NOT NULL DEFAULT 'active',
    avatar    TEXT    DEFAULT NULL,
    created_at INTEGER DEFAULT (unixepoch())
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    name      TEXT    NOT NULL,
    icon      TEXT    NOT NULL DEFAULT '💬',
    color     TEXT    NOT NULL DEFAULT 'cg',
    description TEXT  DEFAULT '',
    access    TEXT    NOT NULL DEFAULT '["admin","manager","collaborator","marketing","production"]',
    created_at INTEGER DEFAULT (unixepoch())
  );

  CREATE TABLE IF NOT EXISTS messages (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id   INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    text      TEXT    DEFAULT '',
    images    TEXT    DEFAULT '[]',
    files     TEXT    DEFAULT '[]',
    video     TEXT    DEFAULT NULL,
    reactions TEXT    DEFAULT '{}',
    is_ai     INTEGER DEFAULT 0,
    edited    INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT (unixepoch('now','subsec'))
  );

  CREATE TABLE IF NOT EXISTS products (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    name      TEXT    NOT NULL,
    description TEXT  DEFAULT '',
    tag       TEXT    DEFAULT '',
    emoji     TEXT    DEFAULT '🧴',
    image     TEXT    DEFAULT NULL,
    created_at INTEGER DEFAULT (unixepoch())
  );

  CREATE TABLE IF NOT EXISTS carousel (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    title     TEXT    NOT NULL,
    subtitle  TEXT    DEFAULT '',
    emoji     TEXT    DEFAULT '🌿',
    bg        TEXT    DEFAULT '#0b2212',
    image     TEXT    DEFAULT NULL,
    sort_order INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT (unixepoch())
  );

  CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_id);
`);

// ── Seed default data ─────────────────────────────────────────
function seed() {
  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (userCount > 0) return;

  console.log('🌱 Seeding default data…');

  const insertUser = db.prepare(`
    INSERT INTO users (username, password, name, email, role, bio)
    VALUES (@username, @password, @name, @email, @role, @bio)
  `);

  const users = [
    { username:'admin',  password: bcrypt.hashSync('admin123', 10), name:'Admin',          email:'admin@remo.com',  role:'admin',         bio:'System Administrator' },
    { username:'mgr',    password: bcrypt.hashSync('mgr123',   10), name:'Sophie Martin',  email:'sophie@remo.com', role:'manager',       bio:'Operations Manager' },
    { username:'collab', password: bcrypt.hashSync('collab123',10), name:'Lucas Dubois',   email:'lucas@remo.com',  role:'collaborator',  bio:'Brand Collaborator' },
    { username:'mkt',    password: bcrypt.hashSync('mkt123',   10), name:'Emma Leroy',     email:'emma@remo.com',   role:'marketing',     bio:'Marketing Specialist' },
    { username:'prod',   password: bcrypt.hashSync('prod123',  10), name:'Remo Fontaine',  email:'remo@remo.com',   role:'production',    bio:'Production Lead' },
  ];
  users.forEach(u => insertUser.run(u));

  const insertRoom = db.prepare(`
    INSERT INTO rooms (name, icon, color, description, access) VALUES (@name, @icon, @color, @description, @access)
  `);
  [
    { name:'General Discussion', icon:'💬', color:'cg', description:'Company-wide conversations for the whole team', access:JSON.stringify(['admin','manager','collaborator','marketing','production']) },
    { name:'Marketing Room',     icon:'📣', color:'cr', description:'Campaigns, branding & growth strategies',       access:JSON.stringify(['admin','manager','collaborator','marketing']) },
    { name:'Production Room',    icon:'🧪', color:'cb', description:'Formulations, QA & manufacturing updates',      access:JSON.stringify(['admin','manager','collaborator','production']) },
    { name:'Strategies Room',    icon:'♟️', color:'cp', description:'Long-term planning, roadmaps & direction',      access:JSON.stringify(['admin','manager','collaborator']) },
    { name:'Business Room',      icon:'💼', color:'ca', description:'Financials, partnerships & executive decisions', access:JSON.stringify(['admin','manager']) },
  ].forEach(r => insertRoom.run(r));

  const insertProd = db.prepare(`
    INSERT INTO products (name, description, tag, emoji) VALUES (@name, @description, @tag, @emoji)
  `);
  [
    { name:'Remö Shampoo Naturel',  description:'Gentle cleanse with botanical extracts & green tea', tag:'Bestseller', emoji:'🧴' },
    { name:'Remö Conditioner Vert', description:'Deep hydration with green algae & argan oil',        tag:'Hydrating',  emoji:'💚' },
    { name:'Remö Hair Serum Pro',   description:'Repair, shine & anti-frizz treatment serum',         tag:'New',        emoji:'✨' },
    { name:'Remö Masque Intensif',  description:'Weekly intensive nourishing hair mask',               tag:'Intensive',  emoji:'🌿' },
  ].forEach(p => insertProd.run(p));

  db.prepare(`INSERT INTO carousel (title, subtitle, emoji, bg) VALUES (?, ?, ?, ?)`).run('Bienvenue chez Remö', 'Natural hair care rooted in science & nature', '🌿', '#0b2212');
  db.prepare(`INSERT INTO carousel (title, subtitle, emoji, bg) VALUES (?, ?, ?, ?)`).run('Spring 2026 Collection', 'Discover our new botanical hair treatments', '✨', '#1a4228');
  db.prepare(`INSERT INTO carousel (title, subtitle, emoji, bg) VALUES (?, ?, ?, ?)`).run('Team Update — Q2', "Our goals kick off this month. Let's grow together.", '📣', '#1a1510');

  console.log('✅ Seed complete');
}
seed();

// ── Express app ───────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);

app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ── Auth middleware ───────────────────────────────────────────
function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token  = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}

function canAccessRoom(user, room) {
  const access = JSON.parse(room.access || '[]');
  return access.includes(user.role);
}

// ── Helper: strip sensitive fields ───────────────────────────
function publicUser(u) {
  const { password, ...rest } = u;
  return rest;
}

// ── AUTH ROUTES ───────────────────────────────────────────────
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user) return res.status(401).json({ error: 'User not found' });
  if (user.status === 'restricted') return res.status(403).json({ error: 'Account restricted' });
  if (!bcrypt.compareSync(password, user.password)) return res.status(401).json({ error: 'Incorrect password' });

  const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: publicUser(user) });
});

// ── USER ROUTES ───────────────────────────────────────────────
app.get('/api/users', auth, (req, res) => {
  const users = db.prepare('SELECT * FROM users ORDER BY id').all().map(publicUser);
  res.json(users);
});

app.post('/api/users', auth, adminOnly, (req, res) => {
  const { username, password, name, email, role, bio } = req.body;
  if (!username || !password || !name) return res.status(400).json({ error: 'Required fields missing' });
  if (password.length < 6) return res.status(400).json({ error: 'Password min 6 chars' });
  try {
    const hash = bcrypt.hashSync(password, 10);
    const r = db.prepare('INSERT INTO users (username,password,name,email,role,bio) VALUES (?,?,?,?,?,?)').run(username, hash, name, email||'', role||'collaborator', bio||'');
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
    broadcast({ type:'user_added', payload: publicUser(user) });
    res.json(publicUser(user));
  } catch (err) {
    if (err.message.includes('UNIQUE')) return res.status(409).json({ error: 'Username already exists' });
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/users/:id', auth, (req, res) => {
  const id = parseInt(req.params.id);
  // Users can only edit themselves; admins can edit anyone
  if (req.user.id !== id && req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });

  const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (!user) return res.status(404).json({ error: 'Not found' });

  const { name, email, bio, avatar, role, status, password } = req.body;
  const newRole   = (req.user.role === 'admin' && role)   ? role   : user.role;
  const newStatus = (req.user.role === 'admin' && status) ? status : user.status;
  let newPassword = user.password;
  if (password && password.length >= 6) newPassword = bcrypt.hashSync(password, 10);

  db.prepare(`UPDATE users SET name=?,email=?,bio=?,avatar=?,role=?,status=?,password=? WHERE id=?`)
    .run(name||user.name, email??user.email, bio??user.bio, avatar!==undefined?avatar:user.avatar, newRole, newStatus, newPassword, id);

  const updated = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  broadcast({ type:'user_updated', payload: publicUser(updated) });
  res.json(publicUser(updated));
});

app.delete('/api/users/:id', auth, adminOnly, (req, res) => {
  const id = parseInt(req.params.id);
  if (req.user.id === id) return res.status(400).json({ error: 'Cannot delete yourself' });
  db.prepare('DELETE FROM users WHERE id=?').run(id);
  broadcast({ type:'user_deleted', payload: { id } });
  res.json({ ok: true });
});

// ── ROOM ROUTES ───────────────────────────────────────────────
app.get('/api/rooms', auth, (req, res) => {
  const rooms = db.prepare('SELECT * FROM rooms ORDER BY id').all();
  res.json(rooms.map(r => ({ ...r, access: JSON.parse(r.access) })));
});

app.post('/api/rooms', auth, adminOnly, (req, res) => {
  const { name, icon, color, description, access } = req.body;
  if (!name) return res.status(400).json({ error: 'Name required' });
  const r = db.prepare('INSERT INTO rooms (name,icon,color,description,access) VALUES (?,?,?,?,?)').run(name, icon||'💬', color||'cg', description||'', JSON.stringify(access||['admin','manager']));
  const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(r.lastInsertRowid);
  const out = { ...room, access: JSON.parse(room.access) };
  broadcast({ type:'room_added', payload: out });
  res.json(out);
});

app.put('/api/rooms/:id', auth, adminOnly, (req, res) => {
  const id = parseInt(req.params.id);
  const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(id);
  if (!room) return res.status(404).json({ error: 'Not found' });
  const { name, icon, color, description, access } = req.body;
  db.prepare('UPDATE rooms SET name=?,icon=?,color=?,description=?,access=? WHERE id=?')
    .run(name||room.name, icon||room.icon, color||room.color, description??room.description, JSON.stringify(access||JSON.parse(room.access)), id);
  const updated = db.prepare('SELECT * FROM rooms WHERE id=?').get(id);
  const out = { ...updated, access: JSON.parse(updated.access) };
  broadcast({ type:'room_updated', payload: out });
  res.json(out);
});

app.delete('/api/rooms/:id', auth, adminOnly, (req, res) => {
  db.prepare('DELETE FROM rooms WHERE id=?').run(parseInt(req.params.id));
  broadcast({ type:'room_deleted', payload: { id: parseInt(req.params.id) } });
  res.json({ ok: true });
});

// ── MESSAGE ROUTES ────────────────────────────────────────────
app.get('/api/rooms/:id/messages', auth, (req, res) => {
  const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(parseInt(req.params.id));
  if (!room) return res.status(404).json({ error: 'Room not found' });
  if (!canAccessRoom(req.user, room)) return res.status(403).json({ error: 'Access denied' });

  const msgs = db.prepare(`
    SELECT m.*, u.name as user_name, u.role as user_role, u.avatar as user_avatar
    FROM messages m LEFT JOIN users u ON m.user_id = u.id
    WHERE m.room_id = ? ORDER BY m.created_at ASC
  `).all(parseInt(req.params.id));

  res.json(msgs.map(m => ({
    id: m.id, roomId: m.room_id, userId: m.user_id, text: m.text,
    images: JSON.parse(m.images||'[]'), files: JSON.parse(m.files||'[]'),
    video: m.video, reactions: JSON.parse(m.reactions||'{}'),
    isAI: !!m.is_ai, edited: !!m.edited, ts: m.created_at * 1000,
    user: { id: m.user_id, name: m.user_name, role: m.user_role, avatar: m.user_avatar }
  })));
});

app.post('/api/rooms/:id/messages', auth, (req, res) => {
  const roomId = parseInt(req.params.id);
  const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  if (!canAccessRoom(req.user, room)) return res.status(403).json({ error: 'Access denied' });

  const { text, images, files, video, isAI } = req.body;
  const userId = isAI ? null : req.user.id;
  const r = db.prepare(`
    INSERT INTO messages (room_id, user_id, text, images, files, video, is_ai, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(roomId, userId, text||'', JSON.stringify(images||[]), JSON.stringify(files||[]), video||null, isAI?1:0, Date.now()/1000);

  const user = isAI
    ? { id: null, name: 'Remö AI', role: 'ai', avatar: null }
    : db.prepare('SELECT id,name,role,avatar FROM users WHERE id=?').get(req.user.id);

  const msg = {
    id: r.lastInsertRowid, roomId, userId,
    text: text||'', images: images||[], files: files||[], video: video||null,
    reactions: {}, isAI: !!isAI, edited: false, ts: Date.now(), user
  };

  // Broadcast to all WebSocket clients in this room
  broadcastRoom(roomId, { type: 'new_message', payload: msg });
  res.json(msg);
});

app.put('/api/messages/:id', auth, (req, res) => {
  const id = parseInt(req.params.id);
  const msg = db.prepare('SELECT * FROM messages WHERE id=?').get(id);
  if (!msg) return res.status(404).json({ error: 'Not found' });
  if (msg.user_id !== req.user.id) return res.status(403).json({ error: 'Not your message' });
  const { text } = req.body;
  db.prepare('UPDATE messages SET text=?, edited=1 WHERE id=?').run(text||'', id);
  broadcastRoom(msg.room_id, { type: 'message_edited', payload: { id, text: text||'', roomId: msg.room_id } });
  res.json({ ok: true });
});

app.delete('/api/messages/:id', auth, (req, res) => {
  const id = parseInt(req.params.id);
  const msg = db.prepare('SELECT * FROM messages WHERE id=?').get(id);
  if (!msg) return res.status(404).json({ error: 'Not found' });
  if (msg.user_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  db.prepare('DELETE FROM messages WHERE id=?').run(id);
  broadcastRoom(msg.room_id, { type: 'message_deleted', payload: { id, roomId: msg.room_id } });
  res.json({ ok: true });
});

app.post('/api/messages/:id/react', auth, (req, res) => {
  const id = parseInt(req.params.id);
  const msg = db.prepare('SELECT * FROM messages WHERE id=?').get(id);
  if (!msg) return res.status(404).json({ error: 'Not found' });
  const { emoji } = req.body;
  const reactions = JSON.parse(msg.reactions || '{}');
  if (!reactions[emoji]) reactions[emoji] = [];
  const idx = reactions[emoji].indexOf(req.user.id);
  if (idx >= 0) reactions[emoji].splice(idx, 1);
  else reactions[emoji].push(req.user.id);
  if (reactions[emoji].length === 0) delete reactions[emoji];
  db.prepare('UPDATE messages SET reactions=? WHERE id=?').run(JSON.stringify(reactions), id);
  broadcastRoom(msg.room_id, { type: 'reaction_updated', payload: { id, reactions, roomId: msg.room_id } });
  res.json({ reactions });
});

// ── PRODUCT ROUTES ────────────────────────────────────────────
app.get('/api/products', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM products ORDER BY id').all());
});

app.post('/api/products', auth, (req, res) => {
  if (!['admin','manager'].includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
  const { name, description, tag, emoji, image } = req.body;
  if (!name) return res.status(400).json({ error: 'Name required' });
  const r = db.prepare('INSERT INTO products (name,description,tag,emoji,image) VALUES (?,?,?,?,?)').run(name, description||'', tag||'', emoji||'🧴', image||null);
  const prod = db.prepare('SELECT * FROM products WHERE id=?').get(r.lastInsertRowid);
  broadcast({ type:'product_added', payload: prod });
  res.json(prod);
});

app.put('/api/products/:id', auth, (req, res) => {
  if (!['admin','manager'].includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
  const id = parseInt(req.params.id);
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(id);
  if (!p) return res.status(404).json({ error: 'Not found' });
  const { name, description, tag, emoji, image } = req.body;
  db.prepare('UPDATE products SET name=?,description=?,tag=?,emoji=?,image=? WHERE id=?')
    .run(name||p.name, description??p.description, tag??p.tag, emoji||p.emoji, image!==undefined?image:p.image, id);
  const updated = db.prepare('SELECT * FROM products WHERE id=?').get(id);
  broadcast({ type:'product_updated', payload: updated });
  res.json(updated);
});

app.delete('/api/products/:id', auth, (req, res) => {
  if (!['admin','manager'].includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
  db.prepare('DELETE FROM products WHERE id=?').run(parseInt(req.params.id));
  broadcast({ type:'product_deleted', payload: { id: parseInt(req.params.id) } });
  res.json({ ok: true });
});

// ── CAROUSEL ROUTES ───────────────────────────────────────────
app.get('/api/carousel', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM carousel ORDER BY sort_order, id').all());
});

app.post('/api/carousel', auth, (req, res) => {
  if (!['admin','manager'].includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
  const { title, subtitle, emoji, bg, image } = req.body;
  if (!title) return res.status(400).json({ error: 'Title required' });
  const r = db.prepare('INSERT INTO carousel (title,subtitle,emoji,bg,image) VALUES (?,?,?,?,?)').run(title, subtitle||'', emoji||'🌿', bg||'#0b2212', image||null);
  const slide = db.prepare('SELECT * FROM carousel WHERE id=?').get(r.lastInsertRowid);
  broadcast({ type:'carousel_added', payload: slide });
  res.json(slide);
});

app.delete('/api/carousel/:id', auth, (req, res) => {
  if (!['admin','manager'].includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
  db.prepare('DELETE FROM carousel WHERE id=?').run(parseInt(req.params.id));
  broadcast({ type:'carousel_deleted', payload: { id: parseInt(req.params.id) } });
  res.json({ ok: true });
});

// ── STATS ─────────────────────────────────────────────────────
app.get('/api/stats', auth, (req, res) => {
  res.json({
    users:    db.prepare('SELECT COUNT(*) as c FROM users').get().c,
    rooms:    db.prepare('SELECT COUNT(*) as c FROM rooms').get().c,
    messages: db.prepare('SELECT COUNT(*) as c FROM messages').get().c,
    products: db.prepare('SELECT COUNT(*) as c FROM products').get().c,
  });
});

// ── SEARCH ────────────────────────────────────────────────────
app.get('/api/search', auth, (req, res) => {
  const q = `%${req.query.q || ''}%`;
  const messages = db.prepare(`
    SELECT m.id, m.text, m.room_id, m.created_at, u.name as user_name, r.name as room_name
    FROM messages m
    LEFT JOIN users u ON m.user_id = u.id
    LEFT JOIN rooms r ON m.room_id = r.id
    WHERE m.text LIKE ? AND m.is_ai = 0
    ORDER BY m.created_at DESC LIMIT 10
  `).all(q);
  const users    = db.prepare('SELECT id,name,username,role,avatar FROM users WHERE name LIKE ? OR username LIKE ? LIMIT 10').all(q,q);
  const products = db.prepare('SELECT * FROM products WHERE name LIKE ? OR description LIKE ? LIMIT 10').all(q,q);
  const rooms    = db.prepare('SELECT * FROM rooms WHERE name LIKE ? LIMIT 10').all(q).map(r => ({ ...r, access: JSON.parse(r.access) }));
  res.json({ messages, users, products, rooms });
});

// ── SPA fallback ──────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ── WebSocket server ──────────────────────────────────────────
const wss = new WebSocketServer({ server });

// Map: roomId → Set of ws clients; null key = all clients (global)
const clients = new Map(); // ws → { userId, roomId }

wss.on('connection', (ws, req) => {
  // Expect first message: { type:'auth', token, roomId? }
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'auth') {
      try {
        const user = jwt.verify(msg.token, JWT_SECRET);
        clients.set(ws, { userId: user.id, role: user.role, roomId: msg.roomId || null });
        ws.send(JSON.stringify({ type: 'auth_ok' }));
      } catch {
        ws.send(JSON.stringify({ type: 'auth_error' }));
        ws.close();
      }
      return;
    }

    const info = clients.get(ws);
    if (!info) return; // not authenticated

    if (msg.type === 'join_room') {
      info.roomId = msg.roomId;
    }

    if (msg.type === 'typing') {
      // Broadcast typing indicator to same room
      broadcastRoom(msg.roomId, { type: 'typing', payload: { userId: info.userId, name: msg.name, roomId: msg.roomId } }, ws);
    }
  });

  ws.on('close', () => clients.delete(ws));
  ws.on('error', () => clients.delete(ws));
});

// Send to all authenticated clients
function broadcast(data) {
  const msg = JSON.stringify(data);
  for (const [ws, info] of clients) {
    if (ws.readyState === WebSocket.OPEN && info) {
      ws.send(msg);
    }
  }
}

// Send to clients in a specific room (optionally exclude sender)
function broadcastRoom(roomId, data, exclude = null) {
  const msg = JSON.stringify(data);
  for (const [ws, info] of clients) {
    if (ws === exclude) continue;
    if (ws.readyState === WebSocket.OPEN && info && info.roomId === roomId) {
      ws.send(msg);
    }
  }
  // Also send to global listeners (roomId = null means they want all events)
  for (const [ws, info] of clients) {
    if (ws === exclude) continue;
    if (ws.readyState === WebSocket.OPEN && info && info.roomId === null) {
      ws.send(msg);
    }
  }
}

// ── Start ─────────────────────────────────────────────────────
server.listen(PORT, () => {
  console.log(`\n🌿 Remö Intranet running on http://localhost:${PORT}`);
  console.log(`   JWT_SECRET: ${JWT_SECRET === 'remo-secret-change-in-production' ? '⚠️  default (set JWT_SECRET env var)' : '✅ custom'}`);
  console.log(`   Database:   ${DB_PATH}\n`);
});
