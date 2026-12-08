// Stocare simplă într-un fișier JSON (un singur utilizator).
const fs = require('fs');
const path = require('path');
const cfg = require('./config');

const file = path.join(cfg.dataDir, 'store.json');
fs.mkdirSync(path.join(cfg.dataDir, 'media'), { recursive: true });

let state = { meta: null, tiktok: null, posts: [] };
if (fs.existsSync(file)) {
  try { state = { ...state, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch (e) { console.error('store.json corupt, pornesc gol:', e.message); }
}

function save() {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

module.exports = {
  get: () => state,
  save,
  set(key, value) { state[key] = value; save(); },
  addPost(post) {
    state.posts.unshift(post);
    state.posts = state.posts.slice(0, 200);
    save();
  },
  findPost: (id) => state.posts.find((p) => p.id === id),
  mediaDir: path.join(cfg.dataDir, 'media'),
};
