// Palmyra Publisher — interfață
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (path, opts = {}) => {
  const r = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (r.status === 401) { location.href = '/login'; throw new Error('Neautentificat'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Eroare ${r.status}`);
  return data;
};

const NETS = {
  instagram: { name: 'Instagram', color: 'linear-gradient(45deg,#f9ce34,#ee2a7b,#6228d7)' },
  facebook: { name: 'Facebook', color: '#1877f2' },
  tiktok: { name: 'TikTok', color: '#111' },
};
const DEF = {
  ig_feed: { net: 'instagram', name: 'Feed', hint: '1 fotografie, 1 video sau carusel de până la 10', max: 2200 },
  ig_reel: { net: 'instagram', name: 'Reels', hint: 'un video, ideal vertical 9:16', max: 2200 },
  ig_story: { net: 'instagram', name: 'Story', hint: 'fiecare fișier devine un story separat · fără text', max: 0 },
  fb_feed: { net: 'facebook', name: 'Feed', hint: 'fotografii (până la 10) sau un singur video', max: 63206 },
  fb_reel: { net: 'facebook', name: 'Reels', hint: 'un video vertical 9:16, între 3 și 90 de secunde', max: 5000 },
  fb_story: { net: 'facebook', name: 'Story', hint: 'fiecare fișier devine un story separat · fără text', max: 0 },
  tt_video: { net: 'tiktok', name: 'Video', hint: 'un video', max: 2200 },
  tt_photo: { net: 'tiktok', name: 'Foto (carusel)', hint: '1–35 fotografii, fără video', max: 4000, title: 90 },
  tt_story: { net: 'tiktok', name: 'Story', hint: 'TikTok nu permite publicarea de Stories prin aplicații externe', never: true },
};
const PRIVACY = {
  PUBLIC_TO_EVERYONE: 'Toată lumea', MUTUAL_FOLLOW_FRIENDS: 'Prieteni', FOLLOWER_OF_CREATOR: 'Urmăritori', SELF_ONLY: 'Doar eu',
};

// ───────── stare ─────────
let status = null;
let files = [];
const dests = {}; // key → { on, caption, dirty, title, shareToFeed, mode, at }
const defaultWhen = { mode: 'now', at: nextHour() };
const tt = { creator: null, loading: false, error: null, privacy: '', allowComment: true, allowDuet: false, allowStitch: false,
  disclose: false, yourBrand: false, branded: false, autoMusic: true, isAigc: false };

function nextHour() {
  const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0);
  return toLocalInput(d);
}
function toLocalInput(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const fmt = (ms) => new Intl.DateTimeFormat('ro-RO', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(ms);

// ───────── navigare ─────────
function show(view) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('on', v.id === `v-${view}`));
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', a.dataset.v === view));
  $('#submitbar').hidden = view !== 'nou';
  if (view === 'istoric') loadPosts();
}
window.addEventListener('hashchange', () => show(location.hash.slice(1) || 'nou'));

function flash(msg, kind = 'ok') {
  $('#flash').innerHTML = msg ? `<div class="alert ${kind}">${esc(msg)}</div>` : '';
  if (msg) window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ───────── portal conturi ─────────
async function loadStatus() {
  status = await api('/api/status');
  $('#acctLabel').textContent = status.accountLabel;
  renderPortal();
  renderNets();
}

const ICONS = {
  instagram: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="#fff"/></svg>',
  facebook: '<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M14 8h3V4h-3a4 4 0 0 0-4 4v2H8v4h2v8h4v-8h3l1-4h-4V8z"/></svg>',
  tiktok: '<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M16 3c.4 2.4 1.9 4 4.3 4.2v3.3c-1.6 0-3-.5-4.3-1.3v6.3A5.5 5.5 0 1 1 10.5 10v3.4a2.2 2.2 0 1 0 2.2 2.2V3H16z"/></svg>',
};

function acctCard(net, inner) {
  const cls = { instagram: 'ig', facebook: 'fb', tiktok: 'tt' }[net];
  return `<div class="acct ${cls}"><div class="row"><div class="logo">${ICONS[net]}</div><h3>${NETS[net].name}</h3></div>${inner}</div>`;
}
const who = (pic, name, sub) => `<div class="who">${pic ? `<img src="${esc(pic)}" alt="">` : ''}<div><b>${esc(name)}</b>${sub ? `<div class="hint">${esc(sub)}</div>` : ''}</div></div>`;
const missingKeys = (keys) => `<div class="alert warn" style="margin:0;font-size:13px">Lipsesc cheile ${keys} din fișierul .env — vezi ghidul de instalare.</div>`;

function renderPortal() {
  const s = status;
  // Facebook
  let fb;
  if (s.facebook) {
    const page = s.facebook.pages.find((p) => p.id === s.facebook.selectedPageId) || s.facebook.pages[0];
    fb = `<span class="pill on">● Conectat</span>${who(page.picture, page.name, page.ig ? `Instagram legat: @${page.ig}` : 'Fără Instagram legat')}
      ${s.facebook.pages.length > 1 ? `<label class="f">Pagina pe care se publică</label><select id="pageSel">${s.facebook.pages.map((p) =>
        `<option value="${p.id}" ${p.id === page.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
      <p class="desc">Publică în feed, Reels și Stories pe pagina ta.</p>
      <div class="actions"><a class="btn ghost small" href="/auth/facebook">Reconectează</a><button class="link" data-disc="facebook">Deconectează</button></div>`;
  } else {
    fb = `<span class="pill off">Neconectat</span><p class="desc">Te loghezi cu contul de Facebook care administrează pagina, apoi bifezi pagina (și contul Instagram legat) când ți se cere.</p>
      ${s.configured.facebook ? '<a class="btn" href="/auth/facebook">Conectează-te cu Facebook</a>' : missingKeys('META_APP_ID / META_APP_SECRET')}`;
  }
  // Instagram
  let ig;
  if (s.instagram?.via === 'instagram') {
    ig = `<span class="pill on">● Conectat</span>${who(s.instagram.picture, `@${s.instagram.username}`, 'Logare directă cu Instagram')}
      <p class="desc">Publică în feed, carusel, Reels și Stories.</p>
      <div class="actions"><a class="btn ghost small" href="/auth/instagram">Reconectează</a><button class="link" data-disc="instagram">Deconectează</button></div>`;
  } else if (s.instagram?.via === 'facebook') {
    ig = `<span class="pill on">● Conectat prin Facebook</span>${who(s.instagram.picture, `@${s.instagram.username}`, 'Legat de pagina de Facebook')}
      <p class="desc">Funcționează deja. Dacă preferi o logare separată, direct cu Instagram:</p>
      ${s.configured.instagram ? '<div class="actions"><a class="btn ghost small" href="/auth/instagram">Conectează-te direct cu Instagram</a></div>' : ''}`;
  } else {
    ig = `<span class="pill off">Neconectat</span><p class="desc">Te loghezi cu ${esc(s.accountLabel)}. Contul trebuie să fie de tip Business sau Creator (Profesional).</p>
      ${s.configured.instagram ? '<a class="btn" href="/auth/instagram">Conectează-te cu Instagram</a>' : missingKeys('INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET')}`;
  }
  // TikTok
  let tk;
  if (s.tiktok) {
    tk = `<span class="pill on">● Conectat</span>${who(s.tiktok.avatar, s.tiktok.displayName || 'Cont TikTok', 'Logare TikTok')}
      <p class="desc">Publică video și carusele foto. TikTok nu permite Stories prin aplicații externe.</p>
      <div class="actions"><a class="btn ghost small" href="/auth/tiktok">Reconectează</a><button class="link" data-disc="tiktok">Deconectează</button></div>`;
  } else {
    tk = `<span class="pill off">Neconectat</span><p class="desc">Te loghezi cu ${esc(s.accountLabel)} și aprobi publicarea.</p>
      ${s.configured.tiktok ? '<a class="btn" href="/auth/tiktok">Conectează-te cu TikTok</a>' : missingKeys('TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET')}`;
  }
  $('#portal').innerHTML = acctCard('instagram', ig) + acctCard('facebook', fb) + acctCard('tiktok', tk);
  $('#pageSel')?.addEventListener('change', async (e) => {
    status = await api('/api/facebook/page', { method: 'POST', body: JSON.stringify({ pageId: e.target.value }) });
    renderPortal(); renderNets();
  });
  document.querySelectorAll('[data-disc]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(`Deconectezi ${NETS[b.dataset.disc].name}? Postările programate acolo nu se vor mai publica până te reconectezi.`)) return;
    status = await api(`/api/disconnect/${b.dataset.disc}`, { method: 'POST' });
    renderPortal(); renderNets();
  }));
}

const isConnected = (net) => !!(status && (net === 'facebook' ? status.facebook : net === 'instagram' ? status.instagram : status.tiktok));

// ───────── încărcare fișiere ─────────
const drop = $('#drop');
drop.addEventListener('click', () => $('#fileIn').click());
$('#fileIn').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); });

async function toJpeg(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('Browserul nu poate citi imaginea (ex. HEIC). Export-o ca JPG.'); }
  const scale = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale); const h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  return { blob, width: w, height: h };
}
function videoMeta(url) {
  return new Promise((resolve) => {
    const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.src = url;
    v.onloadedmetadata = () => resolve({ width: v.videoWidth, height: v.videoHeight, duration: v.duration });
    v.onerror = () => resolve({});
  });
}
function upload(item, blob, mime) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/upload');
    x.setRequestHeader('Content-Type', mime);
    x.upload.onprogress = (e) => { if (e.lengthComputable) { item.progress = e.loaded / e.total; updateBar(item); } };
    x.onload = () => {
      const d = JSON.parse(x.responseText || '{}');
      if (x.status === 200) resolve(d); else reject(new Error(d.error || `Eroare ${x.status}`));
    };
    x.onerror = () => reject(new Error('Conexiune întreruptă'));
    x.send(blob);
  });
}

let uid = 0;
async function addFiles(list) {
  for (const file of list) {
    const isVideo = file.type.startsWith('video/');
    const item = { id: ++uid, name: file.name, kind: isVideo ? 'video' : 'image', progress: 0, preview: URL.createObjectURL(file) };
    files.push(item);
    renderThumbs(); renderNets();
    item.ready = (async () => {
      try {
        if (isVideo) {
          if (!['video/mp4', 'video/quicktime'].includes(file.type)) throw new Error('Video-ul trebuie să fie MP4 sau MOV.');
          Object.assign(item, await videoMeta(item.preview));
          item.server = await upload(item, file, file.type);
        } else {
          const { blob, width, height } = await toJpeg(file);
          Object.assign(item, { width, height });
          renderNets();
          item.server = await upload(item, blob, 'image/jpeg');
        }
      } catch (e) { item.error = e.message; }
      item.progress = 1;
      renderThumbs(); renderNets();
    })();
  }
}
function updateBar(item) { const b = $(`#t${item.id} .bar i`); if (b) b.style.width = `${Math.round(item.progress * 100)}%`; }

function renderThumbs() {
  $('#thumbs').innerHTML = files.map((f, i) => {
    const media = f.kind === 'video' ? `<video class="media" src="${f.preview}" muted></video>` : `<img class="media" src="${f.preview}" alt="">`;
    const info = f.error ? `<span style="color:var(--err)">${esc(f.error)}</span>`
      : `${f.kind === 'video' ? `🎬 ${f.duration ? `${Math.round(f.duration)} s · ` : ''}` : ''}${f.width ? `${f.width}×${f.height}` : esc(f.name)}`;
    return `<div class="thumb ${f.error ? 'fail' : ''}" id="t${f.id}" title="${esc(f.name)}">${media}
      <span class="idx">${i + 1}</span>
      <div class="ctrl">${i > 0 ? `<button data-mv="${i}" title="Mută la stânga">‹</button>` : ''}<button data-rm="${i}" title="Elimină">✕</button></div>
      ${f.server || f.error ? '' : `<div class="bar"><i style="width:${Math.round(f.progress * 100)}%"></i></div>`}
      <div class="meta">${info}</div></div>`;
  }).join('');
}
$('#thumbs').addEventListener('click', (e) => {
  const mv = e.target.dataset.mv; const rm = e.target.dataset.rm;
  if (mv) { const i = Number(mv); [files[i - 1], files[i]] = [files[i], files[i - 1]]; }
  else if (rm) files.splice(Number(rm), 1);
  else return;
  renderThumbs(); renderNets();
});

// ───────── validare (aceleași reguli ca pe server) ─────────
function why(key) {
  const d = DEF[key];
  if (d.never) return d.hint;
  if (!isConnected(d.net)) return `${NETS[d.net].name} nu e conectat`;
  const ok = files.filter((f) => !f.error);
  const imgs = ok.filter((f) => f.kind === 'image'); const vids = ok.filter((f) => f.kind === 'video'); const n = ok.length;
  if (!n) return 'adaugă întâi materialul';
  switch (key) {
    case 'ig_feed': {
      if (n > 10) return 'maximum 10 elemente';
      const bad = imgs.find((f) => f.width && (f.width / f.height < 0.79 || f.width / f.height > 1.92));
      return bad ? `„${bad.name}” are un format neacceptat în feed (între 4:5 și 1.91:1)` : null;
    }
    case 'ig_reel': case 'fb_reel': case 'tt_video': return n === 1 && vids.length === 1 ? null : 'necesită exact un video';
    case 'ig_story': case 'fb_story': return n <= 10 ? null : 'maximum 10 story-uri';
    case 'fb_feed': return vids.length ? (n === 1 ? null : 'un singur video sau doar fotografii') : (n <= 10 ? null : 'maximum 10 fotografii');
    case 'tt_photo': return vids.length ? 'doar fotografii' : (n <= 35 ? null : 'maximum 35 fotografii');
    default: return null;
  }
}

// ───────── destinații ─────────
function ensureDest(key) {
  if (!dests[key]) dests[key] = { on: false, caption: $('#baseText').value, dirty: false, title: '', shareToFeed: true, mode: defaultWhen.mode, at: defaultWhen.at };
  return dests[key];
}

function whenHtml(id, w) {
  return `<span class="hint">Când:</span><span class="seg"><button type="button" data-when="${id}" data-mode="now" class="${w.mode === 'now' ? 'on' : ''}">Acum</button><button type="button" data-when="${id}" data-mode="at" class="${w.mode === 'at' ? 'on' : ''}">La ora</button></span>
    <input type="datetime-local" data-at="${id}" value="${w.at}" ${w.mode === 'now' ? 'hidden' : ''}>`;
}

function renderNets() {
  if (!status) return;
  $('#defaultWhen').innerHTML = whenHtml('_default', defaultWhen);
  let html = '';
  for (const net of Object.keys(NETS)) {
    const keys = Object.keys(DEF).filter((k) => DEF[k].net === net);
    const conn = isConnected(net);
    html += `<div class="net" style="--c:${NETS[net].color}"><div class="net-h"><span class="dot"></span>${NETS[net].name}
      <span class="st">${conn ? '<span class="pill on">conectat</span>' : '<a href="#conturi">conectează contul →</a>'}</span></div>`;
    for (const key of keys) {
      const def = DEF[key]; const d = ensureDest(key); const reason = why(key);
      if (reason && d.on) d.on = false;
      html += `<div class="dest ${d.on ? 'on' : ''} ${reason ? 'disabled' : ''}" data-key="${key}">
        <label class="dest-h"><input type="checkbox" data-check="${key}" ${d.on ? 'checked' : ''} ${reason ? 'disabled' : ''}>
          <span class="t">${def.name}</span><span class="why">${esc(reason || def.hint)}</span></label>
        ${def.never ? '' : `<div class="dest-b">${destBody(key, d)}</div>`}</div>`;
    }
    html += '</div>';
  }
  $('#nets').innerHTML = html;
  renderTikTok();
  renderSummary();
}

function destBody(key, d) {
  const def = DEF[key];
  let h = '';
  if (key === 'tt_photo') {
    h += `<label class="f">Titlu (max 90 caractere)</label><input type="text" data-field="${key}:title" value="${esc(d.title)}" maxlength="90" placeholder="Titlul caruselului">`;
  }
  if (def.max) {
    const label = key.startsWith('tt_') ? (key === 'tt_photo' ? 'Descriere' : 'Descriere (caption)') : 'Text';
    h += `<label class="f">${label} pentru ${NETS[def.net].name} ${def.name}</label>
      <textarea data-field="${key}:caption">${esc(d.caption)}</textarea>
      <div class="count" id="cnt-${key}">${d.caption.length} / ${def.max}</div>`;
  } else {
    h += '<p class="hint" style="margin:8px 0 0">Story-urile nu au text. Fiecare fișier apare ca story separat, în ordinea de sus.</p>';
  }
  if (key === 'ig_reel') {
    h += `<label class="toggle"><input type="checkbox" data-field="${key}:shareToFeed" ${d.shareToFeed ? 'checked' : ''}> Afișează Reel-ul și în grila de profil (feed)</label>`;
  }
  h += `<div class="when">${whenHtml(key, d)}</div>`;
  return h;
}

$('#nets').addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.check) {
    const d = ensureDest(t.dataset.check); d.on = t.checked;
    if (d.on) { d.mode = defaultWhen.mode; d.at = defaultWhen.at; }
    renderNets(); return;
  }
  if (t.dataset.field && t.type === 'checkbox') { const [k, f] = t.dataset.field.split(':'); dests[k][f] = t.checked; }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.field && t.type !== 'checkbox') {
    const [k, f] = t.dataset.field.split(':'); dests[k][f] = t.value;
    if (f === 'caption') {
      dests[k].dirty = true;
      const c = $(`#cnt-${k}`); c.textContent = `${t.value.length} / ${DEF[k].max}`; c.classList.toggle('over', t.value.length > DEF[k].max);
    }
    renderSummary();
  }
  if (t.dataset.at) {
    const w = t.dataset.at === '_default' ? defaultWhen : dests[t.dataset.at];
    w.at = t.value; renderSummary();
  }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-when]');
  if (!b) return;
  const id = b.dataset.when; const w = id === '_default' ? defaultWhen : dests[id];
  w.mode = b.dataset.mode;
  if (id === '_default') {
    // aplică noua implicită și destinațiilor deja bifate
    for (const d of Object.values(dests)) if (d.on) { d.mode = w.mode; d.at = w.at; }
  }
  renderNets();
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.at === '_default') {
    for (const d of Object.values(dests)) if (d.on && d.mode === 'at') d.at = defaultWhen.at;
    renderNets();
  }
});
$('#baseText').addEventListener('input', (e) => {
  for (const [k, d] of Object.entries(dests)) {
    if (d.dirty) continue;
    d.caption = e.target.value;
    const ta = document.querySelector(`textarea[data-field="${k}:caption"]`);
    if (ta) { ta.value = d.caption; $(`#cnt-${k}`).textContent = `${d.caption.length} / ${DEF[k].max}`; }
  }
});

// ───────── panoul TikTok (cerut de regulile TikTok) ─────────
async function loadCreator() {
  if (tt.creator || tt.loading) return;
  tt.loading = true; tt.error = null;
  try { tt.creator = await api('/api/tiktok/creator'); } catch (e) { tt.error = e.message; }
  tt.loading = false; renderTikTok();
}
function renderTikTok() {
  const on = ['tt_video', 'tt_photo'].filter((k) => dests[k]?.on);
  const p = $('#ttPanel');
  p.hidden = !on.length;
  if (!on.length) return;
  loadCreator();
  const c = tt.creator;
  if (tt.loading && !c) { p.innerHTML = '<p class="hint">Se încarcă setările contului TikTok…</p>'; return; }
  if (tt.error) { p.innerHTML = `<div class="alert err" style="margin:0">${esc(tt.error)}</div>`; return; }
  const opts = c.privacy_level_options || [];
  const video = on.includes('tt_video');
  const vid = files.find((f) => f.kind === 'video');
  const tooLong = video && vid?.duration && c.max_video_post_duration_sec && vid.duration > c.max_video_post_duration_sec;
  if (tt.branded && tt.privacy === 'SELF_ONLY') tt.privacy = '';
  p.innerHTML = `
    <div class="creator">${c.creator_avatar_url ? `<img src="${esc(c.creator_avatar_url)}" width="28" height="28" style="border-radius:50%">` : ''}
      Postezi pe TikTok ca: ${esc(c.creator_nickname || c.creator_username || '')}</div>
    ${tooLong ? `<div class="alert err">Video-ul are ${Math.round(vid.duration)} s; contul permite maximum ${c.max_video_post_duration_sec} s.</div>` : ''}
    <label class="f">Cine poate vedea postarea *</label>
    <select class="in" id="ttPrivacy"><option value="">Alege…</option>${opts.map((o) =>
      `<option value="${o}" ${tt.privacy === o ? 'selected' : ''} ${tt.branded && o === 'SELF_ONLY' ? 'disabled' : ''}>${PRIVACY[o] || o}${tt.branded && o === 'SELF_ONLY' ? ' (indisponibil pentru conținut sponsorizat)' : ''}</option>`).join('')}</select>
    ${opts.length === 1 && opts[0] === 'SELF_ONLY' ? '<p class="hint">Până când TikTok aprobă aplicația (audit), postările pot fi doar „Doar eu”.</p>' : ''}
    <label class="f">Interacțiuni permise</label>
    <label class="toggle ${c.comment_disabled ? 'dis' : ''}"><input type="checkbox" data-tt="allowComment" ${tt.allowComment && !c.comment_disabled ? 'checked' : ''} ${c.comment_disabled ? 'disabled' : ''}> Comentarii</label>
    ${video ? `<label class="toggle ${c.duet_disabled ? 'dis' : ''}"><input type="checkbox" data-tt="allowDuet" ${tt.allowDuet && !c.duet_disabled ? 'checked' : ''} ${c.duet_disabled ? 'disabled' : ''}> Duet</label>
    <label class="toggle ${c.stitch_disabled ? 'dis' : ''}"><input type="checkbox" data-tt="allowStitch" ${tt.allowStitch && !c.stitch_disabled ? 'checked' : ''} ${c.stitch_disabled ? 'disabled' : ''}> Stitch</label>` : ''}
    ${on.includes('tt_photo') ? `<label class="toggle"><input type="checkbox" data-tt="autoMusic" ${tt.autoMusic ? 'checked' : ''}> Adaugă automat muzică la carusel</label>` : ''}
    <label class="toggle"><input type="checkbox" data-tt="isAigc" ${tt.isAigc ? 'checked' : ''}> Conținut generat cu AI</label>
    <label class="f">Dezvăluire conținut comercial</label>
    <label class="toggle"><input type="checkbox" data-tt="disclose" ${tt.disclose ? 'checked' : ''}> Postarea promovează un brand, un produs sau un serviciu</label>
    ${tt.disclose ? `<div style="padding-left:24px">
      <label class="toggle"><input type="checkbox" data-tt="yourBrand" ${tt.yourBrand ? 'checked' : ''}> Brandul tău — promovezi propria afacere</label>
      <label class="toggle"><input type="checkbox" data-tt="branded" ${tt.branded ? 'checked' : ''}> Conținut sponsorizat — promovezi un alt brand (parteneriat plătit)</label>
      ${!tt.yourBrand && !tt.branded ? '<p class="hint" style="color:var(--err)">Alege cel puțin o opțiune.</p>' : ''}
      ${tt.yourBrand || tt.branded ? `<p class="hint">Postarea va fi etichetată „${tt.branded ? 'Paid partnership' : 'Promotional content'}”.</p>` : ''}
    </div>` : ''}
    <p class="legal">Prin publicare, ești de acord cu <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank">Music Usage Confirmation</a>${tt.branded ? ' și <a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank">Branded Content Policy</a>' : ''} ale TikTok. După publicare, procesarea la TikTok poate dura câteva minute.</p>`;
  $('#ttPrivacy').addEventListener('change', (e) => { tt.privacy = e.target.value; renderSummary(); });
}
$('#ttPanel').addEventListener('change', (e) => {
  const k = e.target.dataset.tt; if (!k) return;
  tt[k] = e.target.checked;
  if (k === 'disclose' && !tt.disclose) { tt.yourBrand = false; tt.branded = false; }
  renderTikTok(); renderSummary();
});

// ───────── rezumat + trimitere ─────────
function selected() { return Object.entries(dests).filter(([k, d]) => d.on && !why(k)); }
function problems() {
  const out = [];
  if (files.some((f) => !f.server && !f.error)) out.push('se încarcă fișierele…');
  for (const [k, d] of selected()) {
    if (DEF[k].max && d.caption.length > DEF[k].max) out.push(`${NETS[DEF[k].net].name} ${DEF[k].name}: text prea lung`);
    if (d.mode === 'at' && (!d.at || new Date(d.at).getTime() < Date.now() - 60e3)) out.push(`${NETS[DEF[k].net].name} ${DEF[k].name}: ora e în trecut`);
  }
  const ttOn = selected().some(([k]) => k.startsWith('tt_'));
  if (ttOn && !tt.privacy) out.push('TikTok: alege cine poate vedea postarea');
  if (ttOn && tt.disclose && !tt.yourBrand && !tt.branded) out.push('TikTok: completează dezvăluirea comercială');
  return out;
}
function renderSummary() {
  const sel = selected();
  const now = sel.filter(([, d]) => d.mode === 'now').length;
  const later = sel.filter(([, d]) => d.mode === 'at');
  const probs = problems();
  $('#sum').innerHTML = !sel.length ? 'Bifează cel puțin o destinație.'
    : `<b>${sel.length} ${sel.length === 1 ? 'destinație' : 'destinații'}</b>${now ? ` · ${now} acum` : ''}${later.length ? ` · ${later.length} programate (${later.map(([, d]) => fmt(new Date(d.at))).join(', ')})` : ''}
      ${probs.length ? `<br><span style="color:var(--err)">${esc(probs.join(' · '))}</span>` : ''}`;
  $('#submit').disabled = !sel.length || probs.length > 0;
  $('#submit').textContent = later.length ? (now ? 'Publică și programează' : 'Programează') : 'Publică acum';
}

$('#submit').addEventListener('click', async () => {
  const btn = $('#submit'); btn.disabled = true;
  try {
    await Promise.all(files.map((f) => f.ready));
    const ok = files.filter((f) => f.server);
    const payload = {
      note: $('#note').value,
      files: ok.map((f) => ({ file: f.server.file, name: f.name, kind: f.kind, mime: f.server.mime, width: f.width, height: f.height })),
      dests: selected().map(([key, d]) => {
        const fields = { caption: d.caption };
        if (key === 'ig_reel') fields.shareToFeed = d.shareToFeed;
        if (key === 'tt_photo') fields.title = d.title;
        if (key.startsWith('tt_')) Object.assign(fields, { privacy: tt.privacy, allowComment: tt.allowComment, allowDuet: tt.allowDuet,
          allowStitch: tt.allowStitch, yourBrand: tt.yourBrand, brandedContent: tt.branded, autoMusic: tt.autoMusic, isAigc: tt.isAigc });
        return { key, fields, scheduledAt: d.mode === 'at' ? new Date(d.at).getTime() : null };
      }),
    };
    await api('/api/posts', { method: 'POST', body: JSON.stringify(payload) });
    files = []; for (const k of Object.keys(dests)) delete dests[k];
    $('#baseText').value = ''; $('#note').value = ''; tt.privacy = '';
    renderThumbs(); renderNets();
    location.hash = 'istoric';
    flash('Gata! Postarea a fost trimisă. Urmărește mai jos starea fiecărei platforme.');
  } catch (e) {
    flash(e.message, 'err');
    btn.disabled = false;
  }
});

// ───────── istoric ─────────
const ST = { scheduled: ['sched', 'Programat'], running: ['run', 'Se publică…'], done: ['done', 'Publicat'], error: ['error', 'Eroare'], canceled: ['canceled', 'Anulat'] };
let pollTimer = null;
async function loadPosts() {
  let posts;
  try { posts = await api('/api/posts'); } catch (e) { $('#posts').innerHTML = `<div class="alert err">${esc(e.message)}</div>`; return; }
  $('#posts').innerHTML = posts.length ? posts.map(postHtml).join('') : '<div class="empty">Nimic programat încă. Creează prima postare din „Postare nouă”.</div>';
  clearTimeout(pollTimer);
  const active = posts.some((p) => p.dests.some((d) => d.status === 'running' || (d.status === 'scheduled' && d.scheduledAt < Date.now() + 120e3)));
  if (location.hash === '#istoric') pollTimer = setTimeout(loadPosts, active ? 4000 : 30000);
}
function postHtml(p) {
  const pv = p.files.slice(0, 4).map((f) => f.kind === 'video' ? `<video src="${f.url}" muted preload="metadata"></video>` : `<img src="${f.url}" alt="" loading="lazy">`).join('');
  return `<div class="post"><div class="pv">${pv}</div><div>
    <div class="top-l"><span>${p.note ? `<b style="color:var(--ink)">${esc(p.note)}</b> · ` : ''}${p.files.length} ${p.files.length === 1 ? 'fișier' : 'fișiere'}</span><span>creat ${fmt(p.createdAt)}</span></div>
    ${p.dests.map((d) => destRow(p, d)).join('')}</div></div>`;
}
function destRow(p, d) {
  const [cls, label] = ST[d.status];
  const last = d.log?.[d.log.length - 1]?.msg;
  let info = '';
  if (d.status === 'done') info = d.result?.link ? `<a href="${esc(d.result.link)}" target="_blank">Vezi postarea ↗</a>` : esc(d.result?.note || (d.key.startsWith('tt_') ? 'Publicat — îl vezi în aplicația TikTok' : 'Publicat'));
  else if (d.status === 'error') info = `<span class="info err">${esc(d.error)}</span>`;
  else if (d.status === 'running') info = esc(last || '');
  else if (d.status === 'scheduled') info = esc((d.fields?.caption || '').slice(0, 80));
  const acts = [];
  if (d.status === 'scheduled') acts.push(`<button class="link" data-act="reschedule" data-p="${p.id}" data-k="${d.key}">Schimbă ora</button>`, `<button class="link" data-act="cancel" data-p="${p.id}" data-k="${d.key}">Anulează</button>`);
  if (d.status === 'error' || d.status === 'canceled') acts.push(`<button class="link" data-act="retry" data-p="${p.id}" data-k="${d.key}">${d.status === 'error' ? 'Reîncearcă' : 'Publică acum'}</button>`, `<button class="link" data-act="reschedule" data-p="${p.id}" data-k="${d.key}">Programează</button>`);
  return `<div class="drow" id="r-${p.id}-${d.key}"><b>${esc(d.label)}</b><span class="pill ${cls}">${label}</span>
    <div class="info">${d.status === 'scheduled' || d.status === 'canceled' ? `<span class="when-t">${fmt(d.scheduledAt)}</span> ` : ''}${info}</div>
    <div class="acts">${acts.join('')}</div></div>`;
}
$('#posts').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const { act, p, k } = b.dataset;
  const base = `/api/posts/${p}/dests/${k}`;
  try {
    if (act === 'reschedule') {
      const acts = b.parentElement;
      acts.innerHTML = `<input type="datetime-local" value="${nextHour()}" style="padding:4px 8px;border:1px solid var(--line);border-radius:8px"><button class="btn small">Salvează</button>`;
      acts.querySelector('button').onclick = async () => {
        const v = acts.querySelector('input').value;
        try { await api(`${base}/reschedule`, { method: 'POST', body: JSON.stringify({ scheduledAt: new Date(v).getTime() }) }); loadPosts(); }
        catch (err) { flash(err.message, 'err'); }
      };
      return;
    }
    if (act === 'cancel' && !confirm('Anulezi publicarea programată?')) return;
    await api(`${base}/${act}`, { method: 'POST' });
    loadPosts();
  } catch (err) { flash(err.message, 'err'); }
});
$('#refresh').addEventListener('click', loadPosts);

// ───────── pornire ─────────
(async () => {
  const q = new URLSearchParams(location.search);
  if (q.get('ok')) flash(`${NETS[q.get('ok')]?.name || 'Contul'} a fost conectat cu succes.`);
  if (q.get('eroare')) flash(q.get('eroare'), 'err');
  if (q.toString()) history.replaceState(null, '', location.pathname + location.hash);
  await loadStatus();
  const anyConn = status.facebook || status.instagram || status.tiktok;
  show(location.hash.slice(1) || (anyConn ? 'nou' : 'conturi'));
  renderSummary();
})();
