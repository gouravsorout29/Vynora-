// Fills an empty database with demo users, posts, comments and messages so the
// app doesn't look empty on first run.  Run `npm run reseed` to wipe and redo it.
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import db, { DATA_DIR } from './db/sql.js';
import { comments, messages } from './db/nosql.js';
import { UPLOAD_DIR } from './paths.js';

const PALETTES = [
  ['#7CCBFF', '#FFE9C7', '#3E7CA8', '#0877C2'],
  ['#9BDCFF', '#E8F6FF', '#5AC8FA', '#0B4F85'],
  ['#4FB4F0', '#FFD9C2', '#0B4F85', '#0877C2'],
  ['#BDE6FF', '#FFF4D6', '#4FB4F0', '#0877C2'],
];

function sceneSvg(i) {
  const [top, bottom, far, near] = PALETTES[i % PALETTES.length];
  const sunX = 140 + ((i * 173) % 520);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
<defs>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
<linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${near}" stop-opacity=".75"/><stop offset="1" stop-color="${near}"/></linearGradient>
</defs>
<rect width="800" height="800" fill="url(#s)"/>
<circle cx="${sunX}" cy="${260 + (i % 3) * 40}" r="70" fill="#FFF6DA"/>
<path d="M0 520 L150 330 L260 450 L400 250 L560 470 L680 360 L800 500 V600 H0Z" fill="${far}" opacity=".85"/>
<path d="M0 600 L130 470 L270 580 L430 430 L600 590 L720 500 L800 570 V640 H0Z" fill="${near}" opacity=".9"/>
<rect y="600" width="800" height="200" fill="url(#w)"/>
<ellipse cx="${sunX}" cy="680" rx="80" ry="9" fill="#FFF6DA" opacity=".55"/>
<ellipse cx="${sunX}" cy="715" rx="46" ry="6" fill="#FFF6DA" opacity=".4"/>
</svg>`;
}

// Round profile photos: a soft sky gradient with the person's initial
function avatarSvg(name, i) {
  const [top, bottom] = PALETTES[i % PALETTES.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="#0877C2"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><text x="100" y="134" font-family="Arial,sans-serif" font-size="96" font-weight="700" fill="#fff" text-anchor="middle">${name[0].toUpperCase()}</text></svg>`;
}

const USERS = [
  ['maya.sky', 'Maya Rao', 'Photographer and slow traveler. Chasing first light across the Himalaya.'],
  ['arjun_r', 'Arjun Reddy', 'Trail runner. Coffee first, mountains second.'],
  ['zoya.k', 'Zoya Khan', 'Designer by day, sky watcher by night.'],
  ['kabir', 'Kabir Singh', 'Weekend cyclist. Always chasing a better view.'],
  ['ishita', 'Ishita Das', 'Food, books and long walks.'],
];

const POSTS = [
  ['maya.sky', 'First light on the lake. Worth the 4 a.m. start.', 'Pangong Lake, Ladakh'],
  ['arjun_r', 'Sunday long run, done before breakfast.', 'Nandi Hills'],
  ['zoya.k', 'Blue hour never gets old.', 'Mumbai'],
  ['maya.sky', 'Clouds rolling over the pass.', 'Spiti Valley'],
  ['kabir', 'New route, new favourite climb.', 'Rishikesh'],
  ['ishita', 'Slow morning, good light.', 'Jaipur'],
  ['zoya.k', 'Sketching the skyline from the roof.', 'Pune'],
  ['arjun_r', 'Above the clouds again.', 'Manali'],
  ['maya.sky', 'Quiet corner of the valley.', 'Kashmir'],
  ['kabir', 'Golden hour ride.', 'Goa'],
];

const FOLLOWS = [
  ['arjun_r', 'maya.sky'], ['zoya.k', 'maya.sky'], ['kabir', 'maya.sky'], ['ishita', 'maya.sky'],
  ['maya.sky', 'arjun_r'], ['maya.sky', 'zoya.k'], ['zoya.k', 'arjun_r'], ['kabir', 'zoya.k'], ['ishita', 'zoya.k'],
];

export async function seedIfEmpty({ reset = false } = {}) {
  if (reset) {
    db.exec('DELETE FROM story_views; DELETE FROM stories; DELETE FROM saved_posts; DELETE FROM likes; DELETE FROM follows; DELETE FROM posts; DELETE FROM users;');
    await comments.remove({});
    await messages.remove({});
    for (const f of fs.readdirSync(UPLOAD_DIR)) fs.unlinkSync(path.join(UPLOAD_DIR, f));
  } else if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) {
    return;
  }

  const now = Date.now();
  const ago = (hours) => new Date(now - hours * 3600 * 1000).toISOString();
  const hash = bcrypt.hashSync('password123', 10);
  const ids = {};

  for (const [username, fullName, bio] of USERS) {
    const info = db
      .prepare('INSERT INTO users (username, full_name, bio, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(username, fullName, bio, hash, ago(500));
    ids[username] = Number(info.lastInsertRowid);
  }

  // profile photos for the first three users (the others show the default sky avatar)
  USERS.slice(0, 3).forEach(([username], i) => {
    const file = `seed-avatar-${i + 1}.svg`;
    fs.writeFileSync(path.join(UPLOAD_DIR, file), avatarSvg(username, i));
    db.prepare('UPDATE users SET avatar_path = ? WHERE id = ?').run(`/uploads/${file}`, ids[username]);
  });

  for (const [a, b] of FOLLOWS) {
    db.prepare('INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run(ids[a], ids[b], ago(400));
  }

  const postIds = [];
  POSTS.forEach(([username, caption, location], i) => {
    const file = `seed-${i + 1}.svg`;
    fs.writeFileSync(path.join(UPLOAD_DIR, file), sceneSvg(i));
    const info = db
      .prepare('INSERT INTO posts (user_id, image_path, caption, location, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(ids[username], `/uploads/${file}`, caption, location, ago((POSTS.length - i) * 5));
    postIds.push(Number(info.lastInsertRowid));
  });

  // stories (live for the next few hours) and a couple of saved posts
  [['maya.sky', 3, 1], ['maya.sky', 5, 2], ['zoya.k', 1, 3], ['arjun_r', 7, 2]].forEach(([username, k, hrs], i) => {
    const file = `seed-story-${i + 1}.svg`;
    fs.writeFileSync(path.join(UPLOAD_DIR, file), sceneSvg(k));
    db.prepare('INSERT INTO stories (user_id, image_path, caption, created_at) VALUES (?, ?, ?, ?)').run(
      ids[username], `/uploads/${file}`, ['Good morning!', 'Golden hour', 'Blue hour', 'Above the clouds'][i], ago(hrs)
    );
  });
  [postIds[1], postIds[2]].forEach((pid) =>
    db.prepare('INSERT INTO saved_posts (user_id, post_id, created_at) VALUES (?, ?, ?)').run(ids['maya.sky'], pid, ago(2))
  );

  // some likes
  postIds.forEach((postId, i) => {
    Object.values(ids).forEach((uid, j) => {
      if ((i + j) % 2 === 0) {
        db.prepare('INSERT OR IGNORE INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)').run(uid, postId, ago(1));
      }
    });
  });

  // NoSQL: comments and messages
  const sampleComments = [
    ['arjun_r', 'This colour is unreal.'],
    ['zoya.k', 'Saving this for my wallpaper.'],
    ['ishita', 'Take me with you next time!'],
  ];
  for (const postId of postIds.slice(0, 5)) {
    for (const [i, [username, text]] of sampleComments.entries()) {
      const createdAt = new Date(now - (10 - i) * 60000).toISOString();
      await comments.insert({ postId, userId: ids[username], username, text, createdAt });
    }
  }

  const chat = [
    ['arjun_r', 'maya.sky', 'Sent you the Spiti route, check it out.'],
    ['maya.sky', 'arjun_r', 'Amazing, thank you! Starting at 5 a.m.?'],
    ['arjun_r', 'maya.sky', 'Yes. I will bring the flask.'],
    ['zoya.k', 'maya.sky', 'That sunrise shot is unreal.'],
  ];
  for (const [i, [from, to, text]] of chat.entries()) {
    const createdAt = new Date(now - (chat.length - i) * 60000).toISOString();
    await messages.insert({ from: ids[from], to: ids[to], text, read: from === 'maya.sky', createdAt });
  }

  console.log('Seeded demo data. Log in as maya.sky / password123 (or arjun_r, zoya.k, kabir, ishita).');
}

// `npm run reseed`
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--reset')) {
  await seedIfEmpty({ reset: true });
  console.log('Data directory:', DATA_DIR);
  process.exit(0);
}
