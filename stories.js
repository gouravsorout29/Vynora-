import { Router } from 'express';
import db from '../db/sql.js';
import { requireAuth, publicUser } from '../auth.js';
import { imageUpload, saveImage, removeUpload } from '../upload.js';

const router = Router();
router.use(requireAuth);

const DAY = 24 * 3600 * 1000;
const cutoff = () => new Date(Date.now() - DAY).toISOString();

const shape = (s, me) => ({
  id: s.id,
  imageUrl: s.image_path,
  caption: s.caption,
  createdAt: s.created_at,
  expiresAt: new Date(new Date(s.created_at).getTime() + DAY).toISOString(),
  seen: !!s.seen,
  ...(s.user_id === me ? { viewCount: s.view_count } : {}),
});

const STORY_SELECT = `
  SELECT s.*,
    EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.viewer_id = @me) AS seen,
    (SELECT COUNT(*) FROM story_views v WHERE v.story_id = s.id) AS view_count
  FROM stories s`;

// Story bar: me + people I follow who have a live story. Unseen first.
router.get('/tray', (req, res) => {
  const me = req.user.id;
  const rows = db
    .prepare(
      `SELECT u.*, COUNT(s.id) AS n, MAX(s.created_at) AS latest,
              SUM(CASE WHEN EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.viewer_id = @me)
                       THEN 0 ELSE 1 END) AS unseen
       FROM users u JOIN stories s ON s.user_id = u.id AND s.created_at > @cut
       WHERE u.id = @me OR u.id IN (SELECT following_id FROM follows WHERE follower_id = @me)
       GROUP BY u.id`
    )
    .all({ me, cut: cutoff() });

  const items = rows.map((r) => ({
    user: publicUser(r),
    count: r.n,
    hasUnseen: r.unseen > 0,
    latestAt: r.latest,
    isMe: r.id === me,
  }));
  items.sort((a, b) => (b.isMe - a.isMe) || (b.hasUnseen - a.hasUnseen) || b.latestAt.localeCompare(a.latestAt));
  res.json({ stories: items });
});

// Live stories of one person, oldest first (play order)
router.get('/user/:username', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  const rows = db
    .prepare(`${STORY_SELECT} WHERE s.user_id = @uid AND s.created_at > @cut ORDER BY s.id`)
    .all({ me: req.user.id, uid: user.id, cut: cutoff() });
  res.json({ user: publicUser(user), stories: rows.map((s) => shape(s, req.user.id)) });
});

router.post('/', imageUpload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please choose a photo for your story.' });
  const url = saveImage(req.file);
  const caption = String(req.body.caption || '').trim().slice(0, 150);
  const info = db
    .prepare('INSERT INTO stories (user_id, image_path, caption, created_at) VALUES (?, ?, ?, ?)')
    .run(req.user.id, url, caption, new Date().toISOString());
  const s = db.prepare(`${STORY_SELECT} WHERE s.id = @id`).get({ me: req.user.id, id: Number(info.lastInsertRowid) });
  res.status(201).json({ story: shape(s, req.user.id) });
});

const liveStory = (id) => db.prepare('SELECT * FROM stories WHERE id = ? AND created_at > ?').get(Number(id), cutoff());

router.post('/:id/view', (req, res) => {
  const s = liveStory(req.params.id);
  if (!s) return res.status(404).json({ error: 'Story not found or expired.' });
  if (s.user_id !== req.user.id) {
    db.prepare('INSERT OR IGNORE INTO story_views (story_id, viewer_id, viewed_at) VALUES (?, ?, ?)').run(
      s.id, req.user.id, new Date().toISOString()
    );
  }
  res.json({ ok: true });
});

// Only the owner can see who watched
router.get('/:id/viewers', (req, res) => {
  const s = liveStory(req.params.id);
  if (!s) return res.status(404).json({ error: 'Story not found or expired.' });
  if (s.user_id !== req.user.id) return res.status(403).json({ error: 'Only the owner can see who viewed a story.' });
  const rows = db
    .prepare(
      `SELECT u.*, v.viewed_at FROM story_views v JOIN users u ON u.id = v.viewer_id
       WHERE v.story_id = ? ORDER BY v.viewed_at DESC`
    )
    .all(s.id);
  res.json({ viewers: rows.map((r) => ({ ...publicUser(r), viewedAt: r.viewed_at })) });
});

router.delete('/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM stories WHERE id = ?').get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'Story not found.' });
  if (s.user_id !== req.user.id) return res.status(403).json({ error: 'You can only delete your own stories.' });
  db.prepare('DELETE FROM stories WHERE id = ?').run(s.id);
  removeUpload(s.image_path);
  res.json({ ok: true });
});

/** Permanently removes stories older than 24h (they are already hidden from the API). */
export function sweepExpiredStories() {
  const old = db.prepare('SELECT id, image_path FROM stories WHERE created_at <= ?').all(cutoff());
  for (const s of old) {
    db.prepare('DELETE FROM stories WHERE id = ?').run(s.id);
    removeUpload(s.image_path);
  }
  return old.length;
}

export default router;
