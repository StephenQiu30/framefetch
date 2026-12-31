export { resourceId as jobPattern, validFile } from '@/lib/media';

const hiddenCharacters = /[\p{Cf}]/u;
const privateField =
  /^(?:access_token|api_key|apikey|auth|authorization|cookie|credential|expires|key-pair-id|password|policy|refresh_token|session|sessionid|sig|signature|token|auth_token|oauth_token|session_id|hdnts|hdnea|xsec_token|x-amz-.*|x-goog-.*)$/i;
const pairs = new Map([
  ['「', '」'],
  ['“', '”'],
  ['《', '》'],
  ['<', '>'],
  ['（', '）'],
  ['(', ')'],
  ['[', ']'],
  ['【', '】'],
  ['"', '"'],
  ["'", "'"],
]);

function sensitive(query: string) {
  for (const key of new URLSearchParams(query).keys()) {
    if (key.includes('%') || privateField.test(key.trim())) return true;
  }
  return false;
}

// Pasting can include line breaks, which a URL input silently strips.
// Count targets before extracting text or applying the field length cap.
export function pastedLink(text: string): string | null {
  if (!text || text.length > 4096 || hiddenCharacters.test(text)) return null;
  const targets = [
    ...text.matchAll(
      /(?:[a-z][a-z\d+.-]*:\/\/|(?:javascript|file|data|blob|mailto):)/gi,
    ),
  ];
  if (targets.length !== 1) return null;
  const start = targets[0].index;
  const before = text[start - 1];
  const end = pairs.get(before);
  if (before && !end && !/\s/.test(before)) return null;
  let link = text.slice(start).split(/\s/, 1)[0];
  if (end) {
    if (!link.endsWith(end)) return null;
    link = link.slice(0, -1);
  }
  if (/[「」“”《》【】（）。，、；！？<>"']|[.,;!?)\]]$/.test(link))
    return null;
  return publicLink(link) ? link : null;
}

export function publicLink(input: string) {
  if (
    !/^https?:\/\/[^/?#@]+(?:[/?#]|$)/i.test(input) ||
    /\s/.test(input) ||
    input.length > 4096
  )
    return false;
  try {
    const url = new URL(input);
    if (
      hiddenCharacters.test(input) ||
      input.includes('\\') ||
      url.username ||
      url.password ||
      !url.hostname ||
      (url.port && !['80', '443'].includes(url.port))
    )
      return false;
    let target = input.slice(input.indexOf('://') + 3);
    for (let pass = 0; pass < 3; pass++) {
      if (
        /(?:https?|file|ftp|javascript|data|blob|mailto):|[=?&#]\/\//i.test(
          target,
        )
      )
        return false;
      // Decode ASCII markers only for inspection. A literal encoded percent
      // in a path remains valid when there is no second encoding layer.
      const decoded = target.replace(/%([\da-f]{2})/gi, (_, hex: string) =>
        String.fromCharCode(parseInt(hex, 16)),
      );
      if (decoded === target) break;
      if (pass === 2) return false;
      target = decoded;
    }
    const fragment = url.hash.slice(1);
    return (
      !sensitive(url.search) &&
      !sensitive(fragment) &&
      !sensitive(fragment.slice(fragment.indexOf('?') + 1))
    );
  } catch {
    return false;
  }
}

export type Job = Pick<FramefetchApi.Download, 'id' | 'status'> &
  Partial<
    Pick<FramefetchApi.Download, 'result' | 'fps' | 'error' | 'failures'>
  >;
