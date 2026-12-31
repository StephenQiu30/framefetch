import { forwardImport } from '@/features/imports/server';

type Context = RouteContext<'/api/imports/[[...parts]]'>;

async function handle(request: Request, context: Context) {
  const { parts = [] } = await context.params;
  return forwardImport(request, parts);
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
