import jwt from 'jsonwebtoken';
import db from './db/sql.js';
import { publicStyle, effectivePrefs, isPremium } from './premium.js';

export const SECRET = process.env.JWT_SECRET || 'vynora-dev-secret-change-me';

export const signToken = (user) =>
  jwt.sign({ id: user.id, username: user.username }, SECRET, { expiresIn: '7d' });

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in first.' });

  try {
    const payload = jwt.verify(token, SECRET);
    const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(payload.id);
    if (!user) return res.status(401).json({ error: 'Account no longer exists.' });
    req.user = user;
    touchLastSeen(user.id);
    next();
  } catch {
    res.status(401).json({ error: 'Your session expired. Please log in again.' });
  }
}

// "Active now" support: remember when someone last used the app (at most one write a minute each).
const lastTouch = new Map();
function touchLastSeen(id) {
  const now = Date.now();
  if (now - (lastTouch.get(id) || 0) < 60000) return;
  lastTouch.set(id, now);
  db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(new Date(now).toISOString(), id);
}

export const publicUser = (u) => ({
  id: u.id,
  username: u.username,
  fullName: u.full_name,
  bio: u.bio,
  avatarUrl: u.avatar_path || '',
  ...publicStyle(u), // isPremium + style (name colour, font, frame...) - drives the badge everywhere
});

// What a user may know about THEIR OWN account (adds private Premium settings and expiry).
export const selfUser = (u) => ({
  ...publicUser(u),
  premiumUntil: isPremium(u) ? u.premium_until : '',
  prefs: effectivePrefs(u),
});
