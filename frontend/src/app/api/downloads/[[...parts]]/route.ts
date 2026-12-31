import { forwardDownload } from '@/features/downloads/server';

type Context = RouteContext<'/api/downloads/[[...parts]]'>;

async function handle(request: Request, context: Context) {
  const { parts = [] } = await context.params;
  return forwardDownload(request, parts);
}

export { handle as GET, handle as POST };
