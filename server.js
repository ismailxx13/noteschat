const express = require('express'), http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { Server } = require('socket.io');
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data'), UP = path.join(DIR, 'uploads'), DB = path.join(DIR, 'db.json');
fs.mkdirSync(UP, { recursive: true });
const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : { users: {}, tokens: {}, msgs: {}, emoji: {} };
let timer; const save = () => { clearTimeout(timer); timer = setTimeout(() => fs.writeFileSync(DB, JSON.stringify(db)), 300); };
db.servers ||= {};
const BAD = (process.env.BAD_WORDS || 'kys,kill yourself').split(',');
async function flagged(text, image) {
  if (text && BAD.some(w => new RegExp('\\b' + w.trim() + '\\b', 'i').test(text))) return true;
  if (!process.env.OPENAI_API_KEY || (!text && !image)) return false;
  try {
    const r = await fetch('https://api.openai.com/v1/moderations', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
      body: JSON.stringify({ model: 'omni-moderation-latest', input: image ? [{ type: 'image_url', image_url: { url: image } }] : text }) });
    if (!r.ok) console.error('Moderation error', r.status);
    return !!(await r.json()).results?.[0]?.flagged;
  } catch (e) { console.error(e); return false; }
}
const app = express(), server = http.createServer(app), io = new Server(server);
app.use(express.json()); for (const [route, f] of [['/', 'index.html'], ['/style.css', 'style.css'], ['/app.js', 'app.js']]) app.get(route, (req, res) => res.sendFile(path.join(__dirname, f)));
app.use('/u', express.static(UP, { setHeaders(res, f) {
  res.set('X-Content-Type-Options', 'nosniff');
  if (!/\.(png|jpe?g|gif|webp|mp4|webm|mp3|ogg|wav)$/i.test(f)) res.set('Content-Disposition', 'attachment');
} }));
const hash = (p, s) => crypto.scryptSync(p, s, 32).toString('hex');
const online = () => new Set([...io.sockets.sockets.values()].map(s => s.name));
const people = () => { const on = online(); return Object.entries(db.users).map(([name, u]) => ({ name, ...u.profile, tag: db.servers[u.profile.tagServer]?.members.includes(name) ? db.servers[u.profile.tagServer].tag : '', online: on.has(name) })); };
app.post('/auth', (req, res) => {
  let { mode, username = '', email = '', password = '' } = req.body;
  username = String(username).trim(); email = String(email).trim().toLowerCase(); password = String(password);
  let name = username;
  if (mode === 'guest') name = 'guest_' + crypto.randomBytes(3).toString('hex');
  if (mode === 'login') {
    name = Object.keys(db.users).find(n => n === username || (email && db.users[n].email === email));
    const u = db.users[name];
    if (!u?.hash || hash(password, u.salt) !== u.hash) return res.status(401).json({ error: 'Wrong username or password.' });
  } else {
    if (!/^\w{2,20}$/.test(name) || /^(__proto__|constructor|prototype)$/.test(name)) return res.status(400).json({ error: 'Username: 2-20 letters, numbers or _.' });
    if (Object.hasOwn(db.users, name)) return res.status(400).json({ error: 'That username is taken.' });
    if (mode === 'signup' && (password.length < 6 || !email.includes('@'))) return res.status(400).json({ error: 'Enter an email and a password of 6+ characters.' });
    const salt = crypto.randomBytes(16).toString('hex');
    db.users[name] = { email, salt, hash: mode === 'signup' ? hash(password, salt) : null, saved: [], profile: { status: 'online' } };
  }
  const token = crypto.randomBytes(24).toString('hex'); db.tokens[token] = name; save();
  res.json({ token });
});
app.post('/upload', (req, res) => {
  if (!db.tokens[req.query.token]) return res.sendStatus(401);
  if (+req.headers['content-length'] > 200e6) return res.sendStatus(413);
  const file = crypto.randomUUID() + path.extname(String(req.query.name || '')).toLowerCase().replace(/[^.a-z0-9]/g, '');
  const out = fs.createWriteStream(path.join(UP, file));
  req.pipe(out); out.on('finish', async () => {
    const full = path.join(UP, file), type = /\.(png|jpe?g|gif|webp)$/.exec(file)?.[1];
    if (type && fs.statSync(full).size < 20e6 && await flagged('', `data:image/${type.replace('jpg', 'jpeg')};base64,${fs.readFileSync(full, 'base64')}`)) { fs.unlinkSync(full); return res.sendStatus(422); }
    res.json({ url: '/u/' + file });
  });
});
const has = (o, k) => Object.hasOwn(o, k);
const canUse = (name, room) => {
  if (typeof room !== 'string') return false;
  const [kind, a, b] = room.split(':');
  if (kind === 'v') return has(db.servers, a) && db.servers[a].members.includes(name) && !!db.servers[a].voice?.includes(b);
  if (kind === 's') return has(db.servers, a) && db.servers[a].members.includes(name) && db.servers[a].channels.includes(b);
  return kind === 'dm' && [a, b].includes(name) && !!db.users[name]?.friends?.includes(a === name ? b : a);
};
const emit = (room, ev, data) => { for (const s of io.sockets.sockets.values()) if (canUse(s.name, room)) s.emit(ev, data); };
const url = v => /^\/u\/[\w.-]+$/.test(v) ? v : '';
io.use((s, next) => { s.name = db.tokens[s.handshake.auth.token]; s.name ? next() : next(new Error('auth')); });
io.on('connection', s => {
  const me = () => db.users[s.name];
  const u0 = me(); u0.friends ||= []; u0.requests ||= []; u0.gallery ||= [];
  const sync = () => { const all = people();
    for (const c of io.sockets.sockets.values()) { const u = db.users[c.name];
      const servers = Object.entries(db.servers).filter(([, v]) => v.members.includes(c.name)).map(([id, v]) => ({ id, ...v }));
      const seen = new Set([c.name, ...(u.friends || []), ...(u.requests || []), ...servers.flatMap(v => v.members)]);
      c.emit('state', { people: all.filter(p => seen.has(p.name)), servers, friends: u.friends || [], requests: u.requests || [], last: Object.fromEntries((u.friends || []).map(f => { const r = 'dm:' + [c.name, f].sort().join(':'); return [r, db.msgs[r]?.at(-1)]; })), gallery: u.gallery || [], emoji: db.emoji }); } };
  s.on('friend', n => { n = String(n).trim(); const u = me();
    if (n === s.name || !has(db.users, n)) return s.emit('notice', 'No user with that name.');
    const o = db.users[n]; o.friends ||= []; o.requests ||= [];
    if (u.friends.includes(n)) return s.emit('notice', 'You are already friends.');
    if (u.requests.includes(n)) { u.requests = u.requests.filter(x => x !== n); u.friends.push(n); o.friends.push(s.name); }
    else { if (!o.requests.includes(s.name)) o.requests.push(s.name); s.emit('notice', 'Friend request sent.'); }
    save(); sync(); });
  s.on('newServer', n => { n = String(n).trim().slice(0, 30); if (!n) return; db.servers[crypto.randomBytes(6).toString('hex')] = { name: n, owner: s.name, code: crypto.randomBytes(4).toString('hex'), members: [s.name], channels: ['general'], voice: ['talking'] }; save(); sync(); });
  s.on('joinServer', code => { const v = Object.values(db.servers).find(v => v.code === String(code).trim()); if (!v) return s.emit('notice', 'Invalid invite code.'); if (!v.members.includes(s.name)) v.members.push(s.name); save(); sync(); });
  s.on('newChannel', d => { const v = has(db.servers, d?.sid) && db.servers[d.sid], n = String(d?.name).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20); if (!v || v.owner !== s.name || !n) return; const list = d.voice ? (v.voice ||= []) : v.channels; if (!list.includes(n)) list.push(n); save(); sync(); });
  const owned = d => d && has(db.servers, d.sid) && db.servers[d.sid].owner === s.name && db.servers[d.sid];
  s.on('editServer', async d => { const v = owned(d); if (!v) return; const name = String(d.name).trim().slice(0, 30), tag = String(d.tag).trim().slice(0, 4);
    if (await flagged(name + ' ' + tag)) return s.emit('notice', 'Blocked by moderation.'); if (name) v.name = name; v.tag = tag; if (url(d.icon)) v.icon = d.icon; save(); sync(); });
  s.on('delChannel', d => { const v = owned(d); if (!v) return; const k = d.voice ? 'voice' : 'channels'; v[k] = (v[k] || []).filter(x => x !== d.name); save(); sync(); });
  s.on('leaveServer', sid => { if (!has(db.servers, sid)) return; const v = db.servers[sid]; if (v.owner === s.name) delete db.servers[sid]; else v.members = v.members.filter(n => n !== s.name); save(); sync(); });
  s.on('gallery', f => { if (url(f)) { me().gallery = [...me().gallery, f].slice(-30); save(); sync(); } });
  const leave = () => { if (s.call) { s.to('call' + s.call).emit('left', s.id); s.leave('call' + s.call); s.call = null; } };
  s.emit('hello', { name: s.name, saved: me().saved }); sync();
  s.on('history', room => canUse(s.name, room) && s.emit('history', { room, list: (db.msgs[room] || []).slice(-200) }));
  s.on('send', async d => {
    if (!d || !canUse(s.name, d.room)) return;
    if (await flagged(String(d.text || '').slice(0, 4000))) return s.emit('notice', 'Message blocked by moderation.');
    const m = { id: crypto.randomUUID(), room: d.room, from: s.name, text: String(d.text || '').slice(0, 4000), file: url(d.file), fname: String(d.fname || '').slice(0, 100), reply: String(d.reply || '').slice(0, 100), at: Date.now(), reacts: {} };
    (db.msgs[d.room] ||= []).push(m); save(); emit(d.room, 'msg', m);
  });
  s.on('act', d => {
    if (!d || !canUse(s.name, d.room)) return;
    const m = db.msgs[d.room]?.find(x => x.id === d.id); if (!m) return;
    if (d.type === 'pin') m.pinned = !m.pinned;
    if (d.type === 'save') { const u = me(), i = u.saved.findIndex(x => x.id === m.id); i < 0 ? u.saved.push(m) : u.saved.splice(i, 1); save(); return s.emit('saved', u.saved); }
    if (d.type === 'react') { const e = String(d.emoji).slice(0, 30); const a = new Set(Object.hasOwn(m.reacts, e) ? m.reacts[e] : []); a.has(s.name) ? a.delete(s.name) : a.add(s.name); if (a.size) m.reacts[e] = [...a]; else delete m.reacts[e]; }
    save(); emit(d.room, 'update', m);
  });
  s.on('typing', room => canUse(s.name, room) && emit(room, 'typing', { room, name: s.name }));
  s.on('profile', p => {
    if (!p) return; const o = me().profile;
    for (const k of ['status', 'activity', 'badge', 'pronouns', 'about', 'tagServer']) if (k in p) o[k] = String(p[k]).slice(0, 120);
    for (const k of ['avatar', 'banner']) if (url(p[k])) o[k] = p[k];
    if (/^#[0-9a-f]{6}$/i.test(p.color)) o.color = p.color;
    save(); sync();
  });
  s.on('emoji', d => { if (/^\w{2,20}$/.test(d?.name) && url(d.url)) { db.emoji[d.name] = d.url; save(); sync(); } });
  s.on('join', room => { if (!canUse(s.name, room)) return; leave(); s.call = room;
    s.emit('peers', [...(io.sockets.adapter.rooms.get('call' + room) || [])]); s.join('call' + room);
    emit(room, 'ring', { room, name: s.name }); });
  s.on('leave', leave);
  s.on('sig', d => { if (s.call && io.sockets.sockets.get(d?.to)?.call === s.call) io.to(d.to).emit('sig', { from: s.id, name: s.name, desc: d.desc, ice: d.ice }); });
  s.on('disconnecting', leave); s.on('disconnect', sync);
});
exports.ready = new Promise(r => server.listen(process.env.PORT || 3000, process.env.HOST, r));
