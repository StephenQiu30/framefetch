export { resourceId as jobPattern, validFile } from '@/lib/media';

export function publicLink(input: string) {
  if (!/^https?:\/\//i.test(input) || /\s/.test(input) || input.length > 4096)
    return false;
  try {
    const url = new URL(input);
    return !url.username && !url.password && !!url.hostname;
  } catch {
    return false;
  }
}

export type Job = Pick<FramefetchApi.Download, 'id' | 'status'> &
  Partial<
    Pick<FramefetchApi.Download, 'result' | 'fps' | 'error' | 'failures'>
  >;
