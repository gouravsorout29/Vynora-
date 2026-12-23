// Rules for user IDs (usernames), shared by sign-up, availability check and ID change.
import db from './db/sql.js';

// Names that would look official or collide with app pages
const RESERVED = new Set([
  'admin', 'administrator', 'vynora', 'support', 'help', 'official', 'root', 'system', 'moderator',
  'api', 'explore', 'create', 'messages', 'stories', 'story', 'settings', 'lock', 'login', 'register', 'null', 'undefined',
]);

export const USER_ID_RULE = 'User ID must be 3-24 characters: letters, numbers, dots or underscores.';

/** Returns null if OK, else { status, error }. `selfId` lets a user keep their own ID. */
export function checkUserId(name, selfId = null) {
  if (!/^[a-zA-Z0-9._]{3,24}$/.test(name)) return { status: 400, error: USER_ID_RULE };
  if (/^[.]|[.]$|[.]{2}/.test(name)) return { status: 400, error: 'User ID cannot start or end with a dot or contain two dots in a row.' };
  if (RESERVED.has(name.toLowerCase())) return { status: 400, error: 'That user ID is reserved. Please pick another.' };
  const taken = db.prepare('SELECT id FROM users WHERE username = ?').get(name);
  if (taken && taken.id !== selfId) return { status: 409, error: 'That user ID is already taken.' };
  return null;
}
