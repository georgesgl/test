// Destinațiile, validarea lor și programatorul care publică la ora aleasă.
const cfg = require('./config');
const store = require('./store');
const meta = require('./meta');
const instagram = require('./instagram');
const tiktok = require('./tiktok');

const DESTS = {
  ig_feed: { label: 'Instagram · Feed', net: 'instagram' },
  ig_reel: { label: 'Instagram · Reels', net: 'instagram' },
  ig_story: { label: 'Instagram · Story', net: 'instagram' },
  fb_feed: { label: 'Facebook · Feed', net: 'facebook' },
  fb_reel: { label: 'Facebook · Reels', net: 'facebook' },
  fb_story: { label: 'Facebook · Story', net: 'facebook' },
  tt_video: { label: 'TikTok · Video', net: 'tiktok' },
  tt_photo: { label: 'TikTok · Foto (carusel)', net: 'tiktok' },
};

// Întoarce un mesaj de eroare sau null dacă fișierele se potrivesc destinației.
function validate(key, files) {
  const imgs = files.filter((f) => f.kind === 'image');
  const vids = files.filter((f) => f.kind === 'video');
  const n = files.length;
  if (!n) return 'Nu ai adăugat niciun fișier.';
  switch (key) {
    case 'ig_feed': {
      if (n > 10) return 'Instagram permite maximum 10 elemente într-un carusel.';
      const bad = imgs.find((f) => f.width && f.height && (f.width / f.height < 0.8 - 0.01 || f.width / f.height > 1.91 + 0.01));
      if (bad) return `Imaginea „${bad.name}” are un format neacceptat în feed (trebuie între 4:5 vertical și 1.91:1 orizontal).`;
      return null;
    }
    case 'ig_reel': case 'fb_reel': case 'tt_video':
      return n === 1 && vids.length === 1 ? null : 'Necesită exact un singur video.';
    case 'ig_story': case 'fb_story':
      return n <= 10 ? null : 'Maximum 10 story-uri odată.';
    case 'fb_feed':
      if (vids.length) return n === 1 ? null : 'Pe Facebook feed: fie un singur video, fie doar fotografii.';
      return n <= 10 ? null : 'Maximum 10 fotografii într-o postare.';
    case 'tt_photo':
      if (vids.length) return 'Postarea foto TikTok acceptă doar imagini.';
      return n <= 35 ? null : 'TikTok permite maximum 35 de fotografii.';
    default:
      return 'Destinație necunoscută.';
  }
}

// ─── conturi ───

function fbPage() {
  const m = store.get().meta;
  if (!m) return null;
  return m.pages.find((p) => p.id === m.selectedPageId) || m.pages[0] || null;
}

async function igContext() {
  const s = store.get();
  if (s.instagram) {
    const fresh = await instagram.ensureFresh(s.instagram);
    if (fresh !== s.instagram) store.set('instagram', fresh);
    return instagram.ctx(fresh);
  }
  const page = fbPage();
  if (page?.ig) {
    return { base: `${cfg.metaGraphBase}/${cfg.graphVersion}`, id: page.ig.id, token: page.token, username: page.ig.username };
  }
  throw new Error('Instagram nu este conectat. Intră în „Conturi” și conectează-te la Instagram.');
}

async function ttAccount() {
  const s = store.get();
  if (!s.tiktok) throw new Error('TikTok nu este conectat. Intră în „Conturi” și conectează-te la TikTok.');
  const fresh = await tiktok.ensureFresh(s.tiktok);
  if (fresh !== s.tiktok) store.set('tiktok', fresh);
  return fresh;
}

function needPage() {
  const p = fbPage();
  if (!p) throw new Error('Facebook nu este conectat. Intră în „Conturi” și conectează-te la Facebook.');
  return p;
}

function connected(net) {
  const s = store.get();
  if (net === 'facebook') return !!fbPage();
  if (net === 'instagram') return !!(s.instagram || fbPage()?.ig);
  if (net === 'tiktok') return !!s.tiktok;
  return false;
}

// ─── execuție ───

async function runDest(post, d) {
  const files = post.files.map((f) => ({ ...f, url: `${cfg.publicUrl}/m/${f.file}`, path: `${store.mediaDir}/${f.file}` }));
  const f = d.fields || {};
  const log = (msg) => { d.log.push({ t: Date.now(), msg }); store.save(); };
  switch (d.key) {
    case 'ig_feed': return meta.igFeed(await igContext(), files, f.caption || '', log);
    case 'ig_reel': return meta.igReel(await igContext(), files[0], f.caption || '', f.shareToFeed !== false, log);
    case 'ig_story': return meta.igStories(await igContext(), files, log);
    case 'fb_feed': return meta.fbFeed(needPage(), files, f.caption || '', log);
    case 'fb_reel': return meta.fbReel(needPage(), files[0], f.caption || '', log);
    case 'fb_story': return meta.fbStories(needPage(), files, log);
    case 'tt_video': return tiktok.publishVideo(await ttAccount(), files[0], f, log);
    case 'tt_photo': return tiktok.publishPhotos(await ttAccount(), files, f, log);
    default: throw new Error('Destinație necunoscută');
  }
}

const running = new Set();

async function execute(post, d) {
  const lockKey = `${post.id}:${d.key}`;
  if (running.has(lockKey)) return;
  running.add(lockKey);
  d.status = 'running';
  d.startedAt = Date.now();
  d.error = null;
  d.log.push({ t: Date.now(), msg: 'Încep publicarea' });
  store.save();
  try {
    d.result = await runDest(post, d);
    d.status = 'done';
    d.log.push({ t: Date.now(), msg: 'Publicat ✓' });
  } catch (e) {
    d.status = 'error';
    d.error = e.message;
    d.log.push({ t: Date.now(), msg: `Eroare: ${e.message}` });
    console.error(`[${d.key}]`, e.message, e.data ? JSON.stringify(e.data) : '');
  } finally {
    d.finishedAt = Date.now();
    running.delete(lockKey);
    store.save();
  }
}

// Verifică la fiecare 15 secunde ce trebuie publicat.
let ticking = false;
let again = false;
async function tick() {
  if (ticking) { again = true; return; }
  ticking = true;
  try {
    do {
      again = false;
      const now = Date.now();
      const due = [];
      for (const post of store.get().posts) {
        for (const d of post.dests) {
          if (d.status === 'scheduled' && d.scheduledAt <= now) due.push([post, d]);
        }
      }
      due.sort((a, b) => a[1].scheduledAt - b[1].scheduledAt);
      for (const [post, d] of due) await execute(post, d); // pe rând, ca să nu supraîncărcăm API-urile
    } while (again);
  } finally { ticking = false; }
}

function start() {
  // dacă serverul s-a oprit în mijlocul unei publicări, nu republicăm automat (risc de dublură)
  for (const post of store.get().posts) {
    for (const d of post.dests) {
      if (d.status === 'running') {
        d.status = 'error';
        d.error = 'Publicarea a fost întreruptă de repornirea serverului. Verifică pe platformă înainte de „Reîncearcă”.';
      }
    }
  }
  store.save();
  setInterval(() => tick().catch((e) => console.error('tick', e)), 15000);
  setTimeout(() => tick().catch(() => {}), 1000);
}

module.exports = { DESTS, validate, connected, fbPage, tick, start };
