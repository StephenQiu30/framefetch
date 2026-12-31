// Only the local invitation selects a port. The tab can supply one work ID.
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const secret = /^[A-Za-z0-9_-]{43}$/;
const endpoints = new Set([
  'proof',
  'exchange',
  'resume',
  'prepare',
  'confirm',
  'cancel',
  'disconnect',
]);
export const permission = { origins: ['http://127.0.0.1/*'] };

export function invitation(text) {
  const [port, pair_id, token, ...extra] = text.trim().split('.');
  if (
    extra.length ||
    !/^[1-9][0-9]{0,4}$/.test(port) ||
    Number(port) > 65535 ||
    !uuid.test(pair_id) ||
    !secret.test(token)
  )
    return null;
  return { port, pair_id, token };
}

export function workId(text) {
  try {
    const url = new URL(text);
    if (url.origin !== 'https://framatube.org' || url.username || url.password)
      return null;
    const id = /^\/(?:w|videos\/watch)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    if (uuid.test(id) || /^[a-km-zA-HJ-NP-Z1-9]{22}$/.test(id)) return id;
  } catch {
    /* An inaccessible tab has no usable locator. */
  }
  return null;
}

export function origin(pair) {
  if (!invitation([pair.port, pair.pair_id, pair.token].join('.')))
    throw new Error('invalid');
  return 'http://127.0.0.1:' + pair.port;
}

const options = {
  credentials: 'omit',
  cache: 'no-store',
  redirect: 'error',
  referrerPolicy: 'no-referrer',
};

async function post(pair, endpoint, fields) {
  if (!endpoints.has(endpoint)) throw new Error('invalid');
  const headers = { 'Content-Type': 'application/json' };
  if (endpoint !== 'proof') headers.Authorization = 'Bearer ' + pair.token;
  const res = await fetch(origin(pair) + '/api/pairing/' + endpoint, {
    ...options,
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(5000),
    body: JSON.stringify({ ...fields, pair_id: pair.pair_id }),
  });
  if (!res.ok) throw new Error(String(res.status));
  if (res.status !== 204) return res.json();
}

// Verify a fresh server proof before sending credentials to a loopback port.
async function verify(pair) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const nonce = Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join(
    '',
  );
  const { proof } = await post(pair, 'proof', { nonce });
  if (typeof proof !== 'string' || !/^[a-f0-9]{64}$/.test(proof))
    throw new Error('invalid');
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(pair.token),
  );
  const key = await crypto.subtle.importKey(
    'raw',
    digest,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const signature = Uint8Array.from(proof.match(/../g), (x) => parseInt(x, 16));
  const input = encoder.encode([pair.port, pair.pair_id, nonce].join('.'));
  if (!(await crypto.subtle.verify('HMAC', key, signature, input)))
    throw new Error('invalid');
}

export async function call(pair, action, fields = {}, checkTab) {
  await verify(pair);
  if (checkTab) await checkTab();
  return post(pair, action, fields);
}

export function downloadUrl(pair, id) {
  if (!uuid.test(id)) throw new Error('invalid');
  return origin(pair) + '/api/downloads/' + id;
}

export async function status(pair, id, checkTab) {
  await verify(pair);
  if (checkTab) await checkTab();
  const response = await fetch(downloadUrl(pair, id), {
    ...options,
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('offline');
  const job = await response.json();
  if (job.id !== id) throw new Error('invalid');
  return job;
}
