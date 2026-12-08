// Logare directă cu Instagram (Instagram API with Instagram Login).
// Publicarea propriu-zisă folosește aceleași funcții ca în meta.js (igFeed, igReel, igStories).
const cfg = require('./config');
const { request, qs } = require('./http');

const redirectUri = () => `${cfg.publicUrl}/auth/instagram/callback`;
const SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'];
const graph = () => `${cfg.igGraphBase}/${cfg.graphVersion}`;

function authUrl(state) {
  return `${cfg.igAuthBase}/oauth/authorize?${qs({
    client_id: cfg.igAppId, redirect_uri: redirectUri(), response_type: 'code',
    scope: SCOPES.join(','), state, enable_fb_login: '0', force_reauth: 'true',
  })}`;
}

async function exchangeCode(code) {
  const short = await request(`${cfg.igApiBase}/oauth/access_token`, {
    method: 'POST',
    form: {
      client_id: cfg.igAppId, client_secret: cfg.igAppSecret, grant_type: 'authorization_code',
      redirect_uri: redirectUri(), code: code.replace(/#_$/, ''),
    },
  });
  const tok = short.data?.[0] || short;
  const long = await request(`${cfg.igGraphBase}/access_token?${qs({
    grant_type: 'ig_exchange_token', client_secret: cfg.igAppSecret, access_token: tok.access_token,
  })}`);
  const me = await request(`${graph()}/me?${qs({
    fields: 'user_id,username,profile_picture_url,account_type', access_token: long.access_token,
  })}`);
  return {
    token: long.access_token,
    expiresAt: Date.now() + (long.expires_in || 5184000) * 1000,
    id: me.user_id || me.id || tok.user_id,
    username: me.username,
    picture: me.profile_picture_url || null,
    connectedAt: Date.now(),
  };
}

// Tokenul ține 60 de zile; îl reîmprospătăm automat când mai are sub 10 zile.
async function ensureFresh(acc) {
  if (acc.expiresAt - Date.now() > 10 * 86400e3) return acc;
  const r = await request(`${cfg.igGraphBase}/refresh_access_token?${qs({
    grant_type: 'ig_refresh_token', access_token: acc.token,
  })}`);
  return { ...acc, token: r.access_token, expiresAt: Date.now() + (r.expires_in || 5184000) * 1000 };
}

const ctx = (acc) => ({ base: graph(), id: acc.id, token: acc.token, username: acc.username });

module.exports = { authUrl, exchangeCode, ensureFresh, ctx };
