const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const session = require('express-session');
const multer = require('multer');
const cookieParser = require('cookie-parser');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const PRIVATE = path.join(ROOT, 'private');
const CONFIG = path.join(ROOT, 'config.txt');
const CONTENT_FILE = path.join(ROOT, 'content.json');
const MESSAGES_FILE = path.join(ROOT, 'messages.json');
const BLOCKED_FILE = path.join(ROOT, 'blocked_ips.json');
const UPLOADS = path.join(PUBLIC, 'uploads');

if (!fs.existsSync(UPLOADS)) fs.mkdirSync(UPLOADS, { recursive: true });

app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const sess = session({
  secret: 'change_this_secret_for_production',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24*60*60*1000 }
});
app.use(sess);

// serve static files from public only
app.use(express.static(PUBLIC));

// helpers
function readJson(file, fallback){ try{ return JSON.parse(fs.readFileSync(file,'utf8')); } catch(e){ return fallback; } }
function writeJson(file, data){ fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8'); }

// load admins from config.txt (format: username:password per line)
let admins = {};
if (fs.existsSync(CONFIG)) {
  const lines = fs.readFileSync(CONFIG,'utf8').split(/\r?\n/);
  for (const line of lines){ if(!line.trim()) continue; const [u,p] = line.split(':'); if(u && p) admins[u.trim()] = p.trim(); }
}

// API: content (GET public, POST admin only)
app.get('/api/content', (req,res)=>{
  res.json(readJson(CONTENT_FILE, {}));
});
app.post('/api/content', (req,res)=>{
  if(!(req.session && req.session.admin)) return res.status(403).json({ error: 'no auth' });
  const data = req.body;
  writeJson(CONTENT_FILE, data);
  io.emit('content_updated', data);
  return res.json({ ok: true });
});

// Admin pages are in /private and not served statically
app.get('/admin', (req,res)=>{
  if(req.session && req.session.admin){
    res.sendFile(path.join(PRIVATE, 'admin.html'));
  } else {
    res.sendFile(path.join(PRIVATE, 'login.html'));
  }
});

app.post('/admin/login', (req,res)=>{
  const { username, password } = req.body || {};
  if (username && password && admins[username] && admins[username] === password){
    req.session.admin = username;
    return res.redirect('/admin');
  }
  return res.status(401).send('Invalid credentials. <a href="/admin">Back</a>');
});

app.post('/admin/logout', (req,res)=>{
  req.session.destroy(()=> res.redirect('/'));
});

// Messages API: GET returns messages; include ip only for admin session
app.get('/api/messages', (req,res)=>{
  const msgs = readJson(MESSAGES_FILE, []);
  if (req.session && req.session.admin){
    return res.json(msgs);
  } else {
    // sanitize: remove ip field
    const safe = msgs.map(m => ({ id: m.id, user: m.user, text: m.text, timestamp: m.timestamp, deleted: m.deleted }));
    return res.json(safe);
  }
});

// Moderation endpoints (admin only)
app.post('/api/mod/delete', (req,res)=>{
  if(!(req.session && req.session.admin)) return res.status(403).json({ error: 'no auth' });
  const { id } = req.body || {};
  const msgs = readJson(MESSAGES_FILE, []);
  const idx = msgs.findIndex(m => m.id == id);
  if(idx === -1) return res.status(404).json({ error: 'not found' });
  msgs[idx].text = '*данное сообщение было удалено модерацией*';
  msgs[idx].deleted = true;
  msgs[idx].moderatedBy = req.session.admin;
  writeJson(MESSAGES_FILE, msgs);
  // emit sanitized update to all, full update to admins
  const sanitized = { id: msgs[idx].id, user: msgs[idx].user, text: msgs[idx].text, timestamp: msgs[idx].timestamp, deleted: msgs[idx].deleted };
  io.emit('message_updated', sanitized);
  // full to admin sockets
  for (const [sId, s] of io.of('/').sockets){
    if (s.request && s.request.session && s.request.session.admin){
      s.emit('message_updated_admin', msgs[idx]);
    }
  }
  return res.json({ ok: true });
});

app.post('/api/mod/block', (req,res)=>{
  if(!(req.session && req.session.admin)) return res.status(403).json({ error: 'no auth' });
  const { ip } = req.body || {};
  if(!ip) return res.status(400).json({ error: 'no ip' });
  const blocked = readJson(BLOCKED_FILE, []);
  if(!blocked.includes(ip)) { blocked.push(ip); writeJson(BLOCKED_FILE, blocked); }
  // disconnect sockets with that ip if connected
  for (const [sId, s] of io.of('/').sockets){
    const sockIp = s.handshake.address || (s.request && s.request.connection && s.request.connection.remoteAddress) || '';
    if (sockIp === ip || sockIp.endsWith(':'+ip) || ('::ffff:'+ip) === sockIp){
      try{ s.disconnect(true); }catch(e){}
    }
  }
  return res.json({ ok: true });
});

// Uploads (admin only)
const storage = multer.diskStorage({
  destination: function (req, file, cb) { cb(null, UPLOADS); },
  filename: function (req, file, cb) { cb(null, Date.now() + '_' + file.originalname.replace(/\s+/g,'_')); }
});
const upload = multer({ storage });

app.post('/api/upload', upload.single('photo'), (req,res)=>{
  if(!(req.session && req.session.admin)) return res.status(403).json({ error: 'no auth' });
  if(!req.file) return res.status(400).json({ error: 'no file' });
  const url = '/uploads/' + req.file.filename;
  const content = readJson(CONTENT_FILE, {});
  content.gallery = content.gallery || [];
  content.gallery.push(url);
  writeJson(CONTENT_FILE, content);
  io.emit('gallery_updated', content.gallery);
  return res.json({ ok: true, url });
});

app.post('/api/delete-photo', (req,res)=>{
  if(!(req.session && req.session.admin)) return res.status(403).json({ error: 'no auth' });
  const { url } = req.body || {};
  if(!url) return res.status(400).json({ error: 'no url' });
  const content = readJson(CONTENT_FILE, {});
  content.gallery = (content.gallery || []).filter(u => u !== url);
  writeJson(CONTENT_FILE, content);
  // try to remove file from disk
  try{ const p = path.join(PUBLIC, url.replace(/^\//,'')); if(fs.existsSync(p)) fs.unlinkSync(p); }catch(e){}
  io.emit('gallery_updated', content.gallery);
  return res.json({ ok: true });
});

// Socket.io session wrapper
const wrap = middleware => (socket, next) => middleware(socket.request, {}, next);
io.use(wrap(sess));

io.on('connection', socket => {
  const ip = socket.handshake.address || (socket.request && socket.request.connection && socket.request.connection.remoteAddress) || '';
  const blocked = readJson(BLOCKED_FILE, []);
  if(blocked.includes(ip)) { try{ socket.disconnect(true); }catch(e){}; return; }
  // send initial data
  const msgs = readJson(MESSAGES_FILE, []);
  // prepare sanitized messages for general clients
  const sanitized = msgs.map(m => ({ id: m.id, user: m.user, text: m.text, timestamp: m.timestamp, deleted: m.deleted }));
  socket.emit('init_messages', (socket.request.session && socket.request.session.admin) ? msgs : sanitized);
  // content and gallery
  const content = readJson(CONTENT_FILE, {});
  socket.emit('content_updated', content);
  socket.emit('gallery_updated', content.gallery || []);

  socket.on('send_message', data => {
    const blocked2 = readJson(BLOCKED_FILE, []);
    if(blocked2.includes(ip)) return;
    let user = String(data.user || 'Гость').slice(0,50);
    let text = String(data.text || '').slice(0,1000).trim();
    if(!text) return;
    // prevent impersonation: if user matches admin name but socket is not admin -> replace
    if(Object.keys(admins).includes(user)){
      if(!(socket.request.session && socket.request.session.admin && socket.request.session.admin === user)){
        user = 'Гость';
      } else {
        user = '[ADMIN] ' + user;
      }
    }
    const id = Date.now() + Math.random().toString(36).slice(2,8);
    const msg = { id, user, text, timestamp: Date.now(), deleted: false, ip };
    const msgs2 = readJson(MESSAGES_FILE, []);
    msgs2.push(msg);
    writeJson(MESSAGES_FILE, msgs2);
    // emit sanitized to all
    const san = { id: msg.id, user: msg.user, text: msg.text, timestamp: msg.timestamp, deleted: msg.deleted };
    io.emit('new_message', san);
    // emit full to admin sockets only
    for (const [sId, s] of io.of('/').sockets){
      if (s.request && s.request.session && s.request.session.admin){
        s.emit('new_message_admin', msg);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, ()=> console.log('Server started on port ' + PORT));
