// Shared image upload handling. Files are kept in memory, checked by their real
// bytes (not just the label the browser gives them), then written to /uploads.
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { UPLOAD_DIR } from './paths.js';

const MIME_OK = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const BAD = 'Only JPG, PNG, WebP or GIF images are allowed.';

export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => (MIME_OK.has(file.mimetype) ? cb(null, true) : cb(new Error(BAD))),
});

function sniff(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return '.jpg';
  if (b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return '.png';
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return '.gif';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return '.webp';
  return null;
}

/** Validates and saves an uploaded file; returns its public URL like /uploads/abc.png */
export function saveImage(file) {
  const ext = file && sniff(file.buffer);
  if (!ext) throw new Error(BAD);
  const name = randomUUID() + ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), file.buffer);
  return `/uploads/${name}`;
}

export function removeUpload(url) {
  if (url && url.startsWith('/uploads/')) fs.unlink(path.join(UPLOAD_DIR, path.basename(url)), () => {});
}
