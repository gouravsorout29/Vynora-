import { Router } from 'express';
import db from '../db/sql.js';
import { comments } from '../db/nosql.js';
import { requireAuth, publicUser } from '../auth.js';
import { imageUpload, saveImage, removeUpload } from '../upload.js';

const router = Router();
router.use(requireAuth);

// SQL query for posts joined with author, like count and "liked by me".
// Comment counts come from the NoSQL store and are merged in afterwards.
async function queryPosts(where, params, me, limit = 50) {
  const rows = db
    .prepare(
      `SELECT p.id, p.image_path, p.caption, p.location, p.created_at,
              u.id AS author_id, u.username, u.full_name, u.avatar_path,
              EXISTS (SELECT 1 FROM saved_posts sp WHERE sp.post_id = p.id AND sp.user_id = @me) AS saved,
              (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS like_count,
              EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = @me) AS liked
       FROM posts p JOIN users u ON u.id = p.user_id
       ${where}
       ORDER BY p.id DESC
       LIMIT ${Number(limit)}`
    )
    .all({ ...params, me });

  const counts = {};
  if (rows.length) {
    const docs = await comments.find({ postId: { $in: rows.map((r) => r.id) } });
    for (const d of docs) counts[d.postId] = (counts[d.postId] || 0) + 1;
  }

  return rows.map((r) => ({
    id: r.id,
    imageUrl: r.image_path,
    caption: r.caption,
    location: r.location,
    createdAt: r.created_at,
    author: { id: r.author_id, username: r.username, fullName: r.full_name, avatarUrl: r.avatar_path || '' },
    saved: !!r.saved,
    likeCount: r.like_count,
    liked: !!r.liked,
    commentCount: counts[r.id] || 0,
    isMine: r.author_id === me,
  }));
}

// Home feed: my posts + posts from people I follow
router.get('/feed', async (req, res) => {
  const posts = await queryPosts(
    `WHERE p.user_id = @me OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = @me)`,
    {},
    req.user.id
  );
  res.json({ posts });
});

// Explore: newest posts from everyone
router.get('/explore', async (req, res) => {
  const posts = await queryPosts('', {}, req.user.id, 60);
  res.json({ posts });
});

// Posts I saved (newest save first)
router.get('/saved', async (req, res) => {
  const posts = await queryPosts(
    'WHERE p.id IN (SELECT post_id FROM saved_posts WHERE user_id = @me)',
    {},
    req.user.id,
    100
  );
  res.json({ posts });
});

router.get('/:id', async (req, res) => {
  const [post] = await queryPosts('WHERE p.id = @id', { id: Number(req.params.id) }, req.user.id, 1);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  res.json({ post });
});

// Create a post (multipart form: image, caption, location)
router.post('/', imageUpload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Please choose a photo.' });
  const imageUrl = saveImage(req.file);
  const caption = String(req.body.caption || '').trim().slice(0, 500);
  const location = String(req.body.location || '').trim().slice(0, 80);

  const info = db
    .prepare('INSERT INTO posts (user_id, image_path, caption, location, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, imageUrl, caption, location, new Date().toISOString());

  const [post] = await queryPosts('WHERE p.id = @id', { id: Number(info.lastInsertRowid) }, req.user.id, 1);
  res.status(201).json({ post });
});

router.delete('/:id', async (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'You can only delete your own posts.' });

  db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
  await comments.remove({ postId: post.id });
  removeUpload(post.image_path);
  res.json({ ok: true });
});

// Edit caption / location of my own post
router.put('/:id', async (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'You can only edit your own posts.' });
  const caption = String(req.body.caption ?? post.caption).trim().slice(0, 500);
  const location = String(req.body.location ?? post.location).trim().slice(0, 80);
  db.prepare('UPDATE posts SET caption = ?, location = ? WHERE id = ?').run(caption, location, post.id);
  const [updated] = await queryPosts('WHERE p.id = @id', { id: post.id }, req.user.id, 1);
  res.json({ post: updated });
});

// Save / unsave (toggle) - private bookmarks
router.post('/:id/save', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(id)) return res.status(404).json({ error: 'Post not found.' });
  const had = db.prepare('SELECT 1 FROM saved_posts WHERE user_id = ? AND post_id = ?').get(req.user.id, id);
  if (had) db.prepare('DELETE FROM saved_posts WHERE user_id = ? AND post_id = ?').run(req.user.id, id);
  else db.prepare('INSERT INTO saved_posts (user_id, post_id, created_at) VALUES (?, ?, ?)').run(req.user.id, id, new Date().toISOString());
  res.json({ saved: !had });
});

// Who liked this post
router.get('/:id/likes', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(id)) return res.status(404).json({ error: 'Post not found.' });
  const rows = db
    .prepare(
      `SELECT u.* FROM likes l JOIN users u ON u.id = l.user_id
       WHERE l.post_id = ? ORDER BY l.created_at DESC`
    )
    .all(id);
  res.json({ users: rows.map(publicUser) });
});

// Like / unlike (toggle)
router.post('/:id/like', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(id)) {
    return res.status(404).json({ error: 'Post not found.' });
  }
  const liked = db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?').get(req.user.id, id);
  if (liked) {
    db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(req.user.id, id);
  } else {
    db.prepare('INSERT INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)').run(
      req.user.id,
      id,
      new Date().toISOString()
    );
  }
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM likes WHERE post_id = ?').get(id);
  res.json({ liked: !liked, likeCount: n });
});

// Comments live in the NoSQL store
router.get('/:id/comments', async (req, res) => {
  const list = await comments.find({ postId: Number(req.params.id) }, { sort: { createdAt: 1 } });
  // attach each commenter's current profile photo (the NoSQL doc only stores ids/names)
  const photos = new Map();
  for (const uid of new Set(list.map((c) => c.userId))) {
    const u = db.prepare('SELECT avatar_path FROM users WHERE id = ?').get(uid);
    photos.set(uid, u?.avatar_path || '');
  }
  res.json({ comments: list.map((c) => ({ ...c, avatarUrl: photos.get(c.userId) || '' })) });
});

// The comment's author, or the post's owner, can delete a comment
router.delete('/:id/comments/:commentId', async (req, res) => {
  const post = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const [c] = await comments.find({ id: req.params.commentId, postId: Number(req.params.id) });
  if (!c) return res.status(404).json({ error: 'Comment not found.' });
  if (c.userId !== req.user.id && post.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own comments.' });
  }
  await comments.remove({ id: c.id });
  res.json({ ok: true });
});

router.post('/:id/comments', async (req, res) => {
  const id = Number(req.params.id);
  const text = String(req.body.text || '').trim().slice(0, 300);
  if (!text) return res.status(400).json({ error: 'Write something first.' });
  if (!db.prepare('SELECT 1 FROM posts WHERE id = ?').get(id)) {
    return res.status(404).json({ error: 'Post not found.' });
  }
  const comment = await comments.insert({
    postId: id,
    userId: req.user.id,
    username: req.user.username,
    text,
  });
  res.status(201).json({ comment });
});

export default router;
