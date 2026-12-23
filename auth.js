import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../db/sql.js';
import { signToken, requireAuth, publicUser, SECRET } from '../auth.js';
import { checkUserId } from '../userid.js';

const router = Router();

router.post('/register', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const fullName = String(req.body.fullName || '').trim().slice(0, 60);

  const problem = checkUserId(username);
  if (problem) return res.status(problem.status).json({ error: problem.error });
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare('INSERT INTO users (username, full_name, password_hash, created_at) VALUES (?, ?, ?, ?)')
    .run(username, fullName, hash, new Date().toISOString());
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);

  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

router.post('/login', (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Wrong username or password.' });
  }
  res.json({ token: signToken(user), user: publicUser(user) });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: publicUser(user) });
});

// Live "is this user ID free?" check for the sign-up and edit-profile forms
router.get('/check-username', (req, res) => {
  const name = String(req.query.username || '').trim();
  let selfId = null;
  try {
    const t = (req.headers.authorization || '').slice(7);
    if (t) selfId = jwt.verify(t, SECRET).id;
  } catch { /* anonymous check */ }
  const problem = checkUserId(name, selfId);
  res.json({ available: !problem, reason: problem ? problem.error : '' });
});

router.put('/password', requireAuth, (req, res) => {
  const current = String(req.body.currentPassword || '');
  const next = String(req.body.newPassword || '');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(current, user.password_hash)) {
    return res.status(400).json({ error: 'Your current password is not correct.' });
  }
  if (next.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  if (next === current) return res.status(400).json({ error: 'Choose a password different from the current one.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(next, 10), user.id);
  res.json({ ok: true });
});

export default router;
