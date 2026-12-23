// Chat helpers: opaque chat keys, Hide User ID, and the PIN-protected Private Column.
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import db from './db/sql.js';
import { SECRET, publicUser } from './auth.js';

/** A chat is addressed by user ID ("alex") or, for people who hide their ID, by "id-<number>". */
export function resolveKey(key) {
  const m = /^id-(\d+)$/.exec(key);
  return m
    ? db.prepare('SELECT * FROM users WHERE id = ?').get(Number(m[1]))
    : db.prepare('SELECT * FROM users WHERE username = ?').get(key);
}

export const hidesId = (u) => !!u.hide_id && !!u.chat_alias;

/** How another person appears inside chats. Someone hiding their ID shows only their chat name. */
export function chatUser(u) {
  const base = publicUser(u);
  if (!hidesId(u)) return { ...base, key: u.username, hidden: false };
  return {
    id: u.id,
    key: `id-${u.id}`,
    hidden: true,
    username: '',
    fullName: '',
    bio: '',
    displayName: u.chat_alias,
    avatarUrl: base.avatarUrl,
    isPremium: base.isPremium,
    style: base.style,
  };
}

export const chatName = (u) => (hidesId(u) ? u.chat_alias : u.username);

// ---- Private Column ----
export const hasPin = (u) => !!u.chat_pin_hash;
export const privateIds = (userId) =>
  db.prepare('SELECT other_id FROM private_chats WHERE user_id = ?').all(userId).map((r) => r.other_id);
export const isPrivate = (userId, otherId) =>
  !!db.prepare('SELECT 1 FROM private_chats WHERE user_id = ? AND other_id = ?').get(userId, otherId);

const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;
const UNLOCK_SECONDS = 10 * 60;

/** Checks a PIN with attempt limiting. Returns { ok } or { ok:false, status, error }. */
export function checkPin(userId, pin) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!u.chat_pin_hash) return { ok: false, status: 400, error: 'Set a Private Column PIN first.' };
  if (u.pin_locked_until && new Date(u.pin_locked_until) > new Date()) {
    const mins = Math.ceil((new Date(u.pin_locked_until) - Date.now()) / 60000);
    return { ok: false, status: 429, error: `Too many wrong PINs. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` };
  }
  if (bcrypt.compareSync(String(pin || ''), u.chat_pin_hash)) {
    db.prepare("UPDATE users SET pin_fails = 0, pin_locked_until = '' WHERE id = ?").run(userId);
    return { ok: true };
  }
  const fails = u.pin_fails + 1;
  if (fails >= MAX_FAILS) {
    db.prepare('UPDATE users SET pin_fails = 0, pin_locked_until = ? WHERE id = ?').run(new Date(Date.now() + LOCK_MS).toISOString(), userId);
    return { ok: false, status: 429, error: 'Too many wrong PINs. Private Column is locked for 5 minutes.' };
  }
  db.prepare('UPDATE users SET pin_fails = ? WHERE id = ?').run(fails, userId);
  return { ok: false, status: 401, error: `Wrong PIN. ${MAX_FAILS - fails} attempt${MAX_FAILS - fails === 1 ? '' : 's'} left.` };
}

export const issueUnlockToken = (userId) => ({
  token: jwt.sign({ uid: userId, purpose: 'private-column' }, SECRET, { expiresIn: UNLOCK_SECONDS }),
  expiresIn: UNLOCK_SECONDS,
});

export function isUnlocked(req) {
  const t = req.headers['x-private-token'];
  if (!t) return false;
  try {
    const p = jwt.verify(t, SECRET);
    return p.purpose === 'private-column' && p.uid === req.user.id;
  } catch {
    return false;
  }
}

export const PIN_RULE = 'PIN must be 4 to 6 digits.';
export const validPin = (p) => /^\d{4,6}$/.test(String(p || ''));
