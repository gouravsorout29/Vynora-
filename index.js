import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';

import { nosqlBackend } from './db/nosql.js';
import { UPLOAD_DIR } from './paths.js';
import { seedIfEmpty } from './seed.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import postRoutes from './routes/posts.js';
import reelRoutes from './routes/reels.js';
import messageRoutes from './routes/messages.js';
import storyRoutes, { sweepExpiredStories } from './routes/stories.js';
import premiumRoutes from './routes/premium.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4000;

const app = express();
app.use(cors());
// keep the exact bytes of the body: the payment webhook signature is checked against them
app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
// Express 5 leaves req.body undefined when a request has no JSON body;
// give every route an empty object so they can validate instead of crashing.
app.use((req, _res, next) => {
  req.body ??= {};
  next();
});

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));
// A missing upload is a real 404 (never the app's index.html, which the page fallback below would send)
app.use('/uploads', (_req, res) => res.status(404).json({ error: 'Not found.' }));

app.get('/api/health', (_req, res) => res.json({ ok: true, sql: 'SQLite', nosql: nosqlBackend }));
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/reels', reelRoutes);
app.use('/api/stories', storyRoutes);
app.use('/api/premium', premiumRoutes);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// If you ran `npm run build`, serve the built React app from this server too.
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// Central error handler (upload errors, unexpected failures)
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError || err.message?.startsWith('Only ')) {
    return res.status(400).json({ error: err.message });
  }
  // Client mistakes raised by Express itself (broken JSON, body too large, ...)
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request body is not valid JSON.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'The request is too large.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

await seedIfEmpty();

// Stories vanish from the API after 24h immediately; this removes them (and their files) for good.
sweepExpiredStories();
const sweepEvery = Number(process.env.STORY_SWEEP_SECONDS || 600) * 1000;
setInterval(sweepExpiredStories, sweepEvery).unref();

app.listen(PORT, () => {
  console.log(`\n  Vynora API    http://localhost:${PORT}/api/health`);
  console.log(`  SQL database  SQLite  (users, posts, likes, follows, stories, saved)`);
  console.log(`  NoSQL store   ${nosqlBackend}  (comments, messages)\n`);
});
