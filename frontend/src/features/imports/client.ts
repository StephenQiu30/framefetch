import { request, RequestError } from '@/api/request';
import { resourceId, validFile } from '@/lib/media';

export type ImportReceipt = {
  id: string;
  status: 'uploading' | 'queued' | 'checking' | 'ready' | 'failed';
  size: number;
  received: number;
  result: FramefetchApi.FileSummary | null;
  audio: boolean | null;
  fps: number | null;
  error: string | null;
};

export type Inventory = {
  part_bytes: number;
  max_bytes: number;
  available_bytes: number;
  items: ImportReceipt[];
};

const base = '/api/imports';
const statuses = new Set([
  'uploading',
  'queued',
  'checking',
  'ready',
  'failed',
]);

function receipt(item: ImportReceipt): ImportReceipt {
  if (
    !item ||
    !resourceId.test(item.id) ||
    !statuses.has(item.status) ||
    !Number.isSafeInteger(item.size) ||
    item.size <= 0 ||
    !Number.isSafeInteger(item.received) ||
    item.received < 0 ||
    (item.status === 'ready' &&
      (!validFile(item.result) ||
        item.result.size !== item.size ||
        typeof item.audio !== 'boolean' ||
        !item.fps ||
        !Number.isFinite(item.fps) ||
        item.fps <= 0))
  )
    throw new Error('Invalid receipt');
  return item;
}

export async function inventory(signal: AbortSignal) {
  const data = await request<Inventory>(base, { method: 'GET', signal });
  if (
    !data ||
    !Number.isSafeInteger(data.part_bytes) ||
    data.part_bytes <= 0 ||
    data.part_bytes > 4 * 1024 ** 2 ||
    !Number.isSafeInteger(data.max_bytes) ||
    data.max_bytes <= 0 ||
    !Number.isSafeInteger(data.available_bytes) ||
    data.available_bytes < 0 ||
    !Array.isArray(data.items)
  )
    throw new Error('Invalid inventory');
  data.items.forEach(receipt);
  return data;
}

export async function inspectSelection(file: File, limit: number) {
  if (file.size > limit) return '文件超过单次导入上限，请选择较小的视频。';
  if (
    !file.size ||
    !/\.mp4$/i.test(file.name) ||
    (file.type && file.type !== 'video/mp4') ||
    (await file.slice(4, 8).text()) !== 'ftyp'
  )
    return '请选择一份 MP4 视频文件。压缩包、空文件和其他格式无法导入。';
  return '';
}

export type Progress = {
  phase: 'hash' | 'send';
  bytes: number;
  id?: string;
};

/** Hash a bounded slice at a time. No filename, path or source URL leaves the page. */
export async function upload(
  file: File,
  partBytes: number,
  signal: AbortSignal,
  update: (progress: Progress) => void,
) {
  const parts: string[] = [];
  const part = (index: number) =>
    file.slice(index * partBytes, (index + 1) * partBytes);
  for (let offset = 0; offset < file.size; offset += partBytes) {
    signal.throwIfAborted();
    const bytes = await part(parts.length).arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    signal.throwIfAborted();
    parts.push(
      Array.from(new Uint8Array(digest), (v) =>
        v.toString(16).padStart(2, '0'),
      ).join(''),
    );
    update({ phase: 'hash', bytes: Math.min(offset + partBytes, file.size) });
  }
  let item = receipt(
    await request<ImportReceipt>(base, {
      method: 'POST',
      signal,
      data: {
        id: crypto.randomUUID(),
        size: file.size,
        confirmed: true,
        parts,
      },
    }),
  );
  const id = item.id;
  if (item.size !== file.size || item.received > parts.length)
    throw new Error('Mismatched manifest');
  while (item.status === 'uploading') {
    signal.throwIfAborted();
    const index = item.received;
    if (index >= parts.length) throw new Error('Missing event');
    update({ phase: 'send', bytes: index * partBytes, id });
    item = receipt(
      await request<ImportReceipt>(base + '/' + id + '/parts/' + index, {
        method: 'PUT',
        signal,
        timeout: 60000,
        data: part(index),
        headers: { 'Content-Type': 'application/octet-stream' },
      }),
    );
    if (item.id !== id || item.received <= index || item.size !== file.size)
      throw new Error('Mismatched receipt');
  }
  if (item.status === 'failed') throw new RequestError('http', 409);
  return item;
}

export async function removeImport(item: ImportReceipt, signal: AbortSignal) {
  if (!resourceId.test(item.id)) throw new Error('Invalid receipt');
  await request(
    base + '/' + item.id + (item.status === 'ready' ? '/file' : ''),
    {
      method: 'DELETE',
      signal,
    },
  );
}

export function importFailure(error: unknown) {
  if (error instanceof RequestError) {
    switch (error.status) {
      case 403:
      case 404:
        return '无法使用私人导入，请检查服务配置和访问权限。';
      case 409:
        return '导入状态或文件内容已变化。请刷新列表，重新选择原文件。';
      case 413:
        return '文件超过服务允许的大小。';
      case 415:
      case 422:
        return '请检查文件格式、大小和处理权确认。';
      case 507:
        return '个人存储空间不足，请先清理不再需要的素材。';
    }
  }
  return '无法确认最新结果。请刷新列表，重新选择同一文件可继续上传。';
}
