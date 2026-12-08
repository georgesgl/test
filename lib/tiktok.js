// TikTok Content Posting API (Direct Post).
const fs = require('fs');
const cfg = require('./config');
const { request, qs, sleep } = require('./http');

const redirectUri = () => `${cfg.publicUrl}/auth/tiktok/callback`;
const SCOPES = ['user.info.basic', 'video.publish'];

const FRIENDLY = {
  unaudited_client_can_only_post_to_private_accounts:
    'Aplicația TikTok nu e încă aprobată (audit). Până la aprobare poți posta doar dacă contul TikTok e setat pe privat, iar postarea iese „Doar eu”.',
  privacy_level_option_mismatch: 'Nivelul de vizibilitate ales nu e permis pentru acest cont.',
  spam_risk_too_many_posts: 'TikTok a limitat temporar postările (prea multe într-o zi). Încearcă mai târziu.',
  spam_risk_user_banned_from_posting: 'Contul TikTok nu are voie să posteze momentan.',
  url_ownership_unverified: 'Domeniul aplicației nu e verificat în TikTok Developers (necesar pentru postări foto).',
  access_token_invalid: 'Sesiunea TikTok a expirat. Reconectează-te la TikTok din portal.',
  scope_not_authorized: 'Lipsește permisiunea video.publish. Reconectează-te la TikTok.',
  rate_limit_exceeded: 'Prea multe cereri către TikTok. Încearcă din nou în câteva minute.',
};

function authUrl(state) {
  return `${cfg.tiktokAuthBase}/v2/auth/authorize/?${qs({
    client_key: cfg.tiktokClientKey, scope: SCOPES.join(','), response_type: 'code',
    redirect_uri: redirectUri(), state,
  })}`;
}

function tokenFrom(r) {
  if (r.error && r.error !== 'ok' && typeof r.error === 'string') throw new Error(r.error_description || r.error);
  return {
    accessToken: r.access_token,
    refreshToken: r.refresh_token,
    expiresAt: Date.now() + (r.expires_in || 86400) * 1000,
    refreshExpiresAt: Date.now() + (r.refresh_expires_in || 31536000) * 1000,
    openId: r.open_id,
  };
}

async function exchangeCode(code) {
  const r = await request(`${cfg.tiktokApiBase}/v2/oauth/token/`, {
    method: 'POST',
    form: {
      client_key: cfg.tiktokClientKey, client_secret: cfg.tiktokClientSecret, code,
      grant_type: 'authorization_code', redirect_uri: redirectUri(),
    },
  });
  const acc = tokenFrom(r);
  try {
    const u = await request(`${cfg.tiktokApiBase}/v2/user/info/?fields=open_id,display_name,avatar_url`, {
      headers: { Authorization: `Bearer ${acc.accessToken}` },
    });
    acc.displayName = u.data?.user?.display_name || null;
    acc.avatar = u.data?.user?.avatar_url || null;
  } catch { /* opțional */ }
  acc.connectedAt = Date.now();
  return acc;
}

// Tokenul de acces ține 24 h; îl reîmprospătăm automat cu refresh token-ul (365 zile).
async function ensureFresh(acc) {
  if (acc.expiresAt - Date.now() > 5 * 60e3) return acc;
  const r = await request(`${cfg.tiktokApiBase}/v2/oauth/token/`, {
    method: 'POST',
    form: {
      client_key: cfg.tiktokClientKey, client_secret: cfg.tiktokClientSecret,
      grant_type: 'refresh_token', refresh_token: acc.refreshToken,
    },
  });
  return { ...acc, ...tokenFrom(r) };
}

async function call(acc, path, body) {
  let r;
  try {
    r = await request(`${cfg.tiktokApiBase}${path}`, {
      method: 'POST', json: body || {}, headers: { Authorization: `Bearer ${acc.accessToken}` },
    });
  } catch (e) {
    const code = e.data?.error?.code;
    throw new Error(FRIENDLY[code] || e.data?.error?.message || e.message);
  }
  if (r.error && r.error.code && r.error.code !== 'ok') {
    throw new Error(FRIENDLY[r.error.code] || `${r.error.code}: ${r.error.message}`);
  }
  return r.data || {};
}

const creatorInfo = (acc) => call(acc, '/v2/post/publish/creator_info/query/');

function postInfo(o, extra = {}) {
  return {
    privacy_level: o.privacy,
    disable_comment: !o.allowComment,
    brand_content_toggle: !!o.brandedContent,
    brand_organic_toggle: !!o.yourBrand,
    ...extra,
  };
}

async function waitStatus(acc, publishId, log) {
  for (let i = 0; i < cfg.maxPolls; i++) {
    const s = await call(acc, '/v2/post/publish/status/fetch/', { publish_id: publishId });
    if (s.status === 'PUBLISH_COMPLETE') {
      const id = s.publicaly_available_post_id?.[0] || s.publicly_available_post_id?.[0];
      return { id: id ? String(id) : publishId, link: null };
    }
    if (s.status === 'FAILED') throw new Error(`TikTok a respins postarea: ${s.fail_reason || 'motiv necunoscut'}`);
    if (i === 0) log('TikTok procesează postarea…');
    await sleep(cfg.pollMs);
  }
  return { id: publishId, link: null, note: 'Încă în procesare la TikTok — verifică în aplicație.' };
}

// Împărțirea fișierului în bucăți conform regulilor TikTok (5–64 MB/bucată, ultima poate fi mai mare).
function chunking(size) {
  const MB = 1024 * 1024;
  if (size <= 64 * MB) return { chunkSize: size, count: 1 };
  const chunkSize = 10 * MB;
  return { chunkSize, count: Math.floor(size / chunkSize) };
}

async function publishVideo(acc, file, o, log) {
  const size = fs.statSync(file.path).size;
  const { chunkSize, count } = chunking(size);
  log('Inițializez încărcarea pe TikTok');
  const init = await call(acc, '/v2/post/publish/video/init/', {
    post_info: postInfo(o, {
      title: o.caption || '',
      disable_duet: !o.allowDuet,
      disable_stitch: !o.allowStitch,
      is_aigc: !!o.isAigc,
    }),
    source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunkSize, total_chunk_count: count },
  });
  const fd = fs.openSync(file.path, 'r');
  try {
    for (let i = 0; i < count; i++) {
      const start = i * chunkSize;
      const end = i === count - 1 ? size - 1 : start + chunkSize - 1;
      const buf = Buffer.alloc(end - start + 1);
      fs.readSync(fd, buf, 0, buf.length, start);
      log(`Trimit video-ul la TikTok (${i + 1}/${count})`);
      const res = await fetch(init.upload_url, {
        method: 'PUT',
        headers: {
          'Content-Type': file.mime || 'video/mp4',
          'Content-Length': String(buf.length),
          'Content-Range': `bytes ${start}-${end}/${size}`,
        },
        body: buf,
      });
      if (!res.ok && res.status !== 206 && res.status !== 201) {
        throw new Error(`Încărcarea la TikTok a eșuat (HTTP ${res.status}).`);
      }
    }
  } finally { fs.closeSync(fd); }
  return waitStatus(acc, init.publish_id, log);
}

async function publishPhotos(acc, files, o, log) {
  log(`Trimit ${files.length} fotografii la TikTok`);
  const init = await call(acc, '/v2/post/publish/content/init/', {
    post_info: postInfo(o, { title: (o.title || '').slice(0, 90), description: o.caption || '', auto_add_music: !!o.autoMusic }),
    source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: files.map((f) => f.url) },
    post_mode: 'DIRECT_POST',
    media_type: 'PHOTO',
  });
  return waitStatus(acc, init.publish_id, log);
}

module.exports = { authUrl, exchangeCode, ensureFresh, creatorInfo, publishVideo, publishPhotos };
