const $ = q => document.querySelector(q), list = $('#list');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const EMOJI = '😀 😂 🤣 😊 😍 😎 🤔 😭 😡 🥺 😴 🤯 💀 👀 👍 👎 👏 🙏 💪 🔥 ✨ 🎉 ❤️ 💔 💯 ✅ ❌ 🎮 🎵 👋'.split(' ');
const THEMES = 'Midnight,121214,0b0b0d,222327,5865f2|Ash,313338,2b2d31,404249,5865f2|OLED,000000,000000,161616,5865f2|Notes,fef9e7,fbf1cc,ffffff,fbc02d|Snow,ffffff,f2f3f5,ebedef,5865f2|Pastel Blue,eaf3fc,d8eafa,ffffff,4a90e2|Mint,eaf8f0,d8f1e3,ffffff,2fae72|Sakura,fff0f5,ffdde9,ffffff,e5648e|Lavender,f4f0ff,e7dfff,ffffff,8b6cf0|Peach,fff3ea,ffe4d1,ffffff,f2854a|Sand,f5efe0,eadfc6,fffaf0,b08940|Ember,1c1210,130b0a,2e1d19,ff6b35|Forest,102018,0a1710,1b3226,3fbf7f|Ocean,0b1b2b,071421,142c44,2ea8e6|Grape,1d1230,140b24,2e1f48,a66bff|Cherry,240d14,19070d,3a1822,ff4d6d|Slate,1e2430,161b25,2c3444,7aa2f7|Coffee,231a15,1a120e,362920,c89b6d|Neon,0a0a12,050509,16162a,00e5a0|Sunset,2a1430,1f0d26,421f45,ff8a5c|Bubblegum,2b1026,1f0a1b,43193a,ff66c4|Gold,17140a,100e06,28230f,e6b800|Mono,1a1a1a,111111,2a2a2a,9a9a9a'.split('|').map(t => t.split(','));
function theme(n) { const t = THEMES.find(x => x[0] === n) || THEMES[0], c = i => '#' + t[i], r = document.documentElement.style; ['bg', 'side', 'card', 'accent'].forEach((k, i) => r.setProperty('--' + k, c(i + 1))); r.setProperty('--ink', parseInt(t[1].slice(0, 2), 16) > 128 ? '#1f1f1f' : '#e4e5e8'); localStorage.theme = t[0]; }
theme(localStorage.theme);
let token = localStorage.token, socket, me, room = '', msgs = [], saved = [], people = [], emoji = {}, view = 'chat', reply = '', servers = [], friends = [], requests = [], gallery = [], last = {}, sid = '', typingTimer;
document.querySelectorAll('[data-auth]').forEach(b => b.onclick = async () => {
  const r = await fetch('/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: b.dataset.auth, username: $('#user').value, email: $('#email').value, password: $('#pass').value }) });
  const d = await r.json(); if (!r.ok) return $('#err').textContent = d.error;
  localStorage.token = token = d.token; start();
});
const upload = async f => { if (!f) return ''; const r = await fetch(`/upload?token=${token}&name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f }); if (!r.ok) { alert(r.status === 422 ? 'Image blocked by moderation.' : 'Upload failed (limit 200 MB).'); return ''; } return (await r.json()).url; };
const rich = t => esc(t).replace(/:(\w+):/g, (m, n) => Object.hasOwn(emoji, n) ? `<img class="em ${t === m ? 'sticker' : ''}" src="${emoji[n]}" alt="${m}">` : m);
const media = m => !m.file ? '' : /\.(png|jpe?g|gif|webp)$/.test(m.file) ? `<img class="pic" src="${m.file}">` : /\.(mp4|webm)$/.test(m.file) ? `<video controls src="${m.file}"></video>` : `<a href="${m.file}" download="${esc(m.fname)}">${esc(m.fname)}</a>`;
const user = n => people.find(p => p.name === n) || { name: n };
const other = r => r.split(':').slice(1).find(n => n !== me);
const label = r => !r ? '' : r.startsWith('dm:') ? other(r) : (r[0] === 'v' ? '🔊 ' : '# ') + r.split(':')[2];
const dm = n => 'dm:' + [me, n].sort().join(':');
const pfp = (n, dot) => { const u = user(n); return `<span class="pf" data-who="${esc(n)}">${u.avatar ? `<img class="av" src="${u.avatar}">` : `<span class="av" style="background:hsl(${[...n].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 360} 55% 45%)">${esc(n[0].toUpperCase())}</span>`}${dot ? `<i class="dot ${u.online ? u.status : 'off'}"></i>` : ''}</span>`; };
const tags = n => { const u = user(n); return [u.tag, u.badge].filter(Boolean).map(t => `<span class="tag">${esc(t)}</span>`).join(''); };
const ago = t => { const m = (Date.now() - t) / 60000; return m < 60 ? Math.max(1, m | 0) + 'm' : m < 1440 ? (m / 60 | 0) + 'h' : (m / 1440 | 0) + 'd'; };
const btn = (act, text, v = '', cls = '') => `<button data-act="${act}" data-v="${esc(v)}" class="${cls}">${text}</button>`;
function nav() {
  const v = servers.find(x => x.id === sid); if (!v) sid = '';
  const icon = x => x.icon ? `<img src="${x.icon}">` : esc(x.name.slice(0, 2));
  $('#rail').innerHTML = btn('server', '💬', '', v ? '' : 'on') + '<hr>' + servers.map(x => btn('server', icon(x), x.id, x.id === sid ? 'on' : '')).join('') + btn('add', '+');
  const chan = (r, t) => btn('open', t, r, 'row' + (r === room ? ' on' : ''));
  const owner = v?.owner === me;
  $('#side').innerHTML = v
    ? `<h2>${btn('serverSettings', esc(v.name) + ' ›', '', 'plain')}</h2><div class="bar">${btn('invite', 'Invite friends', '', 'grow')}</div><h4>Text channels</h4>${v.channels.map(c => chan(`s:${v.id}:${c}`, '# ' + esc(c))).join('')}<h4>Voice channels</h4>${(v.voice || []).map(c => chan(`v:${v.id}:${c}`, '🔊 ' + esc(c))).join('')}`
    : `<h2>Messages</h2><div class="bar">${btn('friends', 'Add Friends' + (requests.length ? ` (${requests.length})` : ''), '', 'grow')}${btn('add', '+', '', 'gold')}</div>` + [...friends].sort((a, b) => (last[dm(b)]?.at || 0) - (last[dm(a)]?.at || 0)).map(n => { const m = last[dm(n)];
      return `<button class="row" data-act="open" data-v="${dm(n)}">${pfp(n, 1)}<span class="grow"><b>${esc(n)}</b>${tags(n)}<small>${m ? (m.from === me ? 'You: ' : '') + esc(m.text || 'Sent a file') : esc(user(n).activity || '')}</small></span><small>${m ? ago(m.at) : ''}</small></button>`; }).join('');
  if (me) $('#mebar').innerHTML = `${pfp(me, 1)}<span class="grow"><b>${esc(me)}</b>${tags(me)}<small>${esc(user(me).activity || user(me).status || '')}</small></span>${btn('settings', '⚙️')}`;
}
function render() {
  const shown = view === 'saved' ? saved : msgs.filter(m => view !== 'pins' || m.pinned);
  $('#title').innerHTML = view === 'saved' ? 'Saved Notes' : (room.startsWith('dm:') ? pfp(other(room), 1) : '') + esc(label(room)) + (view === 'pins' ? ' pins' : '');
  $('#text').placeholder = 'Message ' + (room.startsWith('dm:') ? '@' : '') + label(room);
  let prev = {};
  list.innerHTML = shown.map(m => { const day = new Date(m.at).toDateString(), split = day !== new Date(prev.at || 0).toDateString(), head = split || m.from !== prev.from || m.at - prev.at > 420000 || m.reply; prev = m;
    return `${split ? `<div class="day">${day}</div>` : ''}<div class="msg ${head ? 'head' : ''}" data-id="${m.id}">${head ? pfp(m.from) : '<span class="pf"></span>'}<div class="grow">${m.reply ? `<small>↪ ${esc(m.reply)}</small>` : ''}${head ? `<b data-who="${esc(m.from)}" style="color:${user(m.from).color || 'inherit'}">${esc(m.from)}</b>${tags(m.from)} <small class="time">${new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>` : ''}<div>${rich(m.text)}</div>${media(m)}${Object.entries(m.reacts).map(([e, a]) => `<button data-a="react" data-e="${esc(e)}">${rich(e)} ${a.length}</button>`).join('')}<div class="acts">${['reply', 'add', 'pin', 'save'].map((a, i) => `<button data-a="${a}">${['Reply', 'React', 'Pin', 'Save'][i]}</button>`).join('')}</div></div></div>`; }).join('') || '<p>Say hi 👋</p>';
}
function open(r) { room = r; view = 'chat'; msgs = []; reply = ''; $('#replying').textContent = $('#typing').textContent = ''; $('#app').classList.add('inchat'); $('#voice').hidden = $('#video').hidden = false; nav(); render(); socket.emit('history', r); }
function start() {
  socket = io({ auth: { token } });
  socket.on('connect_error', e => { if (e.message === 'auth') { delete localStorage.token; location.reload(); } });
  socket.on('hello', d => { me = d.name; saved = d.saved; $('#auth').hidden = true; $('#app').hidden = false; $('#pad').value = localStorage['pad_' + me] || ''; hang(); if (room) socket.emit('history', room); });
  socket.on('state', d => { ({ people, emoji, servers, friends, requests, gallery, last } = d); nav(); if (room) render(); });
  socket.on('notice', t => alert(t));
  socket.on('history', d => { if (d.room === room) { msgs = d.list; render(); list.scrollTop = list.scrollHeight; } });
  socket.on('msg', m => { if (m.room.startsWith('dm:')) { last[m.room] = m; nav(); } if (m.room === room) { msgs.push(m); render(); if (view === 'chat') list.scrollTop = list.scrollHeight; } });
  socket.on('update', m => { msgs = msgs.map(x => x.id === m.id ? m : x); render(); });
  socket.on('saved', x => { saved = x; render(); });
  socket.on('typing', d => { if (d.room !== room || d.name === me) return; $('#typing').textContent = d.name + ' is typing…'; clearTimeout(typingTimer); typingTimer = setTimeout(() => $('#typing').textContent = '', 2000); });
  socket.on('ring', d => { if (d.name !== me) $('#typing').textContent = `${d.name} joined a call in ${label(d.room)}`; });
  socket.on('peers', ids => ids.forEach(id => peer(id)));
  socket.on('left', drop);
  socket.on('sig', async d => { if (!local) return; const p = peer(d.from);
    try {
      if (d.desc) { const clash = d.desc.type === 'offer' && (p.making || p.pc.signalingState !== 'stable'); p.ignore = clash && socket.id > d.from; if (p.ignore) return;
        await p.pc.setRemoteDescription(d.desc);
        if (d.desc.type === 'offer') { await p.pc.setLocalDescription(); socket.emit('sig', { to: d.from, desc: p.pc.localDescription }); } }
      else if (d.ice) await p.pc.addIceCandidate(d.ice).catch(e => { if (!p.ignore) throw e; });
    } catch (e) { console.error(e); } });
}
/* calls: one WebRTC connection per other person (mesh, best for up to ~5) */
let local, screen, peers = {};
function tile(stream, key, muted) { let v = document.getElementById(key); if (!v) { v = document.createElement('video'); v.id = key; v.autoplay = v.playsInline = v.controls = true; $('#videos').append(v); } v.muted = muted; v.srcObject = stream; }
function peer(id) {
  if (peers[id]) return peers[id];
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }), p = peers[id] = { pc };
  pc.onnegotiationneeded = async () => { try { p.making = true; await pc.setLocalDescription(); socket.emit('sig', { to: id, desc: pc.localDescription }); } finally { p.making = false; } };
  pc.onicecandidate = e => e.candidate && socket.emit('sig', { to: id, ice: e.candidate });
  pc.ontrack = e => { const s = e.streams[0], key = id + s.id; tile(s, key); s.onremovetrack = () => { if (!s.getTracks().length) document.getElementById(key)?.remove(); }; };
  local.getTracks().forEach(t => pc.addTrack(t, local));
  screen?.getTracks().forEach(t => pc.addTrack(t, screen));
  return p;
}
function drop(id) { peers[id]?.pc.close(); delete peers[id]; document.querySelectorAll(`[id^="${id}"]`).forEach(v => v.remove()); }
async function call(withVideo) {
  if (!room) return;
  hang();
  try { local = await navigator.mediaDevices.getUserMedia({ audio: true, video: withVideo }); } catch { return alert('Allow microphone/camera access. Calls need HTTPS or localhost.'); }
  $('#call').hidden = false; tile(local, 'mine', true); socket.emit('join', room);
}
function stopShare() { if (!screen) return; screen.getTracks().forEach(t => { t.stop(); Object.values(peers).forEach(p => p.pc.getSenders().filter(s => s.track === t).forEach(s => p.pc.removeTrack(s))); }); screen = null; $('#myscreen')?.remove(); $('#share').textContent = 'Share screen'; }
function hang() { stopShare(); Object.keys(peers).forEach(drop); local?.getTracks().forEach(t => t.stop()); local = null; $('#videos').innerHTML = ''; $('#call').hidden = true; socket?.emit('leave'); }
$('#voice').onclick = () => call(false); $('#video').onclick = () => call(true); $('#hang').onclick = hang;
$('#mute').onclick = e => local?.getAudioTracks().forEach(t => { t.enabled = !t.enabled; e.target.textContent = t.enabled ? 'Mute' : 'Unmute'; });
$('#cam').onclick = () => local?.getVideoTracks().forEach(t => t.enabled = !t.enabled);
$('#share').onclick = async () => {
  if (screen) return stopShare();
  const hd = $('#hd').checked;
  try { screen = await navigator.mediaDevices.getDisplayMedia({ video: { width: { ideal: hd ? 1920 : 1280 }, height: { ideal: hd ? 1080 : 720 }, frameRate: { ideal: hd ? 60 : 30 } }, audio: true }); } catch { return; }
  tile(screen, 'myscreen', true); $('#share').textContent = 'Stop sharing';
  screen.getVideoTracks()[0].onended = stopShare;
  Object.values(peers).forEach(p => screen.getTracks().forEach(t => p.pc.addTrack(t, screen)));
};
const sheet = html => { $('#sheet').innerHTML = btn('close', '✕') + html; if (!$('#sheet').open) $('#sheet').showModal(); };
const input = (id, hint, val = '') => `<input id="${id}" placeholder="${hint}" value="${esc(val)}">`;
const file = (id, t) => `<label>${t} <input type="file" id="${id}" accept="image/*"></label>`;
function profile(n) { const u = user(n);
  sheet(`<div class="banner" style="background:${u.banner ? `url(${u.banner}) center/cover` : u.color || 'var(--card)'}"></div><div class="big">${pfp(n, 1)}</div><h2>${esc(n)}</h2><div>${esc(u.pronouns || '')} ${tags(n)}</div><p>${esc(u.activity || '')}</p><p>${esc(u.about || '')}</p>`
    + (n === me ? btn('edit', '✏️ Edit Profile', '', 'gold') : friends.includes(n) ? btn('open', 'Message', dm(n), 'gold') : btn('friend', requests.includes(n) ? 'Accept friend request' : 'Add friend', n, 'gold'))); }
const act = {
  close: () => $('#sheet').close(),
  server: v => { sid = v; nav(); },
  open: r => { $('#sheet').close(); open(r); if (r[0] === 'v') call(false); },
  friends: () => sheet('<h2>Add Friends</h2>' + input('fname', 'Username') + btn('sendFriend', 'Send request', '', 'gold') + requests.map(n => btn('friend', 'Accept ' + esc(n), n)).join('')),
  sendFriend: () => act.friend($('#fname').value),
  friend: n => { socket.emit('friend', n); $('#sheet').close(); },
  add: () => sheet('<h2>Add a server</h2>' + input('sname', 'Server name') + btn('create', 'Create', '', 'gold') + input('code', 'Invite code') + btn('join', 'Join')),
  create: () => { socket.emit('newServer', $('#sname').value); $('#sheet').close(); },
  join: () => { socket.emit('joinServer', $('#code').value); $('#sheet').close(); },
  invite: () => sheet(`<h2>Invite friends</h2><p>Send them this code:</p><h2>${servers.find(x => x.id === sid).code}</h2>`),
  serverSettings: () => { const v = servers.find(x => x.id === sid), own = v.owner === me;
    sheet(`<h2>Server settings</h2>` + (own ? `${input('vname', 'Name', v.name)}${input('vtag', 'Server tag (4 letters)', v.tag)}${file('vicon', 'Icon')}${btn('saveServer', 'Save', '', 'gold')}<h4>Channels</h4>${input('cname', 'new-channel')}${btn('addText', 'Add text channel')}${btn('addVoice', 'Add voice channel')}${v.channels.map(c => btn('delText', 'Delete # ' + esc(c), c)).join('')}${(v.voice || []).map(c => btn('delVoice', 'Delete 🔊 ' + esc(c), c)).join('')}` : '')
      + (v.tag ? btn('wear', `Wear the ${esc(v.tag)} tag`) : '') + btn('leave', own ? 'Delete server' : 'Leave server', '', 'red')); },
  saveServer: async () => { socket.emit('editServer', { sid, name: $('#vname').value, tag: $('#vtag').value, icon: await upload($('#vicon').files[0]) }); $('#sheet').close(); },
  addText: () => { socket.emit('newChannel', { sid, name: $('#cname').value }); $('#sheet').close(); },
  addVoice: () => { socket.emit('newChannel', { sid, name: $('#cname').value, voice: true }); $('#sheet').close(); },
  delText: n => { if (sure()) socket.emit('delChannel', { sid, name: n }); $('#sheet').close(); },
  delVoice: n => { if (sure()) socket.emit('delChannel', { sid, name: n, voice: true }); $('#sheet').close(); },
  wear: () => { socket.emit('profile', { tagServer: sid }); $('#sheet').close(); },
  leave: () => { if (sure()) { socket.emit('leaveServer', sid); sid = ''; room = ''; $('#sheet').close(); } },
  settings: () => sheet('<h2>Settings</h2>' + btn('profile', 'My profile', me) + btn('saved', 'Saved Notes') + btn('notes', 'Scratchpad') + '<h4>Themes</h4><div class="themes">' + THEMES.map(t => `<button data-act="theme" data-v="${t[0]}" style="background:#${t[1]};color:#${t[4]};border:2px solid #${t[4]}">${t[0]}</button>`).join('') + '</div>' + btn('logout', 'Log out', '', 'red')),
  theme: n => theme(n),
  profile: n => profile(n),
  saved: () => { $('#sheet').close(); view = 'saved'; $('#app').classList.add('inchat'); render(); },
  notes: () => { $('#sheet').close(); $('#notes').classList.add('open'); },
  logout: () => { delete localStorage.token; location.reload(); },
  edit: () => { const u = user(me); sheet(`<h2>Edit profile</h2><select id="status">${['online', 'idle', 'dnd'].map(x => `<option ${x === u.status ? 'selected' : ''}>${x}</option>`).join('')}</select>${input('activity', 'Custom status', u.activity)}${input('pronouns', 'Pronouns', u.pronouns)}${input('about', 'About me', u.about)}${input('badge', 'Badge', u.badge)}<label>Color <input type="color" id="color" value="${u.color || '#5865f2'}"></label>${file('avatar', 'Avatar')}${file('banner', 'Banner')}${input('ename', 'New emoji name')}${file('efile', 'Emoji image')}${btn('saveProfile', 'Save', '', 'gold')}`); },
  saveProfile: async () => { const p = {}; for (const k of ['status', 'activity', 'pronouns', 'about', 'badge', 'color']) p[k] = $('#' + k).value; for (const k of ['avatar', 'banner']) p[k] = await upload($('#' + k).files[0]); socket.emit('profile', p);
    const url = await upload($('#efile').files[0]); if (url) socket.emit('emoji', { name: $('#ename').value.trim(), url }); $('#sheet').close(); }
};
let armed = 0;
const sure = () => confirm('Are you sure?');
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) return act[b.dataset.act](b.dataset.v);
  const who = e.target.closest('#list [data-who], #title [data-who], #mebar [data-who]'); if (who) profile(who.dataset.who); });
$('#back').onclick = () => { $('#app').classList.remove('inchat'); };
$('#notesClose').onclick = () => $('#notes').classList.remove('open');
$('#pad').oninput = e => localStorage['pad_' + me] = e.target.value;
$('#pins').onclick = () => { view = view === 'pins' ? 'chat' : 'pins'; render(); };
$('#emojiBtn').onclick = () => { const p = $('#picker'); p.hidden = !p.hidden; p.innerHTML = [...EMOJI, ...Object.keys(emoji).map(n => `:${n}:`)].map(x => `<button data-em="${x}">${rich(x)}</button>`).join('') + gallery.map(u => `<button data-img="${u}"><img src="${u}" height="60"></button>`).join('') + '<label class="btn">Add reaction image<input type="file" accept="image/*" hidden></label>'; };
$('#picker').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.em) $('#text').value += b.dataset.em; else socket.emit('send', { room, file: b.dataset.img, reply }); $('#picker').hidden = true; };
$('#picker').onchange = async e => { const f = await upload(e.target.files[0]); if (f) socket.emit('gallery', f); $('#picker').hidden = true; };
$('#composer').onsubmit = e => { e.preventDefault(); const text = $('#text').value.trim(); if (!text || !room) return; socket.emit('send', { room, text, reply }); $('#text').value = reply = ''; $('#replying').textContent = ''; view = 'chat'; render(); };
$('#file').onchange = async e => { const f = e.target.files[0], to = room, url = await upload(f); if (url) socket.emit('send', { room: to, file: url, fname: f.name }); e.target.value = ''; };
$('#text').oninput = () => socket.emit('typing', room);
list.onclick = e => { const box = e.target.closest('.msg'); if (!box || e.target.closest('[data-who]')) return;
  const b = e.target.closest('[data-a]'), m = [...msgs, ...saved].find(x => x.id === box.dataset.id);
  if (!b) return box.classList.toggle('sel');
  let type = b.dataset.a, em = b.dataset.e;
  if (type === 'reply') { reply = `${m.from}: ${m.text.slice(0, 60)}`; $('#replying').textContent = 'Replying to ' + reply; return $('#text').focus(); }
  if (type === 'add') { b.insertAdjacentHTML('afterend', [...EMOJI, ...Object.keys(emoji).map(n => `:${n}:`)].map(x => `<button data-a="react" data-e="${x}">${rich(x)}</button>`).join('')); return; }
  socket.emit('act', { room: m.room, id: m.id, type, emoji: em }); };
if (!navigator.mediaDevices?.getDisplayMedia) $('#share').hidden = $('#hd').parentNode.hidden = true;
if (token) start();
