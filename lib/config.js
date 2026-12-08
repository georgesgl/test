// Configurație: citește variabilele din .env (dacă există) și din mediul serverului.
const fs = require('fs');
const path = require('path');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = (k, d = '') => (process.env[k] ?? d).trim();
const publicUrl = env('PUBLIC_URL', 'http://localhost:3000').replace(/\/+$/, '');

module.exports = {
  port: Number(env('PORT', '3000')),
  publicUrl,
  appPassword: env('APP_PASSWORD'),
  sessionSecret: env('SESSION_SECRET', 'schimba-asta'),
  dataDir: path.resolve(env('DATA_DIR', path.join(__dirname, '..', 'data'))),
  accountLabel: env('ACCOUNT_LABEL', '@traditionalbypalmyra'),
  mediaKeepHours: Number(env('MEDIA_KEEP_HOURS', '72')),

  metaAppId: env('META_APP_ID'),
  metaAppSecret: env('META_APP_SECRET'),
  metaConfigId: env('META_CONFIG_ID'), // opțional (Facebook Login for Business)
  // Pagina de Facebook preferată (facebook.com/profile.php?id=61597222323641)
  metaPageId: env('META_PAGE_ID', '61597222323641'),
  graphVersion: env('GRAPH_VERSION', 'v26.0'),
  metaGraphBase: env('META_GRAPH_BASE', 'https://graph.facebook.com'),
  metaVideoBase: env('META_VIDEO_BASE', 'https://graph-video.facebook.com'),
  metaDialogBase: env('META_DIALOG_BASE', 'https://www.facebook.com'),

  // „Instagram API with Instagram Login” (aplicația Instagram din același Meta App)
  igAppId: env('INSTAGRAM_APP_ID'),
  igAppSecret: env('INSTAGRAM_APP_SECRET'),
  igAuthBase: env('INSTAGRAM_AUTH_BASE', 'https://www.instagram.com'),
  igApiBase: env('INSTAGRAM_API_BASE', 'https://api.instagram.com'),
  igGraphBase: env('INSTAGRAM_GRAPH_BASE', 'https://graph.instagram.com'),

  tiktokClientKey: env('TIKTOK_CLIENT_KEY'),
  tiktokClientSecret: env('TIKTOK_CLIENT_SECRET'),
  tiktokAuthBase: env('TIKTOK_AUTH_BASE', 'https://www.tiktok.com'),
  tiktokApiBase: env('TIKTOK_API_BASE', 'https://open.tiktokapis.com'),

  pollMs: Number(env('POLL_MS', '5000')),
  maxPolls: Number(env('MAX_POLLS', '120')), // 120 × 5 s = 10 minute
};
