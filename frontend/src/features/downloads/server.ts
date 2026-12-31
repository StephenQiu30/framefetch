import 'server-only';

import { sameSite, workspaceAccess } from '@/features/access/session';
import { jobPattern, publicLink } from './contract';

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

function fail(status: number) {
  return Response.json({ status }, { status, headers: privateHeaders });
}

/** Expose just the three download operations without forwarding browser credentials. */
export async function forwardDownload(request: Request, parts: string[]) {
  if (!sameSite(request)) return fail(403);
  const access = await workspaceAccess();
  if (access.mode === 'login' || access.mode === 'unavailable')
    return fail(401);

  const [id, path] = parts;
  const submit = request.method === 'POST';
  const file = path === 'file';
  if (
    submit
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
  const endpoint = '/api/downloads' + (submit ? '' : '/' + parts.join('/'));
  try {
    const response = await fetch(new URL(endpoint, origin), {
      method: request.method,
      body,
      headers: submit ? { 'Content-Type': 'application/json' } : undefined,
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
      response.status !== (submit ? 202 : 200) ||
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
        'attachment; filename="' + id + '.mp4"',
      );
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
