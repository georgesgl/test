// Facebook Page + Instagram (Graph API oficial Meta).
const cfg = require('./config');
const { request, qs, sleep } = require('./http');

const G = () => `${cfg.metaGraphBase}/${cfg.graphVersion}`;
const GV = () => `${cfg.metaVideoBase}/${cfg.graphVersion}`;
const redirectUri = () => `${cfg.publicUrl}/auth/meta/callback`;

const SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'business_management',
  'instagram_basic',
  'instagram_content_publish',
];

function authUrl(state) {
  const p = { client_id: cfg.metaAppId, redirect_uri: redirectUri(), state, response_type: 'code' };
  if (cfg.metaConfigId) p.config_id = cfg.metaConfigId; else p.scope = SCOPES.join(',');
  return `${cfg.metaDialogBase}/${cfg.graphVersion}/dialog/oauth?${qs(p)}`;
}

async function exchangeCode(code) {
  const short = await request(`${G()}/oauth/access_token?${qs({
    client_id: cfg.metaAppId, client_secret: cfg.metaAppSecret, redirect_uri: redirectUri(), code,
  })}`);
  // token de lungă durată → tokenurile de pagină obținute cu el nu expiră
  const long = await request(`${G()}/oauth/access_token?${qs({
    grant_type: 'fb_exchange_token', client_id: cfg.metaAppId, client_secret: cfg.metaAppSecret,
    fb_exchange_token: short.access_token,
  })}`);
  const res = await request(`${G()}/me/accounts?${qs({
    fields: 'id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}',
    limit: 100, access_token: long.access_token,
  })}`);
  const pages = (res.data || []).map((p) => ({
    id: p.id,
    name: p.name,
    token: p.access_token,
    picture: p.picture?.data?.url || null,
    ig: p.instagram_business_account
      ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username,
          picture: p.instagram_business_account.profile_picture_url || null }
      : null,
  }));
  if (!pages.length) throw new Error('Contul de Facebook nu administrează nicio pagină sau nu ai bifat pagina la conectare.');
  const preferred = pages.find((p) => p.id === cfg.metaPageId)
    || pages.find((p) => p.ig?.username === cfg.accountLabel.replace('@', ''))
    || pages[0];
  return { userToken: long.access_token, pages, selectedPageId: preferred.id, connectedAt: Date.now() };
}

// ───────────────────────── Instagram ─────────────────────────
// ig = { base, id, token, username } — vine fie din „Login cu Instagram”,
// fie din contul Instagram legat de pagina de Facebook.

async function igCreate(ig, params) {
  const r = await request(`${ig.base}/${ig.id}/media`, { method: 'POST', form: { ...params, access_token: ig.token } });
  return r.id;
}

async function igWait(ig, containerId) {
  for (let i = 0; i < cfg.maxPolls; i++) {
    const s = await request(`${ig.base}/${containerId}?${qs({ fields: 'status_code,status', access_token: ig.token })}`);
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') {
      throw new Error(`Instagram a respins fișierul (${s.status || s.status_code}). Verifică formatul, durata și raportul de aspect.`);
    }
    await sleep(cfg.pollMs);
  }
  throw new Error('Instagram procesează prea mult fișierul (peste 10 minute).');
}

async function igPublish(ig, containerId) {
  const r = await request(`${ig.base}/${ig.id}/media_publish`, {
    method: 'POST', form: { creation_id: containerId, access_token: ig.token },
  });
  let link = null;
  try {
    const m = await request(`${ig.base}/${r.id}?${qs({ fields: 'permalink', access_token: ig.token })}`);
    link = m.permalink || null;
  } catch { /* linkul e opțional */ }
  return { id: r.id, link };
}

async function igFeed(ig, files, caption, log) {
  if (files.length === 1) {
    const f = files[0];
    if (f.kind === 'video') {
      log('Un singur video în feed → se publică drept Reel afișat și în feed');
      return igReel(ig, f, caption, true, log);
    }
    log('Creez postarea foto');
    const id = await igCreate(ig, { image_url: f.url, caption });
    await igWait(ig, id);
    return igPublish(ig, id);
  }
  log(`Creez caruselul (${files.length} elemente)`);
  const children = [];
  for (const f of files) {
    children.push(await igCreate(ig, f.kind === 'video'
      ? { media_type: 'VIDEO', video_url: f.url, is_carousel_item: 'true' }
      : { image_url: f.url, is_carousel_item: 'true' }));
  }
  for (const id of children) await igWait(ig, id);
  const parent = await igCreate(ig, { media_type: 'CAROUSEL', children: children.join(','), caption });
  await igWait(ig, parent);
  return igPublish(ig, parent);
}

async function igReel(ig, file, caption, shareToFeed, log) {
  log('Încarc Reel-ul pe Instagram');
  const id = await igCreate(ig, {
    media_type: 'REELS', video_url: file.url, caption, share_to_feed: shareToFeed ? 'true' : 'false',
  });
  log('Instagram procesează video-ul…');
  await igWait(ig, id);
  return igPublish(ig, id);
}

async function igStories(ig, files, log) {
  const out = [];
  for (const [i, f] of files.entries()) {
    log(`Story ${i + 1}/${files.length}`);
    const id = await igCreate(ig, f.kind === 'video'
      ? { media_type: 'STORIES', video_url: f.url }
      : { media_type: 'STORIES', image_url: f.url });
    await igWait(ig, id);
    out.push(await igPublish(ig, id));
  }
  return { id: out.map((o) => o.id).join(','), link: `https://www.instagram.com/stories/${ig.username}/` };
}

// ───────────────────────── Facebook Page ─────────────────────────

const fbLink = (postId) => (postId ? `https://www.facebook.com/${postId}` : null);

async function fbUnpublishedPhoto(page, f) {
  const r = await request(`${G()}/${page.id}/photos`, {
    method: 'POST', form: { url: f.url, published: 'false', access_token: page.token },
  });
  return r.id;
}

async function fbFeed(page, files, message, log) {
  const videos = files.filter((f) => f.kind === 'video');
  if (videos.length) {
    if (files.length > 1) throw new Error('Pe Facebook feed poți pune fie un singur video, fie doar fotografii.');
    log('Încarc video-ul pe pagină');
    const r = await request(`${GV()}/${page.id}/videos`, {
      method: 'POST', form: { file_url: files[0].url, description: message, access_token: page.token },
    });
    return { id: r.id, link: `https://www.facebook.com/${page.id}/videos/${r.id}` };
  }
  if (files.length === 1) {
    log('Public fotografia');
    const r = await request(`${G()}/${page.id}/photos`, {
      method: 'POST', form: { url: files[0].url, message, published: 'true', access_token: page.token },
    });
    return { id: r.post_id || r.id, link: fbLink(r.post_id || r.id) };
  }
  log(`Încarc ${files.length} fotografii`);
  const ids = [];
  for (const f of files) ids.push(await fbUnpublishedPhoto(page, f));
  const form = { message, access_token: page.token };
  ids.forEach((id, i) => { form[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
  const r = await request(`${G()}/${page.id}/feed`, { method: 'POST', form });
  return { id: r.id, link: fbLink(r.id) };
}

// Încărcare video în 3 pași (Reels și Stories): start → transfer prin URL → finish
async function fbVideoThreePhase(page, edge, file, finishParams, log) {
  const start = await request(`${G()}/${page.id}/${edge}`, {
    method: 'POST', form: { upload_phase: 'start', access_token: page.token },
  });
  log('Meta preia video-ul de pe server');
  await request(start.upload_url || `https://rupload.facebook.com/video-upload/${cfg.graphVersion}/${start.video_id}`, {
    method: 'POST', headers: { Authorization: `OAuth ${page.token}`, file_url: file.url },
  });
  const fin = await request(`${G()}/${page.id}/${edge}`, {
    method: 'POST', form: { upload_phase: 'finish', video_id: start.video_id, ...finishParams, access_token: page.token },
  });
  return { videoId: start.video_id, fin };
}

async function fbReel(page, file, description, log) {
  log('Încarc Reel-ul pe Facebook');
  const { videoId } = await fbVideoThreePhase(page, 'video_reels', file,
    { video_state: 'PUBLISHED', description }, log);
  return { id: videoId, link: `https://www.facebook.com/reel/${videoId}` };
}

async function fbStories(page, files, log) {
  const ids = [];
  for (const [i, f] of files.entries()) {
    log(`Story ${i + 1}/${files.length}`);
    if (f.kind === 'video') {
      const { fin, videoId } = await fbVideoThreePhase(page, 'video_stories', f, {}, log);
      ids.push(fin.post_id || videoId);
    } else {
      const photoId = await fbUnpublishedPhoto(page, f);
      const r = await request(`${G()}/${page.id}/photo_stories`, {
        method: 'POST', form: { photo_id: photoId, access_token: page.token },
      });
      ids.push(r.post_id || photoId);
    }
  }
  return { id: ids.join(','), link: `https://www.facebook.com/${page.id}` };
}

module.exports = { authUrl, exchangeCode, igFeed, igReel, igStories, fbFeed, fbReel, fbStories };
