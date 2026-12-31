export const jobPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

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
  Partial<Pick<FramefetchApi.Download, 'result' | 'fps' | 'error'>>;

export function validFile(
  result: FramefetchApi.FileSummary | null | undefined,
): result is FramefetchApi.FileSummary {
  return (
    !!result &&
    [result.width, result.height, result.size].every(
      (value) => Number.isSafeInteger(value) && value > 0,
    ) &&
    Number.isFinite(result.duration) &&
    result.duration > 0 &&
    typeof result.sha256 === 'string' &&
    /^[a-f0-9]{64}$/i.test(result.sha256)
  );
}
