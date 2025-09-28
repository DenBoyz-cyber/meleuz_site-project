const socket = io();
// DOM
const indexAbout = document.getElementById('indexAbout');
const historyContent = document.getElementById('historyContent');
const galleryList = document.getElementById('galleryList');
const chatAdmin = document.getElementById('chatAdmin');

async function loadContent(){
  const r = await fetch('/api/content'); const data = await r.json();
  indexAbout.value = data.index ? (data.index.about||'') : '';
  historyContent.value = data.history ? (data.history.content||'') : '';
  galleryList.innerHTML='';
  (data.gallery||[]).forEach(u=>{
    const img = document.createElement('img'); img.src = u; img.className='img-thumb';
    const del = document.createElement('button'); del.textContent='Удалить'; del.className='button'; del.style.marginLeft='6px';
    del.onclick = async ()=>{ await fetch('/api/delete-photo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:u})}); loadContent(); };
    const wrap = document.createElement('div'); wrap.appendChild(img); wrap.appendChild(del);
    galleryList.appendChild(wrap);
  });
}

async function saveContent(){
  const cur = await fetch('/api/content').then(r=>r.json());
  cur.index = cur.index || {}; cur.history = cur.history || {};
  cur.index.about = indexAbout.value;
  cur.history.content = historyContent.value;
  await fetch('/api/content',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(cur)});
  alert('Сохранено');
}

// messages and moderation
async function loadMessages(){
  const msgs = await fetch('/api/messages').then(r=>r.json());
  chatAdmin.innerHTML='';
  msgs.slice().reverse().forEach(m=>{
    const row = document.createElement('div'); row.className='msg-row';
    const left = document.createElement('div');
    left.innerHTML = `<div class="msg-meta"><strong>${m.user}</strong> <span style="color:#999">(${new Date(m.timestamp).toLocaleString()})</span> <span style="color:#aaa">IP: ${m.ip||'?'}</span></div><div>${m.deleted?'<i>'+m.text+'</i>':m.text}</div>`;
    const right = document.createElement('div');
    const del = document.createElement('button'); del.textContent='Удалить'; del.className='button'; del.onclick = async ()=>{ await fetch('/api/mod/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:m.id})}); };
    const block = document.createElement('button'); block.textContent='Блок по IP'; block.className='button'; block.onclick = async ()=>{ const ip = m.ip; if(!ip){ alert('IP неизвестен'); return; } await fetch('/api/mod/block',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ip})}); alert('Заблокировано: '+ip); };
    right.appendChild(del); right.appendChild(block);
    row.appendChild(left); row.appendChild(right);
    chatAdmin.appendChild(row);
  });
}

// socket admin events: receive full messages with IPs
socket.on('new_message_admin', m => { loadMessages(); });
socket.on('message_updated_admin', m => { loadMessages(); });
socket.on('content_updated', ()=> loadContent());
socket.on('gallery_updated', ()=> loadContent());

window.addEventListener('load', ()=>{ loadContent(); loadMessages(); });

async function uploadPhoto(){
  const f = document.getElementById('photoFile').files[0];
  if(!f) { alert('Выберите файл'); return; }
  const fd = new FormData(); fd.append('photo', f);
  const res = await fetch('/api/upload',{ method:'POST', body: fd });
  const j = await res.json();
  if(j.ok){ alert('Загружено'); loadContent(); } else alert('Ошибка');
}
