import { Router } from 'express';
import db from '../db/sql.js';
import { comments } from '../db/nosql.js';
import { requireAuth, publicUser, signToken } from '../auth.js';
import { imageUpload, saveImage, removeUpload } from '../upload.js';
import { checkUserId } from '../userid.js';

const router = Router();
router.use(requireAuth);

const isFollowing = (me, other) =>
  !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(me, other);

// Adds "do I follow them?" to a list of user rows
const withFollowState = (rows, me) =>
  rows.map((u) => ({ ...publicUser(u), isMe: u.id === me, isFollowing: isFollowing(me, u.id) }));

// Search users by username or name
router.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ users: [] });
  const like = `%${q.replace(/[%_]/g, '')}%`;
  const rows = db
    .prepare(
      `SELECT * FROM users
       WHERE (username LIKE ? OR full_name LIKE ?) AND id <> ?
       ORDER BY username LIMIT 20`
    )
    .all(like, like, req.user.id);
  res.json({ users: rows.map(publicUser) });
});

// People you might want to follow
router.get('/suggestions', (req, res) => {
  const rows = db
    .prepare(
      `SELECT * FROM users
       WHERE id <> ? AND id NOT IN (SELECT following_id FROM follows WHERE follower_id = ?)
       ORDER BY (SELECT COUNT(*) FROM follows f WHERE f.following_id = users.id) DESC, id
       LIMIT 10`
    )
    .all(req.user.id, req.user.id);
  res.json({ users: rows.map(publicUser) });
});

// Update my own profile: name, bio and (optionally) my user ID
router.put('/me', async (req, res) => {
  const me = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const fullName = String(req.body.fullName ?? me.full_name).trim().slice(0, 60);
  const bio = String(req.body.bio ?? me.bio).trim().slice(0, 200);

  let username = me.username;
  if (req.body.username !== undefined && String(req.body.username).trim() !== me.username) {
    username = String(req.body.username).trim();
    const problem = checkUserId(username, me.id);
    if (problem) return res.status(problem.status).json({ error: problem.error });
  }

  db.prepare('UPDATE users SET full_name = ?, bio = ?, username = ? WHERE id = ?').run(fullName, bio, username, me.id);
  // comments store the author's name as a copy, so keep them in step
  if (username !== me.username) await comments.update({ userId: me.id }, { username });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(me.id);
  // the token carries the user ID, so a changed ID needs a fresh token
  res.json({ user: publicUser(user), token: signToken(user) });
});

// Profile photo
router.put('/me/avatar', imageUpload.single('avatar'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please choose a photo.' });
  const old = db.prepare('SELECT avatar_path FROM users WHERE id = ?').get(req.user.id).avatar_path;
  const url = saveImage(req.file);
  db.prepare('UPDATE users SET avatar_path = ? WHERE id = ?').run(url, req.user.id);
  removeUpload(old);
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
});

router.delete('/me/avatar', (req, res) => {
  const old = db.prepare('SELECT avatar_path FROM users WHERE id = ?').get(req.user.id).avatar_path;
  db.prepare("UPDATE users SET avatar_path = '' WHERE id = ?").run(req.user.id);
  removeUpload(old);
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
});

// Profile page data
router.get('/:username', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const count = (sql) => db.prepare(sql).get(user.id).n;
  const posts = db
    .prepare('SELECT id, image_path FROM posts WHERE user_id = ? ORDER BY id DESC')
    .all(user.id)
    .map((p) => ({ id: p.id, imageUrl: p.image_path }));

  const cut = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const live = db
    .prepare(
      `SELECT COUNT(*) AS n,
              SUM(CASE WHEN EXISTS (SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.viewer_id = ?)
                       THEN 0 ELSE 1 END) AS unseen
       FROM stories s WHERE s.user_id = ? AND s.created_at > ?`
    )
    .get(req.user.id, user.id, cut);

  res.json({
    user: publicUser(user),
    postCount: posts.length,
    followers: count('SELECT COUNT(*) AS n FROM follows WHERE following_id = ?'),
    following: count('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?'),
    isMe: user.id === req.user.id,
    isFollowing: isFollowing(req.user.id, user.id),
    hasStory: live.n > 0,
    hasUnseenStory: (live.unseen || 0) > 0,
    posts,
  });
});

router.get('/:username/followers', (req, res) => {
  const user = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  const rows = db
    .prepare(
      `SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id
       WHERE f.following_id = ? ORDER BY f.created_at DESC`
    )
    .all(user.id);
  res.json({ users: withFollowState(rows, req.user.id) });
});

router.get('/:username/following', (req, res) => {
  const user = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  const rows = db
    .prepare(
      `SELECT u.* FROM follows f JOIN users u ON u.id = f.following_id
       WHERE f.follower_id = ? ORDER BY f.created_at DESC`
    )
    .all(user.id);
  res.json({ users: withFollowState(rows, req.user.id) });
});

// Follow / unfollow (toggle)
router.post('/:username/follow', (req, res) => {
  const target = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: "You can't follow yourself." });

  if (isFollowing(req.user.id, target.id)) {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(req.user.id, target.id);
    return res.json({ following: false });
  }
  db.prepare('INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run(
    req.user.id,
    target.id,
    new Date().toISOString()
  );
  res.json({ following: true });
});

export default router;
