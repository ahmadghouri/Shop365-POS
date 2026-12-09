export const AVATAR_SIZE = 256;
export const PHOTO_MAX_SIDE = 1600;
export const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ['image/webp', 'image/avif', 'image/png', 'image/jpeg'];

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function decodeImage(file) {
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('Image is too large (max 10 MB)');
  }
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error('This image could not be read');
  }
}

/** Encodes as WebP; browsers that cannot encode WebP fall back to `fallbackType`. */
async function encodeCanvas(canvas, fallbackType) {
  const webp = await canvasToBlob(canvas, 'image/webp', 0.85);
  if (webp?.type === 'image/webp') {
    return webp;
  }
  const fallback = await canvasToBlob(canvas, fallbackType, 0.85);
  if (!fallback) {
    throw new Error('This image could not be processed');
  }
  return fallback;
}

/**
 * Center-crops and resizes an image file to a square avatar.
 * Encodes as WebP; browsers that cannot encode WebP fall back to PNG.
 * Re-encoding also strips metadata such as GPS location (EXIF).
 */
export async function resizeImageForAvatar(file, size = AVATAR_SIZE) {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Choose a WebP, AVIF, PNG, or JPEG image');
  }
  const bitmap = await decodeImage(file);

  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas
    .getContext('2d')
    .drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    );
  bitmap.close?.();

  return encodeCanvas(canvas, 'image/png');
}

/**
 * Scales a photo (any type the browser can read) down to `maxSide` px on its long side.
 * Encodes as WebP, or JPEG where WebP encoding is missing. Re-encoding strips EXIF data.
 */
export async function resizeImage(file, maxSide = PHOTO_MAX_SIDE) {
  const bitmap = await decodeImage(file);

  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  return encodeCanvas(canvas, 'image/jpeg');
}
