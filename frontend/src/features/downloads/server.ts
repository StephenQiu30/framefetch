import 'server-only';

import { sameSite, workspaceAccess } from '@/features/access/session';
import { jobPattern, publicLink } from './contract';

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function historyConfigured() {
  const key = process.env.FRAMEFETCH_SINGLE_OWNER_HISTORY_KEY;
  return (
    !!key &&
    /^[!-~]{32,}$/.test(key) &&
    key !== process.env.FRAMEFETCH_ACCESS_KEY &&
    key !== process.env.FRAMEFETCH_IMPORT_KEY
  );
}

function fail(status: number) {
  return Response.json({ status }, { status, headers: privateHeaders });
}

/** Expose only authorized download operations without forwarding browser credentials. */
export async function forwardDownload(request: Request, parts: string[]) {
  if (!sameSite(request)) return fail(403);
  const access = await workspaceAccess();
  if (access.mode === 'login' || access.mode === 'unavailable')
    return fail(401);

  const [id, path] = parts;
  const submit = request.method === 'POST';
  const history = request.method === 'GET' && parts.length === 0;
  if (history && !historyConfigured()) return fail(403);
  const file = path === 'file';
  if (
    submit || history
      ? parts.length !== 0
      : !jobPattern.test(id) || parts.length > 2 || (path && !file)
  )
    return fail(404);

  let body: string | undefined;
  if (submit) {
    if (!request.headers.get('content-type')?.startsWith('application/json'))
      return fail(415);
    if (Number(request.headers.get('content-length')) > 32768) return fail(413);
    const data: unknown = await request.json().catch(() => null);
    if (
      !data ||
      typeof data !== 'object' ||
      !('url' in data) ||
      typeof data.url !== 'string' ||
      !publicLink(data.url)
    )
      return fail(422);
    body = JSON.stringify({ url: data.url });
  }

  const origin = process.env.FRAMEFETCH_API_ORIGIN || 'http://127.0.0.1:18111';
  const endpoint =
    '/api/downloads' + (submit || history ? '' : '/' + parts.join('/'));
  try {
    const target = new URL(endpoint, origin);
    const upstream = new Headers();
    if (history) {
      if (
        !['127.0.0.1', '[::1]', 'localhost'].includes(target.hostname) ||
        !['http:', 'https:'].includes(target.protocol)
      )
        return fail(403);
      upstream.set(
        'X-Framefetch-History',
        process.env.FRAMEFETCH_SINGLE_OWNER_HISTORY_KEY!,
      );
    }
    const range = file && request.headers.get('range');
    if (range) upstream.set('Range', range);
    if (submit) upstream.set('Content-Type', 'application/json');
    const response = await fetch(target, {
      method: request.method,
      body,
      headers: upstream,
      cache: 'no-store',
      redirect: 'error',
      signal: file
        ? request.signal
        : AbortSignal.any([request.signal, AbortSignal.timeout(14000)]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return fail(response.status);
    }
    const type = response.headers.get('content-type')?.split(';')[0];
    if (
      (response.status !== (submit ? 202 : 200) &&
        !(file && range && response.status === 206)) ||
      type !== (file ? 'video/mp4' : 'application/json')
    ) {
      await response.body?.cancel();
      return fail(502);
    }
    const headers = new Headers(privateHeaders);
    headers.set('Content-Type', type);
    if (file) {
      headers.set(
        'Content-Disposition',
        (new URL(request.url).searchParams.has('preview')
          ? 'inline'
          : 'attachment') +
          '; filename="' +
          id +
          '.mp4"',
      );
      for (const name of ['accept-ranges', 'content-range']) {
        const value = response.headers.get(name);
        if (value) headers.set(name, value);
      }
      const size = response.headers.get('content-length');
      if (size) headers.set('Content-Length', size);
    }
    return new Response(response.body, { status: response.status, headers });
  } catch (error) {
    return fail(
      error instanceof Error && error.name === 'TimeoutError' ? 504 : 502,
    );
  }
}
