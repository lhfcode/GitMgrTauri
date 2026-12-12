export const MAX_WALLPAPER_BYTES = 8 * 1024 * 1024;
export const WALLPAPER_ACCEPT = ".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp";

const messages = {
  size: ["背景图片不能超过 8 MiB。", "The background image must be at most 8 MiB."],
  format: ["请选择 PNG、JPEG 或 WebP 图片，仅修改扩展名不能转换格式。", "Choose a PNG, JPEG, or WebP image. Renaming the extension does not convert it."],
  read: ["无法读取这张图片，请确认文件在本机且可读取。", "Could not read the image. Make sure the file is available locally and readable."],
  decode: ["无法解码这张图片。文件可能损坏或使用了不兼容的编码；请用系统照片或画图打开，再另存为 PNG 或 JPEG 后重试。", "Could not decode this image. It may be damaged or use an incompatible encoding. Open it in Photos or Paint, save a new PNG or JPEG, and retry."],
} as const;

export class WallpaperError extends Error {
  constructor(readonly code: keyof typeof messages) { super(messages[code][0]); }
}

export function describeWallpaperError(error: unknown, english: boolean) {
  return error instanceof WallpaperError ? messages[error.code][english ? 1 : 0] : String(error);
}

// Tauri can deliver a raw reply as a byte array when its WebView IPC falls back to postMessage.
export function unpackWallpaper(payload: unknown): ArrayBuffer {
  if (payload instanceof ArrayBuffer) return payload;
  if (!Array.isArray(payload)) throw new WallpaperError("read");
  if (payload.length > MAX_WALLPAPER_BYTES) throw new WallpaperError("size");
  if (!payload.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) throw new WallpaperError("read");
  return Uint8Array.from(payload).buffer;
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((byte, i) => bytes[offset + i] === byte);
}

function wallpaperMime(buffer: ArrayBuffer) {
  if (buffer.byteLength > MAX_WALLPAPER_BYTES) throw new WallpaperError("size");
  const bytes = new Uint8Array(buffer);
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  throw new WallpaperError("format");
}

export async function readWallpaperFile(file: File) {
  if (file.size > MAX_WALLPAPER_BYTES) throw new WallpaperError("size");
  try { return await file.arrayBuffer(); }
  catch { throw new WallpaperError("read"); }
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject();
    reader.onerror = reader.onabort = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function decode(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight) throw new WallpaperError("decode");
}

export function releaseWallpaper(url: string) {
  if (url.startsWith("blob:")) URL.revokeObjectURL(url);
}

export async function prepareWallpaper(buffer: ArrayBuffer) {
  // Use the bytes rather than trusting the name or the OS MIME mapping.
  const blob = new Blob([buffer], { type: wallpaperMime(buffer) });
  let url = "";
  try {
    url = URL.createObjectURL(blob);
    await decode(url);
    return url;
  } catch { releaseWallpaper(url); }

  // A WebView that cannot decode an object URL can still load an inline image.
  try {
    url = await toDataUrl(blob);
    await decode(url);
    return url;
  } catch { throw new WallpaperError("decode"); }
}