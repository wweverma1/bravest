export const MAX_IMAGE_EDGE = 512;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES = 2;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function scaledSize(w: number, h: number, max = MAX_IMAGE_EDGE): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

export async function downscaleBlob(blob: Blob): Promise<string | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') return null;
  const bitmap = await createImageBitmap(blob);
  try {
    const { width, height } = scaledSize(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    return `data:image/jpeg;base64,${toBase64(new Uint8Array(await out.arrayBuffer()))}`;
  } finally {
    bitmap.close();
  }
}

export async function fetchThumbnails(urls: string[] | undefined, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const picked = (urls ?? []).filter((u) => /^https:\/\//i.test(u)).slice(0, MAX_IMAGES);
  const results = await Promise.all(
    picked.map(async (url) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      try {
        const res = await fetchImpl(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctrl.signal });
        if (!res.ok || !/^image\//i.test(res.headers.get('content-type') ?? '')) return null;
        const len = Number(res.headers.get('content-length') ?? 0);
        if (len > MAX_IMAGE_BYTES) return null;
        const blob = await res.blob();
        if (blob.size > MAX_IMAGE_BYTES) return null;
        return await downscaleBlob(blob);
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return results.filter((x): x is string => !!x);
}
