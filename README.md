# Vynora

An Instagram-style app in sky blue. Full stack:

| Layer | Tech |
| --- | --- |
| Frontend | React 19 + React Router, built with Vite |
| Backend | Node.js + Express 5, JWT login, bcrypt passwords, multer image uploads |
| SQL database | SQLite, built into Node.js (`node:sqlite`, nothing extra to install): users, posts, likes, follows, stories, saved posts |
| NoSQL database | NeDB document store (MongoDB-style): comments, direct messages. Switches to real MongoDB if you set `MONGO_URL` |

## What is new in 1.2 (Premium, chat upgrades, Reels)

**Working and tested here (206 backend tests + browser tests):**
- **Premium (Rs 59 / 30 days, Razorpay):** purchase page, badge everywhere, themes, frames, icons styles, stickers, reactions, insights, VIP lounge. Needs your own Razorpay keys.
- **Chat:** replies, reactions, edit (15 min), delete for me / unsend, voice messages, Hide User ID (chat name), Private Column with a PIN (server-checked, 5 wrong tries = 5 min lock, re-locks when you leave the app).
- **Reels:** upload video (MP4/MOV/WebM, 90 s, 30 MB), vertical feed, like, comment, save, share (copy link / send in chat), views, follow from a reel. Posts also have Share now.

**Razorpay setup:** create a Razorpay account, then set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` before starting the server. In the Razorpay dashboard add the webhook `https://YOUR-SERVER/api/premium/webhook` with events `payment.captured`, `order.paid`, `payment.failed`. `PREMIUM_DAYS` changes the length (default 30).

**NOT built yet (so not in the app):** video/voice calls, push notifications (needs a Firebase project and `google-services.json`), biometric / fingerprint app lock (needs a native Android plugin), app-wide PIN lock, login rate limiting. Icon switching only works in the Android app.

## Run it

You need **Node.js 22.13 or newer** (the current LTS is fine) ([nodejs.org](https://nodejs.org)).

```bash
npm start
```

That's it. On the very first run it installs the dependencies for you, then starts both servers:

- App: **http://localhost:5173** (open this one)
- API: http://localhost:4000/api/health

The first start also fills the database with demo data. Log in with:

| User ID | Password |
| --- | --- |
| `maya.sky` | `password123` |

(`arjun_r`, `zoya.k`, `kabir` and `ishita` use the same password.) Or tap **Sign up** to create your own account.

## What you can do

**Accounts and user ID**
- Sign up, log in, log out (JWT, 7-day sessions); change your password
- Pick your own **user ID** (the `@name` people find you by). Sign-up and edit-profile tell you live whether it is free; reserved names like `admin` are blocked
- Change your user ID any time: your posts, comments and chats follow you, and the old ID becomes free

**Profile**
- Profile photo (upload, replace, remove) shown on posts, comments, chats, stories and search
- Name, bio, post / follower / following counts; tap Followers or Following to see the lists (with Follow buttons)
- A **Saved** tab with the posts you bookmarked (private)

**Posts**
- Photo posts with caption and location; edit the caption, delete the post
- Like (double-tap the photo too) and see who liked; comment and delete comments (yours, or any on your own post); save / unsave
- Feed of you plus the people you follow; Explore grid; people search

**Stories**
- Share a photo story (with text); it disappears after 24 hours
- Story bar at the top of the feed: sky blue ring for new stories, grey once seen
- Full-screen viewer: progress bars, tap right / left to skip, hold to pause, reply (arrives as a message), owners see who viewed and can delete

**Messages**
- Direct messages that refresh every 3 seconds, unread badge on the Messages tab
- Send photos, "Seen" under your last read message, tap your own message to unsend it

**Logo and icon**
- New Vynora logo (a bold V with a little sun): in the app header, login screen, browser tab, home-screen icon (`client/public/`) and the Android launcher icon and splash screen

## Which data lives where

| Data | Database | File |
| --- | --- | --- |
| users (incl. profile photo), posts, likes, follows, stories, story views, saved posts | SQL (SQLite) | `server/data/vynora.sqlite` |
| comments | NoSQL | `server/data/nosql/comments.db` |
| messages (text, photos, seen) | NoSQL | `server/data/nosql/messages.db` |
| uploaded photos | disk | `server/data/uploads/` |

Comments and messages are document-shaped (variable, append-heavy, read per post or per conversation), which is why they sit in the document store, while the relationships between users, posts, likes and follows stay relational. See `server/db/sql.js` and `server/db/nosql.js`.

## Testing

```bash
npm test
```

This starts its own temporary copy of the server (empty throwaway database, spare port) and runs 119 checks against every API endpoint, so it never touches your real data. It covers:

- **Authentication:** sign-up rules, login, wrong passwords, no user enumeration, SQL injection attempts, and a set of bad tokens (missing, malformed, wrong secret, expired, `alg: none`, tampered, deleted user). It also checks that every protected endpoint returns 401 without a token.
- **Every endpoint:** users, follow/unfollow, posts, uploads (type and size limits), likes, comments, feed, explore, messages, unread badges, privacy between users.
- **New in 1.1:** stories (24-hour expiry, hiding and the clean-up sweep, viewers), profile photos, user ID rules and changes, password change, saved posts, editing, followers lists, photo messages, "Seen", unsend, and a 401 check on every new route. Uploaded files are also checked by their real content, not just their label.
- **Both databases:** passwords stored as bcrypt hashes in SQL, comments and messages present in the NoSQL files, and deleting a post cleans up likes (SQL), comments (NoSQL) and the image file.

## Looking at the databases

Everything is stored in the `server/data` folder (the table under "Which data lives where" above lists each file).

The quickest way to look inside is a command that prints the tables. It is read-only and safe to run while the app is running:

```bash
npm run db               # every table, first 20 rows each
npm run db -- users      # just one: users, posts, likes, follows, stories, story_views, saved_posts, comments or messages
npm run db -- all        # everything with no row limit
```

For a point-and-click view:

- **SQL:** open `server/data/vynora.sqlite` in [DB Browser for SQLite](https://sqlitebrowser.org) (free). Open it in "read only" mode while the app is running.
- **NoSQL:** the `.db` files are plain text with one JSON document per line, so any text editor works (VS Code is nice). Don't edit them while the app is running.
- **MongoDB:** if you set `MONGO_URL`, comments and messages are in MongoDB instead. Use [MongoDB Compass](https://www.mongodb.com/products/tools/compass) with that same URL.

The `password_hash` column holds bcrypt hashes. Real passwords are never stored.

## Android app (APK)

The APK is this same React app packaged with [Capacitor](https://capacitorjs.com). **The Node server and the databases are not inside the APK.** The app talks over the network to your server, so that server must be running and the phone must be able to reach it.

### Option A: build on your computer

You need **JDK 21** ([adoptium.net](https://adoptium.net)) and **Android Studio** ([developer.android.com/studio](https://developer.android.com/studio)), opened once so that it downloads the Android SDK.

1. Put the phone and the computer on the same Wi-Fi.
2. Run `npm run apk`. It works out your computer's Wi-Fi address and builds the app to talk to `http://<that address>:4000`. To choose the address yourself: `npm run apk -- --api http://192.168.1.20:4000`
3. The result is `vynora-debug.apk` in this folder. Copy it to the phone and open it (Android will ask you to allow "Install unknown apps"), or run `adb install -r vynora-debug.apk` with the phone on USB.
4. Start the server on the computer with `npm start` before you open the app. If a firewall asks, allow Node.js.

Prefer Android Studio's own buttons? `npm run apk:studio` prepares everything and opens Android Studio. Then choose Build > Build APK(s).

### Option B: build in the cloud (no Android Studio needed)

Push this folder to a GitHub repository, open its **Actions** tab, choose **Build Android APK**, click **Run workflow**, enter your server address, and download `vynora-apk` from the finished run.

### Good to know

- **Always build with the commands above.** They copy the latest web code into the Android project and bake in the server address.
- If your computer's Wi-Fi address changes (routers sometimes hand out new ones), the app can no longer find the server. Rebuild with the new address, or reserve a fixed address for the computer in your router settings.
- `localhost` does not work as the server address, because on a phone it means the phone itself.
- To use the app away from home, deploy the server somewhere that runs Node 22.13+ with a disk that keeps `server/data`, put it behind HTTPS, set `JWT_SECRET`, and build with `--api https://your-server`.
- This makes a **debug** APK: fine for your own phone and for testing, but not for Google Play, which needs a signed release bundle ([guide](https://developer.android.com/studio/publish/app-signing)).
- Plain `http://` is allowed in this build so the app can reach a server on your Wi-Fi (`usesCleartextTraffic` in `android/app/src/main/AndroidManifest.xml` and `allowMixedContent` in `capacitor.config.json`). Remove both once your server uses HTTPS.
- Capacitor is pinned to version 8.7.1 because newer versions need Node 24.

## Useful commands

| Command | What it does |
| --- | --- |
| `npm start` | Dev mode: API on :4000 + React dev server on :5173 with hot reload |
| `npm test` | Run the 119 automated API and authentication tests |
| `npm run db` | Print what is stored in both databases (read-only) |
| `npm run apk` | Build the Android APK (see above) |
| `npm run apk:studio` | Prepare the Android project and open Android Studio |
| `npm run reseed` | Wipe all data and re-create the demo data |
| `npm run serve` | Build the React app and serve everything from one server on :4000 |

To start completely fresh, stop the app and delete the `server/data` folder.

## Settings (all optional)

Set these as environment variables before `npm start`, for example `PORT=5000 npm start` on Mac/Linux.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | API port (if you change it, update the proxy in `client/vite.config.js`) |
| `JWT_SECRET` | dev value | **Set this to a long random string in any real deployment** |
| `MONGO_URL` | unset | e.g. `mongodb://localhost:27017` to store comments and messages in MongoDB instead of NeDB |
| `MONGO_DB` | `vynora` | MongoDB database name |
| `DATA_DIR` | `server/data` | Where databases and uploads are kept |

## Project layout

```
server/
  index.js            Express app and startup
  seed.js             demo data
  auth.js             JWT helpers and auth middleware
  db/sql.js           SQLite schema and connection
  db/nosql.js         document store (NeDB or MongoDB)
  routes/             auth, users, posts, messages
client/
  index.html, vite.config.js
  src/                App, auth context, api helper, styles
  src/pages/          Feed, Explore, Create, Profile, Messages, Chat, ...
  src/components/     PostCard, Layout, Avatar, Icon, TopBar
```

## Notes

- The login is built for local use. Before putting it on the internet, set `JWT_SECRET`, serve it over HTTPS, and add rate limiting.
- Uploaded files are limited to JPG, PNG, WebP and GIF, 8 MB each.
- If port 4000 or 5173 is busy, stop whatever is using it (on a Mac, port 5000 is taken by AirPlay, which is why this app uses 4000).

## Good to know

- **Existing data:** if you already ran Vynora 1.0, your database upgrades itself on the next start (nothing is lost). The demo stories and profile photos only appear on a fresh database; run `npm run reseed` to reset to the demo data (this deletes your current data).
- **Story clean-up:** expired stories vanish from the app instantly; the server deletes them and their files every 10 minutes (change with `STORY_SWEEP_SECONDS`).
- **Not included:** reels/video, push notifications, carousel posts, "forgot password" email.
