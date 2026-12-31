export const resourceId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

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

export function fileDuration(seconds: number) {
  const total = Math.floor(seconds);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function fileSize(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unit = Math.min(
    units.length - 1,
    Math.max(0, Math.floor(Math.log10(bytes) / 3)),
  );
  return (
    Number((bytes / 1000 ** unit).toFixed(unit === 0 ? 0 : 1)) +
    ' ' +
    units[unit]
  );
}
