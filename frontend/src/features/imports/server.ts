import 'server-only';

import { sameSite, workspaceAccess } from '@/features/access/session';
import { resourceId } from '@/lib/media';

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function importsConfigured() {
  const key = process.env.FRAMEFETCH_IMPORT_KEY;
  return (
    !!key &&
    /^[!-~]{32,}$/.test(key) &&
    key !== process.env.FRAMEFETCH_ACCESS_KEY
  );
}

function empty(status: number) {
  const init = { status, headers: privateHeaders };
  return status === 204
    ? new Response(null, init)
    : Response.json({ status }, init);
}

/** The browser only sees owner-scoped receipts and checked media. */
export async function forwardImport(request: Request, parts: string[]) {
  if (!sameSite(request)) return empty(403);
  if (!importsConfigured()) return empty(404);
  if ((await workspaceAccess()).mode !== 'owner') return empty(401);

  const { method } = request;
  const [id, path, index] = parts;
  const file = parts.length === 2 && path === 'file';
  const read = file && method === 'GET';
  const put = method === 'PUT';
  const allowed =
    parts.length === 0
      ? method === 'POST' || method === 'GET'
      : resourceId.test(id) &&
        (read ||
          (method === 'DELETE' && (parts.length === 1 || file)) ||
          (put &&
            parts.length === 3 &&
            path === 'parts' &&
            /^(0|[1-9]\d{0,3})$/.test(index)));
  if (!allowed) return empty(404);

  const headers = new Headers();
  headers.set('Authorization', 'Bearer ' + process.env.FRAMEFETCH_IMPORT_KEY);
  if (put || method === 'POST') {
    const type = put ? 'application/octet-stream' : 'application/json';
    if (
      request.headers.get('content-type')?.split(';')[0] !== type ||
      !request.body
    )
      return empty(415);
    const length = Number(request.headers.get('content-length'));
    if (!Number.isSafeInteger(length) || length <= 0) return empty(411);
    if (length > (put ? 4 * 1024 ** 2 : 160 * 1024)) return empty(413);
    headers.set('Content-Type', type);
    headers.set('Content-Length', String(length));
  }
  try {
    const base = new URL(
      process.env.FRAMEFETCH_API_ORIGIN || 'http://127.0.0.1:18111',
    );
    if (
      !['http:', 'https:'].includes(base.protocol) ||
      !['127.0.0.1', '[::1]', 'localhost'].includes(base.hostname) ||
      base.username ||
      base.password
    )
      return empty(502);
    const suffix = parts.length ? '/' + parts.join('/') : '';
    // Forward the bounded stream only. Never forward browser auth or cookies.
    const init: RequestInit & { duplex?: 'half' } = {
      method,
      headers,
      ...(request.body && (put || method === 'POST')
        ? { body: request.body, duplex: 'half' as const }
        : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: read
        ? request.signal
        : AbortSignal.any([request.signal, AbortSignal.timeout(60000)]),
    };
    const response = await fetch(new URL('/api/imports' + suffix, base), init);
    if (!response.ok) {
      await response.body?.cancel();
      return empty(response.status);
    }
    if (method === 'DELETE' && response.status === 204) return empty(204);
    const type = read ? 'video/mp4' : 'application/json';
    if (
      response.status !== 200 ||
      response.headers.get('content-type')?.split(';')[0] !== type
    ) {
      await response.body?.cancel();
      return empty(502);
    }
    const output = new Headers(privateHeaders);
    output.set('Content-Type', type);
    if (read) {
      output.set(
        'Content-Disposition',
        'attachment; filename="' + id + '.mp4"',
      );
      const length = response.headers.get('content-length');
      if (length) output.set('Content-Length', length);
    }
    return new Response(response.body, { headers: output });
  } catch {
    return empty(502);
  }
}
