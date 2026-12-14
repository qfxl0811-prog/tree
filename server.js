const http = require('http');
const fs   = require('fs');
const path = require('path');

const PORT       = process.env.PORT || 3000;
const DATA_FILE  = path.join(__dirname, 'wall.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_MSG    = 25;
const ICONS      = new Set(['o','O','#','&','+','x','=','%','$','^','!','?']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js'  : 'text/javascript; charset=utf-8',
  '.css' : 'text/css; charset=utf-8',
  '.png' : 'image/png',
  '.svg' : 'image/svg+xml',
  '.ico' : 'image/x-icon',
};

function readData() {
  try {
    const arr = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}
function writeData(arr) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(arr, null, 2));
}

function sendJSON(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}
function readBody(req, limit = 8192) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const rateMap = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const rec = rateMap.get(ip) || { count: 0, reset: now + 60000 };
  if (now > rec.reset) { rec.count = 0; rec.reset = now + 60000; }
  rec.count++;
  rateMap.set(ip, rec);
  return rec.count > 5;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, '
http://'
 + (req.headers.host || 'localhost'));
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/api/msgs' && req.method === 'GET') {
    const now = Date.now();
    const list = readData().map(m => {
      const locked = now < m.unlock;
      return {
        id: m.id, name: m.name, icon: m.icon,
        unlock: m.unlock, created: m.created,
        locked,
        text: locked ? null : m.text,
      };
    });
    return sendJSON(res, 200, { now, msgs: list });
  }

  if (pathname === '/api/msgs' && req.method === 'POST') {
    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
            || req.socket.remoteAddress || 'unknown';
    if (rateLimited(ip)) return sendJSON(res, 429, { error: '留言太频繁了，稍后再试' });

    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch { return sendJSON(res, 400, { error: '请求格式错误' }); }

    const name = String(
body.name
 ?? '').trim().slice(0, 16) || '匿名';
    const text = String(body.text ?? '').trim().slice(0, 200);
    const icon = ICONS.has(body.icon) ? body.icon : 'o';
    let unlock = Number(body.unlock);
    if (!Number.isFinite(unlock) || unlock < Date.now()) unlock = Date.now();

    if (!text) return sendJSON(res, 400, { error: '留言内容不能为空' });

    const list = readData();
    if (list.length >= MAX_MSG) return sendJSON(res, 400, { error: '圣诞树已经挂满啦' });

    const m = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name, text, icon, unlock, created: Date.now(),
    };
    list.push(m);
    writeData(list);
    return sendJSON(res, 200, { ok: true, id: 
m.id
 });
  }

  if (pathname.startsWith('/api/')) return sendJSON(res, 404, { error: 'not found' });

  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }

  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
    });
    res.end(buf);
  });
});

server.listen(PORT, () => {
  console.log(`\n  圣诞树留言墙已启动 
→  http://localhost:$
{PORT}\n`);
});
