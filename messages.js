import { Router } from 'express';
import db from '../db/sql.js';
import { messages } from '../db/nosql.js';
import { requireAuth, publicUser } from '../auth.js';
import { imageUpload, saveImage, removeUpload } from '../upload.js';

const router = Router();
router.use(requireAuth);

const shape = (m, me) => ({
  id: m.id,
  text: m.text || '',
  imageUrl: m.imageUrl || '',
  createdAt: m.createdAt,
  mine: m.from === me,
  read: !!m.read, // for my own messages this means "Seen"
});

const preview = (m) => (m.text ? m.text : m.imageUrl ? 'Sent a photo' : '');

// Total unread messages, for the badge on the Messages tab
router.get('/unread-count', async (req, res) => {
  res.json({ count: await messages.count({ to: req.user.id, read: false }) });
});

// Inbox: one row per person I've talked to, newest first
router.get('/conversations', async (req, res) => {
  const me = req.user.id;
  const all = await messages.find({ $or: [{ from: me }, { to: me }] }, { sort: { createdAt: -1 }, limit: 500 });

  const byPerson = new Map();
  for (const m of all) {
    const other = m.from === me ? m.to : m.from;
    if (!byPerson.has(other)) byPerson.set(other, { last: m, unread: 0 });
    if (m.to === me && !m.read) byPerson.get(other).unread += 1;
  }

  const conversations = [];
  for (const [otherId, { last, unread }] of byPerson) {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(otherId);
    if (!user) continue;
    conversations.push({
      user: publicUser(user),
      lastMessage: { text: preview(last), createdAt: last.createdAt, mine: last.from === me },
      unread,
    });
  }
  res.json({ conversations });
});

// Full thread with one person (also marks their messages as read)
router.get('/:username', async (req, res) => {
  const other = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
  if (!other) return res.status(404).json({ error: 'User not found.' });
  const me = req.user.id;

  const thread = await messages.find(
    { $or: [{ from: me, to: other.id }, { from: other.id, to: me }] },
    { sort: { createdAt: 1 }, limit: 300 }
  );
  await messages.update({ from: other.id, to: me, read: false }, { read: true });

  res.json({ user: publicUser(other), messages: thread.map((m) => shape(m, me)) });
});

const findOther = (req, res) => {
  const other = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
  if (!other) return void res.status(404).json({ error: 'User not found.' });
  if (other.id === req.user.id) return void res.status(400).json({ error: "You can't message yourself." });
  return other;
};

router.post('/:username', async (req, res) => {
  const other = findOther(req, res);
  if (!other) return;
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) return res.status(400).json({ error: 'Type a message first.' });

  const m = await messages.insert({ from: req.user.id, to: other.id, text, read: false });
  res.status(201).json({ message: shape(m, req.user.id) });
});

// Send a photo (optional caption in "text")
router.post('/:username/photo', imageUpload.single('image'), async (req, res) => {
  const other = findOther(req, res);
  if (!other) return;
  if (!req.file) return res.status(400).json({ error: 'Please choose a photo.' });
  const imageUrl = saveImage(req.file);
  const text = String(req.body.text || '').trim().slice(0, 1000);
  const m = await messages.insert({ from: req.user.id, to: other.id, text, imageUrl, read: false });
  res.status(201).json({ message: shape(m, req.user.id) });
});

// Unsend one of my own messages
router.delete('/:username/:id', async (req, res) => {
  const other = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username);
  if (!other) return res.status(404).json({ error: 'User not found.' });
  const [m] = await messages.find({
    id: req.params.id,
    $or: [{ from: req.user.id, to: other.id }, { from: other.id, to: req.user.id }],
  });
  if (!m) return res.status(404).json({ error: 'Message not found.' });
  if (m.from !== req.user.id) return res.status(403).json({ error: 'You can only unsend your own messages.' });
  await messages.remove({ id: m.id });
  removeUpload(m.imageUrl);
  res.json({ ok: true });
});

export default router;
