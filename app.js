const EMOJI = '😀 😂 🤣 😊 😍 😎 🤔 😭 😡 🥺 😴 🤯 💀 👀 👍 👎 👏 🙏 💪 🔥 ✨ 🎉 ❤️ 💔 💯 ✅ ❌ 🎮 🎵 🌸'.split(' ');
const $ = q => document.querySelector(q), list = $('#list');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
let token = localStorage.token, socket, me, room = '', msgs = [], saved = [], people = [], emoji = {}, view = 'chat', reply = '';
document.documentElement.dataset.theme = localStorage.theme || 'discord';
document.querySelectorAll('[data-auth]').forEach(b => b.onclick = async () => {
  const r = await fetch('/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: b.dataset.auth, username: $('#user').value, email: $('#email').value, password: $('#pass').value }) });
  const d = await r.json(); if (!r.ok) return $('#err').textContent = d.error;
  localStorage.token = token = d.token; start();
});
const upload = async f => { if (!f) return ''; const r = await fetch(`/upload?token=${token}&name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f }); if (!r.ok) { alert(r.status === 422 ? 'Image blocked by moderation.' : 'Upload failed (limit 200 MB).'); return ''; } return (await r.json()).url; };
const rich = t => esc(t).replace(/:(\w+):/g, (m, n) => Object.hasOwn(emoji, n) ? `<img class="em ${t === m ? 'sticker' : ''}" src="${emoji[n]}" alt="${m}">` : m);
const media = m => !m.file ? '' : /\.(png|jpe?g|gif|webp)$/.test(m.file) ? `<img src="${m.file}">` : /\.(mp4|webm)$/.test(m.file) ? `<video controls src="${m.file}"></video>` : `<a href="${m.file}" download="${esc(m.fname)}">${esc(m.fname)}</a>`;
function render() {
  const shown = view === 'saved' ? saved : msgs.filter(m => view !== 'pins' || m.pinned);
  $('#title').textContent = view === 'saved' ? 'Saved Notes' : label(room) + (view === 'pins' ? ' pins' : '');
  list.innerHTML = shown.map(m => { const u = people.find(p => p.name === m.from) || {};
    return `<div class="msg" data-id="${m.id}" data-room="${esc(m.room)}">${m.reply ? `<small>Replying to ${esc(m.reply)}</small><br>` : ''}
    <span data-who="${esc(m.from)}">${pfp(m.from)}<b style="border-bottom:3px solid ${u.color || 'transparent'}">${esc(m.from)}</b></span>${u.badge ? `<span class="tag">${esc(u.badge)}</span>` : ''} <small>${new Date(m.at).toLocaleString()}</small>
    <div>${rich(m.text)}</div>${media(m)}<div class="acts">${Object.entries(m.reacts).map(([e, a]) => `<button data-a="react" data-e="${esc(e)}">${rich(e)} ${a.length}</button>`).join('')}<button data-a="reply">Reply</button><button data-a="add">React</button><button data-a="pin">${m.pinned ? 'Unpin' : 'Pin'}</button><button data-a="save">${saved.some(x => x.id === m.id) ? 'Unsave' : 'Save'}</button></div></div>`; }).join('') || '<p>Nothing here yet.</p>';
}
const label = r => !r ? 'Add a friend or join a server' : r.startsWith('s:') ? '# ' + r.split(':')[2] : '@' + r.split(':').slice(1).find(n => n !== me);
const pfp = n => { const u = people.find(p => p.name === n) || {}; return u.avatar ? `<img class="av" src="${u.avatar}">` : `<span class="av" style="background:hsl(${[...n].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 360} 55% 45%)">${esc(n[0].toUpperCase())}</span>`; };
const person = n => { const p = people.find(x => x.name === n) || {}; return `${pfp(n)}<i class="dot ${p.online ? p.status : 'off'}"></i> ${esc(n)}${p.activity ? ` <small>${esc(p.activity)}</small>` : ''}`; };
let servers = [], friends = [], requests = [], gallery = [], sid = '', typingTimer;
function nav() {
  const sv = servers.find(v => v.id === sid);
  const item = (r, html) => `<button data-room="${r}" class="${r === room ? 'on' : ''}">${html}</button>`;
  const field = (id, hint) => `<input data-new="${id}" placeholder="${hint} ⏎">`;
  $('#rail').innerHTML = `<button data-sid="" class="${sv ? '' : 'on'}">DM</button>` + servers.map(v => `<button data-sid="${v.id}" title="${esc(v.name)}" class="${v.id === sid ? 'on' : ''}">${esc(v.name.slice(0, 2))}</button>`).join('');
  $('#side').innerHTML = sv
    ? `<h3>${esc(sv.name)}</h3><small>Invite code: <b>${sv.code}</b></small>` + sv.channels.map(c => item(`s:${sv.id}:${c}`, '# ' + esc(c))).join('') + (sv.owner === me ? field('newChannel', 'New channel') : '')
    : field('friend', 'Add friend by username') + field('newServer', 'Create server') + field('joinServer', 'Join with invite code')
      + requests.map(n => `<button data-accept="${esc(n)}">Accept ${esc(n)}</button>`).join('') + '<h3>Friends</h3>' + friends.map(n => item('dm:' + [me, n].sort().join(':'), person(n))).join('');
  $('#members').innerHTML = sv ? `<h3>Members</h3>` + sv.members.map(n => `<div>${person(n)}</div>`).join('') : '';
}
function open(r) { room = r; view = 'chat'; msgs = []; reply = ''; $('#replying').textContent = ''; $('#typing').textContent = ''; $('#drawer').classList.remove('open'); nav(); render(); if (r) socket.emit('history', r); }
function start() {
  socket = io({ auth: { token } });
  socket.on('connect_error', e => { if (e.message === 'auth') { delete localStorage.token; location.reload(); } });
  socket.on('hello', d => { me = d.name; saved = d.saved; $('#auth').hidden = true; $('#app').hidden = false; $('#pad').value = localStorage['pad_' + me] || ''; hang(); open(room); });
  socket.on('state', d => { ({ people, emoji, servers, friends, requests, gallery } = d); nav(); render(); });
  socket.on('notice', t => alert(t));
  socket.on('history', d => { if (d.room === room) { msgs = d.list; render(); list.scrollTop = list.scrollHeight; } });
  socket.on('msg', m => { if (m.room === room) { msgs.push(m); render(); if (view === 'chat') list.scrollTop = list.scrollHeight; } });
  socket.on('update', m => { msgs = msgs.map(x => x.id === m.id ? m : x); render(); });
  socket.on('saved', s => { saved = s; render(); });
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
/* chat actions */
$('#drawer').onclick = e => { const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.room) open(b.dataset.room);
  else if ('sid' in b.dataset) { sid = b.dataset.sid; nav(); }
  else if (b.dataset.accept) socket.emit('friend', b.dataset.accept); };
$('#side').onkeydown = e => { const k = e.target.dataset.new, v = e.target.value.trim(); if (e.key !== 'Enter' || !v) return; socket.emit(k, k === 'newChannel' ? { sid, name: v } : v); e.target.value = ''; };
$('#emojiBtn').onclick = () => { const p = $('#picker'); p.hidden = !p.hidden;
  p.innerHTML = [...EMOJI, ...Object.keys(emoji).map(n => `:${n}:`)].map(x => `<button data-em="${x}">${rich(x)}</button>`).join('')
    + gallery.map(u => `<button data-img="${u}"><img src="${u}" height="60"></button>`).join('') + '<label class="btn">Add reaction image<input type="file" accept="image/*" hidden></label>'; };
$('#picker').onclick = e => { const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.em) $('#text').value += b.dataset.em; else if (room) socket.emit('send', { room, file: b.dataset.img, reply });
  $('#picker').hidden = true; };
$('#picker').onchange = async e => { const f = await upload(e.target.files[0]); if (f) socket.emit('gallery', f); $('#picker').hidden = true; };
$('#composer').onsubmit = e => { e.preventDefault(); const text = $('#text').value.trim(); if (!text || !room) return; socket.emit('send', { room, text, reply }); $('#text').value = reply = ''; $('#replying').textContent = ''; view = 'chat'; render(); };
$('#file').onchange = async e => { const f = e.target.files[0], to = room, file = await upload(f); if (file) socket.emit('send', { room: to, file, fname: f.name }); e.target.value = ''; };
$('#text').oninput = () => socket.emit('typing', room);
list.onclick = e => {
  const b = e.target.closest('[data-a]'), box = e.target.closest('.msg'); if (!box) return;
  const m = [...msgs, ...saved].find(x => x.id === box.dataset.id), who = e.target.closest('[data-who]');
  if (who) { const u = people.find(p => p.name === m.from); if (u?.banner && !box.querySelector('.banner')) box.insertAdjacentHTML('afterbegin', `<div class="banner" style="background-image:url(${u.banner})"></div>`); return; }
  if (!b) return;
  let type = b.dataset.a, em = b.dataset.e;
  if (type === 'reply') { reply = `${m.from}: ${m.text.slice(0, 60)}`; $('#replying').textContent = 'Replying to ' + reply; return $('#text').focus(); }
  if (type === 'add') { b.parentNode.querySelector('.pick')?.remove(); b.insertAdjacentHTML('afterend', `<span class="pick">${[...EMOJI, ...Object.keys(emoji).map(n => `:${n}:`)].map(x => `<button data-a="react" data-e="${x}">${rich(x)}</button>`).join('')}</span>`); return; }
  socket.emit('act', { room: m.room, id: m.id, type, emoji: em });
};
$('#pins').onclick = () => { view = view === 'pins' ? 'chat' : 'pins'; render(); };
$('#savedBtn').onclick = () => { view = 'saved'; $('#drawer').classList.remove('open'); render(); };
$('#menu').onclick = () => $('#drawer').classList.toggle('open');
$('#notesBtn').onclick = () => $('#notes').classList.toggle('open');
$('#pad').oninput = e => localStorage['pad_' + me] = e.target.value;
$('#theme').onclick = () => { const t = ['discord', 'light', 'blue', 'mint'], n = t[(t.indexOf(document.documentElement.dataset.theme) + 1) % 4]; document.documentElement.dataset.theme = localStorage.theme = n; };
$('#meBtn').onclick = () => { const u = people.find(p => p.name === me) || {}; for (const k of ['status', 'activity', 'badge', 'color']) if (u[k]) $('#' + k).value = u[k]; $('#profile').showModal(); };
$('#done').onclick = async () => {
  const p = {}; for (const k of ['status', 'activity', 'badge', 'color']) p[k] = $('#' + k).value;
  for (const k of ['avatar', 'banner']) p[k] = await upload($('#' + k).files[0]);
  socket.emit('profile', p);
  const url = await upload($('#efile').files[0]); if (url) socket.emit('emoji', { name: $('#ename').value.trim(), url });
  $('#profile').close();
};
if (!navigator.mediaDevices?.getDisplayMedia) $('#share').hidden = $('#hd').parentNode.hidden = true;
if (token) start();
