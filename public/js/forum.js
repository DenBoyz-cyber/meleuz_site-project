const socket = io();

const chatEl = document.getElementById('chat');
const userInput = document.getElementById('username');
const msgInput = document.getElementById('message');
const sendBtn = document.getElementById('send');

function esc(s){ return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'); }
function addMsg(m){
  const div = document.createElement('div');
  div.className = 'card';
  div.innerHTML = `<div class="small"><strong>${esc(m.user)}</strong> <span style="color:#999">(${new Date(m.timestamp).toLocaleString()})</span></div><div>${esc(m.text)}</div>`;
  chatEl.appendChild(div);
  chatEl.scrollTop = chatEl.scrollHeight;
}

socket.on('init_messages', msgs => { chatEl.innerHTML=''; msgs.forEach(addMsg); });
socket.on('new_message', m => addMsg(m));
socket.on('message_updated', m => {
  // find message by id in chat and update text (best-effort: match by timestamp/user/text)
  // simpler: refresh messages via fetch
  fetch('/api/messages').then(r=>r.json()).then(arr=>{ chatEl.innerHTML=''; arr.forEach(addMsg); });
});

sendBtn && sendBtn.addEventListener('click', ()=>{
  const user = (userInput && userInput.value) ? userInput.value.trim().slice(0,50) : 'Гость';
  const text = msgInput.value.trim();
  if(!text) return;
  socket.emit('send_message', { user, text });
  msgInput.value='';
});

// gallery lightbox
document.addEventListener('click', (e)=>{
  if(e.target.matches('.gallery img')){
    const imgs = Array.from(document.querySelectorAll('.gallery img'));
    const srcs = imgs.map(i=>i.src);
    const idx = srcs.indexOf(e.target.src);
    openLightbox(srcs, idx);
  }
});

function openLightbox(list, idx){
  let box = document.querySelector('.lightbox');
  if(!box){
    box = document.createElement('div'); box.className='lightbox';
    box.innerHTML = '<div class="prev nav">&#10094;</div><img><div class="next nav">&#10095;</div>';
    document.body.appendChild(box);
    box.querySelector('.prev').addEventListener('click', ()=>{ show(--box._idx); });
    box.querySelector('.next').addEventListener('click', ()=>{ show(++box._idx); });
    box.addEventListener('click', (ev)=>{ if(ev.target === box) box.style.display='none'; });
  }
  box._list = list; box._idx = idx;
  function show(i){
    if(i<0) i = list.length-1;
    if(i>=list.length) i = 0;
    box._idx = i;
    box.querySelector('img').src = list[i];
    box.style.display = 'flex';
  }
  show(idx);
}

// update gallery realtime
fetch('/api/content').then(r=>r.json()).then(d=>{
  const g = document.querySelector('.gallery');
  if(g && d.gallery){ g.innerHTML=''; d.gallery.forEach(u=>{ const img = document.createElement('img'); img.src = u; g.appendChild(img); }); }
});
socket.on('gallery_updated', gallery => {
  const g = document.querySelector('.gallery');
  if(g){ g.innerHTML=''; gallery.forEach(u=>{ const img = document.createElement('img'); img.src = u; g.appendChild(img); }); }
});
