const $ = q => document.querySelector(q), list = $('#list');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
let token = localStorage.token, socket, me, room = '#general', msgs = [], saved = [], people = [], emoji = {}, view = 'chat', reply = '';
document.documentElement.dataset.theme = localStorage.theme || 'light';
document.querySelectorAll('[data-auth]').forEach(b => b.onclick = async () => {
  const r = await fetch('/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: b.dataset.auth, username: $('#user').value, email: $('#email').value, password: $('#pass').value }) });
  const d = await r.json(); if (!r.ok) return $('#err').textContent = d.error;
  localStorage.token = token = d.token; start();
});
const upload = async f => { if (!f) return ''; const r = await fetch(`/upload?token=${token}&name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f }); if (!r.ok) { alert('Upload failed (limit 200 MB).'); return ''; } return (await r.json()).url; };
const rich = t => esc(t).replace(/:(\w+):/g, (m, n) => Object.hasOwn(emoji, n) ? `<img class="em ${t === m ? 'sticker' : ''}" src="${emoji[n]}" alt="${m}">` : m);
const media = m => !m.file ? '' : /\.(png|jpe?g|gif|webp)$/.test(m.file) ? `<img src="${m.file}">` : /\.(mp4|webm)$/.test(m.file) ? `<video controls src="${m.file}"></video>` : `<a href="${m.file}" download="${esc(m.fname)}">${esc(m.fname)}</a>`;
function render() {
  const shown = view === 'saved' ? saved : msgs.filter(m => view !== 'pins' || m.pinned);
  $('#title').textContent = view === 'saved' ? 'Saved Notes' : (room[0] === '#' ? room : '@' + room.split(':').slice(1).find(n => n !== me)) + (view === 'pins' ? ' pins' : '');
  list.innerHTML = shown.map(m => { const u = people.find(p => p.name === m.from) || {};
    return `<div class="msg" data-id="${m.id}" data-room="${esc(m.room)}">${m.reply ? `<small>Replying to ${esc(m.reply)}</small><br>` : ''}
    <span data-who="${esc(m.from)}">${u.avatar ? `<img class="av" src="${u.avatar}">` : ''}<b style="border-bottom:3px solid ${u.color || 'transparent'}">${esc(m.from)}</b></span>${u.badge ? `<span class="tag">${esc(u.badge)}</span>` : ''} <small>${new Date(m.at).toLocaleString()}</small>
    <div>${rich(m.text)}</div>${media(m)}<div class="acts">${Object.entries(m.reacts).map(([e, a]) => `<button data-a="react" data-e="${esc(e)}">${rich(e)} ${a.length}</button>`).join('')}<button data-a="reply">Reply</button><button data-a="add">React</button><button data-a="pin">${m.pinned ? 'Unpin' : 'Pin'}</button><button data-a="save">${saved.some(x => x.id === m.id) ? 'Unsave' : 'Save'}</button></div></div>`; }).join('') || '<p>Nothing here yet.</p>';
}
function nav() {
  const item = (r, label) => `<button data-room="${r}" class="${r === room ? 'on' : ''}">${label}</button>`;
  $('#channels').innerHTML = channels.map(c => item('#' + c, '# ' + c)).join('');
  $('#dms').innerHTML = people.filter(p => p.name !== me).map(p => item('dm:' + [me, p.name].sort().join(':'), `${p.online ? { online: '🟢', idle: '🌙', dnd: '⛔' }[p.status] || '🟢' : '⚪'} ${esc(p.name)}${p.activity ? `<br><small>${esc(p.activity)}</small>` : ''}`)).join('');
}
let channels = [], typingTimer;
function open(r) { room = r; view = 'chat'; msgs = []; reply = ''; $('#replying').textContent = ''; $('nav').classList.remove('open'); nav(); socket.emit('history', r); }
function start() {
  socket = io({ auth: { token } });
  socket.on('connect_error', e => { if (e.message === 'auth') { delete localStorage.token; location.reload(); } });
  socket.on('hello', d => { me = d.name; channels = d.channels; saved = d.saved; $('#auth').hidden = true; $('#app').hidden = false; $('#pad').value = localStorage['pad_' + me] || ''; hang(); open(room); });
  socket.on('state', d => { people = d.people; emoji = d.emoji; nav(); render(); });
  socket.on('history', d => { if (d.room === room) { msgs = d.list; render(); list.scrollTop = list.scrollHeight; } });
  socket.on('msg', m => { if (m.room === room) { msgs.push(m); render(); if (view === 'chat') list.scrollTop = list.scrollHeight; } });
  socket.on('update', m => { msgs = msgs.map(x => x.id === m.id ? m : x); render(); });
  socket.on('saved', s => { saved = s; render(); });
  socket.on('typing', d => { if (d.room !== room || d.name === me) return; $('#typing').textContent = d.name + ' is typing…'; clearTimeout(typingTimer); typingTimer = setTimeout(() => $('#typing').textContent = '', 2000); });
  socket.on('ring', d => { if (d.name !== me) $('#typing').textContent = `${d.name} joined a call in ${d.room[0] === '#' ? d.room : 'your DM'}`; });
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
$('nav').onclick = e => { const b = e.target.closest('[data-room]'); if (b) open(b.dataset.room); };
$('#composer').onsubmit = e => { e.preventDefault(); const text = $('#text').value.trim(); if (!text) return; socket.emit('send', { room, text, reply }); $('#text').value = reply = ''; $('#replying').textContent = ''; view = 'chat'; render(); };
$('#file').onchange = async e => { const f = e.target.files[0], to = room, file = await upload(f); if (file) socket.emit('send', { room: to, file, fname: f.name }); e.target.value = ''; };
$('#text').oninput = () => socket.emit('typing', room);
list.onclick = e => {
  const b = e.target.closest('[data-a]'), box = e.target.closest('.msg'); if (!box) return;
  const m = [...msgs, ...saved].find(x => x.id === box.dataset.id), who = e.target.closest('[data-who]');
  if (who) { const u = people.find(p => p.name === m.from); if (u?.banner && !box.querySelector('.banner')) box.insertAdjacentHTML('afterbegin', `<div class="banner" style="background-image:url(${u.banner})"></div>`); return; }
  if (!b) return;
  let type = b.dataset.a, em = b.dataset.e;
  if (type === 'reply') { reply = `${m.from}: ${m.text.slice(0, 60)}`; $('#replying').textContent = 'Replying to ' + reply; return $('#text').focus(); }
  if (type === 'add') { b.parentNode.querySelector('.pick')?.remove(); b.insertAdjacentHTML('afterend', `<span class="pick">${['👍', '❤️', '😂', '🎉', '😮', '😢', ...Object.keys(emoji).map(n => `:${n}:`)].map(x => `<button data-a="react" data-e="${x}">${rich(x)}</button>`).join('')}</span>`); return; }
  socket.emit('act', { room: m.room, id: m.id, type, emoji: em });
};
$('#pins').onclick = () => { view = view === 'pins' ? 'chat' : 'pins'; render(); };
$('#savedBtn').onclick = () => { view = 'saved'; $('nav').classList.remove('open'); render(); };
$('#menu').onclick = () => $('nav').classList.toggle('open');
$('#notesBtn').onclick = () => $('#notes').classList.toggle('open');
$('#pad').oninput = e => localStorage['pad_' + me] = e.target.value;
$('#theme').onclick = () => { const t = ['light', 'dark', 'blue', 'mint'], n = t[(t.indexOf(document.documentElement.dataset.theme) + 1) % 4]; document.documentElement.dataset.theme = localStorage.theme = n; };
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
