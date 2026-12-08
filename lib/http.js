// Mic ajutor pentru cereri HTTP către API-uri (folosește fetch din Node 20+).
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)).toString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(url, { method = 'GET', form, json, headers = {}, body } = {}) {
  const opts = { method, headers: { ...headers } };
  if (form) {
    opts.body = qs(form);
    opts.headers['Content-Type'] = 'application/x-www-form-urlencoded';
  } else if (json !== undefined) {
    opts.body = JSON.stringify(json);
    opts.headers['Content-Type'] = 'application/json; charset=UTF-8';
  } else if (body !== undefined) {
    opts.body = body;
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch (e) {
    throw new Error(`Nu pot contacta ${new URL(url).host}: ${e.cause?.message || e.message}`);
  }
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 500) }; }
  if (!res.ok) {
    const msg = data?.error?.error_user_msg || data?.error?.message || data?.error_description
      || (typeof data?.error === 'string' ? data.error : '') || data?.raw || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

module.exports = { request, qs, sleep };
