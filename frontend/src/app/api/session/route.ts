import {
  sameSite,
  signIn,
  signOut,
  workspaceAccess,
} from '@/features/access/session';

function empty(status: number) {
  return new Response(null, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export async function GET(request: Request) {
  if (!sameSite(request)) return empty(403);
  const access = await workspaceAccess();
  return empty(access.mode === 'owner' || access.mode === 'local' ? 204 : 401);
}

export async function POST(request: Request) {
  if (
    !sameSite(request) ||
    !request.headers.get('content-type')?.startsWith('application/json')
  )
    return empty(403);
  if (Number(request.headers.get('content-length')) > 8192) return empty(413);
  const input: unknown = await request.json().catch(() => null);
  const key =
    input && typeof input === 'object' && 'key' in input ? input.key : null;
  const secure = new URL(request.headers.get('origin')!).protocol === 'https:';
  return empty(await signIn(key, secure));
}

export async function DELETE(request: Request) {
  if (!sameSite(request)) return empty(403);
  await signOut();
  return empty(204);
}
