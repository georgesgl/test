// Palmyra Publisher — server fără dependențe externe (Node 20+).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');

const cfg = require('./lib/config');
const store = require('./lib/store');
const meta = require('./lib/meta');
const instagram = require('./lib/instagram');
const tiktok = require('./lib/tiktok');
const publisher = require('./lib/publisher');

if (!cfg.appPassword) {
  console.error('Lipsește APP_PASSWORD în .env — setează o parolă pentru portal.');
  process.exit(1);
}

const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.mov': 'video/quicktime',
};
const UPLOAD_TYPES = { 'image/jpeg': '.jpg', 'video/mp4': '.mp4', 'video/quicktime': '.mov' };
const MAX_UPLOAD = 1024 * 1024 * 1024; // 1 GB

// ─── sesiune semnată (cookie) ───
const sign = (v) => `${v}.${crypto.createHmac('sha256', cfg.sessionSecret).update(String(v)).digest('base64url')}`;
function unsign(s) {
  if (!s) return null;
  const i = s.lastIndexOf('.');
  const v = s.slice(0, i);
  const a = Buffer.from(sign(v)); const b = Buffer.from(s);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? v : null;
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const secure = cfg.publicUrl.startsWith('https://');
function setCookie(res, name, value, maxAgeSec) {
  const c = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
  const prev = res.getHeader('Set-Cookie') || [];
  res.setHeader('Set-Cookie', [].concat(prev, c));
}
function isAuthed(req) {
  const v = unsign(cookies(req).pp_session);
  return !!v && Number(v) > Date.now();
}

// ─── răspunsuri ───
function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
function redirect(res, to) { res.writeHead(302, { Location: to }); res.end(); }
async function readBody(req, limit = 2e6) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new Error('Cerere prea mare'); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}
async function readJson(req) { const t = await readBody(req); return t ? JSON.parse(t) : {}; }

function sendFile(req, res, file, { cache = false } = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Nu există'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache ? 'public, max-age=3600' : 'no-cache' };
    const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (range) {
      const start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
      const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
      if (start >= st.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

// ─── stare pentru interfață ───
function status() {
  const s = store.get();
  const page = publisher.fbPage();
  const igViaPage = page?.ig ? { username: page.ig.username, picture: page.ig.picture, via: 'facebook' } : null;
  return {
    accountLabel: cfg.accountLabel,
    configured: {
      facebook: !!(cfg.metaAppId && cfg.metaAppSecret),
      instagram: !!(cfg.igAppId && cfg.igAppSecret),
      tiktok: !!(cfg.tiktokClientKey && cfg.tiktokClientSecret),
    },
    facebook: s.meta ? {
      pages: s.meta.pages.map((p) => ({ id: p.id, name: p.name, picture: p.picture, ig: p.ig?.username || null })),
      selectedPageId: s.meta.selectedPageId, connectedAt: s.meta.connectedAt,
    } : null,
    instagram: s.instagram
      ? { username: s.instagram.username, picture: s.instagram.picture, via: 'instagram', connectedAt: s.instagram.connectedAt }
      : igViaPage,
    tiktok: s.tiktok ? { displayName: s.tiktok.displayName, avatar: s.tiktok.avatar, connectedAt: s.tiktok.connectedAt } : null,
    dests: publisher.DESTS,
  };
}

function publicPost(p) {
  return {
    id: p.id, createdAt: p.createdAt, note: p.note || '',
    files: p.files.map((f) => ({ name: f.name, kind: f.kind, url: `/m/${f.file}`, width: f.width, height: f.height })),
    dests: p.dests.map((d) => ({
      key: d.key, label: publisher.DESTS[d.key].label, status: d.status, scheduledAt: d.scheduledAt,
      fields: d.fields, error: d.error, result: d.result, log: d.log.slice(-8),
    })),
  };
}

// ─── OAuth ───
const PROVIDERS = {
  facebook: { mod: meta, ok: () => cfg.metaAppId && cfg.metaAppSecret, save: (r) => store.set('meta', r) },
  instagram: { mod: instagram, ok: () => cfg.igAppId && cfg.igAppSecret, save: (r) => store.set('instagram', r) },
  tiktok: { mod: tiktok, ok: () => cfg.tiktokClientKey && cfg.tiktokClientSecret, save: (r) => store.set('tiktok', r) },
};
const callbackPath = { facebook: '/auth/meta/callback', instagram: '/auth/instagram/callback', tiktok: '/auth/tiktok/callback' };

async function handleAuth(req, res, url) {
  const m = url.pathname.match(/^\/auth\/(facebook|meta|instagram|tiktok)(\/callback)?$/);
  if (!m) return false;
  const name = m[1] === 'meta' ? 'facebook' : m[1];
  const p = PROVIDERS[name];
  if (!m[2]) {
    if (!p.ok()) return redirect(res, `/?eroare=${encodeURIComponent(`Cheile pentru ${name} lipsesc din .env`)}#conturi`), true;
    const state = crypto.randomBytes(16).toString('hex');
    setCookie(res, `pp_state_${name}`, sign(state), 600);
    redirect(res, p.mod.authUrl(state));
    return true;
  }
  const state = unsign(cookies(req)[`pp_state_${name}`]);
  if (url.searchParams.get('error')) {
    const why = url.searchParams.get('error_description') || url.searchParams.get('error');
    return redirect(res, `/?eroare=${encodeURIComponent(`Conectare anulată: ${why}`)}#conturi`), true;
  }
  if (!state || state !== url.searchParams.get('state')) {
    return redirect(res, `/?eroare=${encodeURIComponent('Sesiunea de conectare a expirat. Încearcă din nou.')}#conturi`), true;
  }
  try {
    p.save(await p.mod.exchangeCode(url.searchParams.get('code')));
    setCookie(res, `pp_state_${name}`, '', 0);
    redirect(res, `/?ok=${name}#conturi`);
  } catch (e) {
    console.error('OAuth', name, e.message, e.data ? JSON.stringify(e.data) : '');
    redirect(res, `/?eroare=${encodeURIComponent(e.message)}#conturi`);
  }
  return true;
}

// ─── API ───
async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const route = `${req.method} /${parts.slice(1).join('/')}`;

  if (route === 'GET /status') return json(res, 200, status());

  if (route === 'POST /facebook/page') {
    const { pageId } = await readJson(req);
    const s = store.get();
    if (!s.meta?.pages.find((p) => p.id === pageId)) return json(res, 400, { error: 'Pagină necunoscută' });
    s.meta.selectedPageId = pageId; store.save();
    return json(res, 200, status());
  }

  if (req.method === 'POST' && parts[1] === 'disconnect') {
    const key = { facebook: 'meta', instagram: 'instagram', tiktok: 'tiktok' }[parts[2]];
    if (!key) return json(res, 400, { error: 'Platformă necunoscută' });
    store.set(key, null);
    return json(res, 200, status());
  }

  if (route === 'GET /tiktok/creator') {
    const s = store.get();
    if (!s.tiktok) return json(res, 400, { error: 'TikTok nu este conectat' });
    try {
      const fresh = await tiktok.ensureFresh(s.tiktok);
      if (fresh !== s.tiktok) store.set('tiktok', fresh);
      return json(res, 200, await tiktok.creatorInfo(fresh));
    } catch (e) { return json(res, 502, { error: e.message }); }
  }

  if (route === 'POST /upload') {
    const type = (req.headers['content-type'] || '').split(';')[0].trim();
    const ext = UPLOAD_TYPES[type];
    if (!ext) return json(res, 415, { error: `Tip de fișier neacceptat (${type}). Folosește JPG, MP4 sau MOV.` });
    if (Number(req.headers['content-length'] || 0) > MAX_UPLOAD) return json(res, 413, { error: 'Fișier prea mare (max 1 GB).' });
    const file = crypto.randomBytes(18).toString('base64url') + ext;
    const dest = path.join(store.mediaDir, file);
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_UPLOAD) req.destroy(); });
    try { await pipeline(req, fs.createWriteStream(dest)); } catch (e) {
      fs.rm(dest, { force: true }, () => {});
      return json(res, 400, { error: 'Încărcare întreruptă' });
    }
    return json(res, 200, { file, kind: type.startsWith('video') ? 'video' : 'image', mime: type, size });
  }

  if (route === 'POST /posts') {
    const body = await readJson(req);
    const files = (body.files || []).map((f) => ({
      file: String(f.file || ''), name: String(f.name || '').slice(0, 200),
      kind: f.kind === 'video' ? 'video' : 'image', mime: f.mime,
      width: Number(f.width) || null, height: Number(f.height) || null,
    }));
    for (const f of files) {
      if (!/^[A-Za-z0-9_-]+\.(jpg|mp4|mov)$/.test(f.file) || !fs.existsSync(path.join(store.mediaDir, f.file))) {
        return json(res, 400, { error: `Fișierul „${f.name}” nu a fost găsit pe server. Reîncarcă-l.` });
      }
    }
    const dests = [];
    const errors = [];
    for (const d of body.dests || []) {
      const def = publisher.DESTS[d.key];
      if (!def) continue;
      const err = publisher.validate(d.key, files);
      if (err) { errors.push(`${def.label}: ${err}`); continue; }
      if (!publisher.connected(def.net)) { errors.push(`${def.label}: contul nu e conectat.`); continue; }
      if (def.net === 'tiktok' && !d.fields?.privacy) { errors.push(`${def.label}: alege cine poate vedea postarea.`); continue; }
      const when = d.scheduledAt ? Number(d.scheduledAt) : Date.now();
      if (!Number.isFinite(when)) { errors.push(`${def.label}: ora nu e validă.`); continue; }
      dests.push({ key: d.key, fields: d.fields || {}, scheduledAt: Math.max(when, Date.now()), status: 'scheduled', log: [], result: null, error: null });
    }
    if (errors.length) return json(res, 400, { error: errors.join('\n') });
    if (!dests.length) return json(res, 400, { error: 'Bifează cel puțin o destinație.' });
    const post = { id: crypto.randomBytes(8).toString('hex'), createdAt: Date.now(), note: String(body.note || '').slice(0, 200), files, dests };
    store.addPost(post);
    publisher.tick().catch(() => {});
    return json(res, 200, publicPost(post));
  }

  if (route === 'GET /posts') return json(res, 200, store.get().posts.slice(0, 60).map(publicPost));

  // /api/posts/:id/dests/:key/(retry|cancel|reschedule)
  if (req.method === 'POST' && parts[1] === 'posts' && parts[3] === 'dests') {
    const post = store.findPost(parts[2]);
    const d = post?.dests.find((x) => x.key === parts[4]);
    if (!d) return json(res, 404, { error: 'Nu există' });
    const action = parts[5];
    if (action === 'cancel' && d.status === 'scheduled') d.status = 'canceled';
    else if (action === 'retry' && ['error', 'canceled'].includes(d.status)) {
      d.status = 'scheduled'; d.scheduledAt = Date.now(); d.error = null;
    } else if (action === 'reschedule' && ['scheduled', 'canceled', 'error'].includes(d.status)) {
      const { scheduledAt } = await readJson(req);
      if (!Number.isFinite(Number(scheduledAt))) return json(res, 400, { error: 'Oră invalidă' });
      d.scheduledAt = Math.max(Number(scheduledAt), Date.now()); d.status = 'scheduled'; d.error = null;
    } else return json(res, 400, { error: 'Acțiune nepermisă în starea curentă' });
    store.save();
    publisher.tick().catch(() => {});
    return json(res, 200, publicPost(post));
  }

  return json(res, 404, { error: 'Rută necunoscută' });
}

// ─── server ───
const loginFails = new Map();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, cfg.publicUrl);
  const p = url.pathname;
  try {
    // fișiere media publice (Meta și TikTok le descarcă de aici)
    if (p.startsWith('/m/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const name = p.slice(3);
      if (!/^[A-Za-z0-9_-]+\.(jpg|mp4|mov)$/.test(name)) { res.writeHead(404); return res.end(); }
      return sendFile(req, res, path.join(store.mediaDir, name), { cache: true });
    }
    if (p === '/privacy' || p === '/terms') return sendFile(req, res, path.join(PUBLIC, `${p.slice(1)}.html`));
    if (p === '/style.css' || p === '/favicon.svg') return sendFile(req, res, path.join(PUBLIC, p), { cache: true });
    if (p === '/healthz') return json(res, 200, { ok: true });
    // fișier de verificare domeniu TikTok (ex.: tiktokXXXX.txt), dacă l-ai pus în public/
    if (/^\/tiktok[A-Za-z0-9]+\.txt$/.test(p)) return sendFile(req, res, path.join(PUBLIC, p));

    if (p === '/login') {
      if (req.method === 'POST') {
        const ip = req.socket.remoteAddress;
        const fails = loginFails.get(ip) || 0;
        if (fails >= 10) return json(res, 429, { error: 'Prea multe încercări. Așteaptă 15 minute.' });
        const { password } = await readJson(req);
        const a = crypto.createHash('sha256').update(String(password || '')).digest();
        const b = crypto.createHash('sha256').update(cfg.appPassword).digest();
        if (!crypto.timingSafeEqual(a, b)) {
          loginFails.set(ip, fails + 1);
          setTimeout(() => loginFails.delete(ip), 15 * 60e3);
          return json(res, 401, { error: 'Parolă greșită' });
        }
        loginFails.delete(ip);
        setCookie(res, 'pp_session', sign(Date.now() + 30 * 86400e3), 30 * 86400);
        return json(res, 200, { ok: true });
      }
      return sendFile(req, res, path.join(PUBLIC, 'login.html'));
    }
    if (p === '/logout') { setCookie(res, 'pp_session', '', 0); return redirect(res, '/login'); }

    if (!isAuthed(req)) {
      if (p.startsWith('/api/')) return json(res, 401, { error: 'Neautentificat' });
      return redirect(res, '/login');
    }

    if (p.startsWith('/auth/') && await handleAuth(req, res, url)) return;
    if (p.startsWith('/api/')) return await handleApi(req, res, url);
    if (p === '/' || p === '/index.html') return sendFile(req, res, path.join(PUBLIC, 'index.html'));
    if (p === '/app.js') return sendFile(req, res, path.join(PUBLIC, 'app.js'));
    res.writeHead(404); res.end('Nu există');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: e.message });
  }
});

// curățenie: șterge fișierele media care nu mai sunt necesare
function cleanup() {
  const keep = new Set();
  const cutoff = Date.now() - cfg.mediaKeepHours * 3600e3;
  for (const post of store.get().posts) {
    const active = post.dests.some((d) => ['scheduled', 'running', 'error'].includes(d.status));
    const lastDone = Math.max(post.createdAt, ...post.dests.map((d) => d.finishedAt || 0));
    if (active || lastDone > cutoff) post.files.forEach((f) => keep.add(f.file));
  }
  for (const name of fs.readdirSync(store.mediaDir)) {
    if (keep.has(name)) continue;
    const full = path.join(store.mediaDir, name);
    const st = fs.statSync(full);
    if (st.mtimeMs < Date.now() - 24 * 3600e3) fs.rmSync(full, { force: true });
  }
}
setInterval(() => { try { cleanup(); } catch (e) { console.error('cleanup', e.message); } }, 3600e3);

server.listen(cfg.port, () => {
  console.log(`Palmyra Publisher rulează pe portul ${cfg.port} — ${cfg.publicUrl}`);
  publisher.start();
});
