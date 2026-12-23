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

// ---- voice messages ----
const AUDIO_BAD = 'Only valid voice recordings (WebM, Ogg, MP4, WAV or MP3) are allowed.';
export const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => (/^(audio|video)\//.test(file.mimetype) ? cb(null, true) : cb(new Error(AUDIO_BAD))),
});

function sniffAudio(b) {
  if (b.length < 12) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return '.webm';
  if (b.subarray(0, 4).toString('latin1') === 'OggS') return '.ogg';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') return '.m4a';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WAVE') return '.wav';
  if (b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return '.mp3';
  return null;
}

export function saveAudio(file) {
  const ext = file && sniffAudio(file.buffer);
  if (!ext) throw new Error(AUDIO_BAD);
  const name = randomUUID() + ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), file.buffer);
  return `/uploads/${name}`;
}

// ---- reels (short videos) ----
const VIDEO_BAD = 'Only MP4, MOV or WebM videos up to 30 MB are allowed.';
export const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => (/^video\//.test(file.mimetype) ? cb(null, true) : cb(new Error(VIDEO_BAD))),
});

export function saveVideo(file) {
  const b = file?.buffer;
  let ext = null;
  if (b && b.length > 12) {
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) ext = '.webm';
    else if (b.subarray(4, 8).toString('latin1') === 'ftyp') ext = b.subarray(8, 12).toString('latin1') === 'qt  ' ? '.mov' : '.mp4';
  }
  if (!ext) throw new Error(VIDEO_BAD);
  const name = randomUUID() + ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), b);
  return `/uploads/${name}`;
}
