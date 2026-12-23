// Premium membership rules: what is for sale, which settings exist, and who is Premium.
// Everything that depends on Premium is decided HERE, on the server, from the database.
import db from './db/sql.js';

export const PRICE_PAISE = 5900; // Rs 59.00 - fixed on the server, the app can never change it
export const PRICE_RUPEES = PRICE_PAISE / 100;
export const PREMIUM_DAYS = Number(process.env.PREMIUM_DAYS || 30);

export const isPremium = (u) => !!u?.premium_until && u.premium_until > new Date().toISOString();

// Every Premium choice and the values the server accepts for it.
export const OPTIONS = {
  profileTheme: ['royal', 'gold', 'onyx', 'aurora', 'sunset'],
  profileLayout: ['classic', 'hero', 'card'],
  background: ['none', 'stars', 'waves', 'grid', 'aurora'],
  font: ['default', 'serif', 'script', 'mono', 'display'],
  frame: ['none', 'gold', 'royal', 'neon', 'rainbow', 'crown'],
  decoration: ['none', 'crown', 'stars', 'sparkle'],
  chatTheme: ['default', 'royal', 'gold', 'midnight', 'neon', 'rose'],
  appTheme: ['default', 'royal', 'gold', 'onyx'],
  appIcon: ['default', 'darkblue', 'golden', 'black', 'neon', 'luxury', 'exclusive'],
  notifSound: ['classic', 'chime', 'bell', 'pop', 'harp', 'crystal'],
  notifStyle: ['standard', 'gold', 'neon', 'glass'],
  postBg: ['royal', 'gold', 'onyx', 'aurora', 'sunset', 'rose'],
  reactions: ['🔥', '💎', '👑', '🚀', '✨', '🥂'],
  stickers: ['👑', '💎', '🔥', '🚀', '🦄', '🎉', '💙', '🌟', '😎', '🥳', '🏆', '🪐'],
};
const ENUM_KEYS = ['profileTheme', 'profileLayout', 'background', 'font', 'frame', 'decoration', 'chatTheme', 'appTheme', 'appIcon', 'notifSound', 'notifStyle'];
const BOOL_KEYS = ['effects', 'borderAnimated', 'badgeAnimated', 'hideOnline', 'readReceipts', 'ghostVisits'];

export const DEFAULT_PREFS = {
  profileTheme: 'royal', profileLayout: 'classic', background: 'none', font: 'default',
  nameColor: '', frame: 'none', decoration: 'none',
  chatTheme: 'default', appTheme: 'default', appIcon: 'default',
  notifSound: 'classic', notifStyle: 'standard',
  effects: true, borderAnimated: true, badgeAnimated: true,
  hideOnline: false, readReceipts: true, ghostVisits: false,
};

/** Checks a settings change. Returns { prefs } (only the valid changes) or { error }. */
export function validatePatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { error: 'Send the settings you want to change.' };
  const out = {};
  for (const [key, value] of Object.entries(patch)) {
    if (ENUM_KEYS.includes(key)) {
      if (!OPTIONS[key].includes(value)) return { error: `"${value}" is not a valid ${key}.` };
      out[key] = value;
    } else if (BOOL_KEYS.includes(key)) {
      if (typeof value !== 'boolean') return { error: `${key} must be true or false.` };
      out[key] = value;
    } else if (key === 'nameColor') {
      if (value !== '' && !(typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value))) return { error: 'Name colour must look like #1E90FF.' };
      out[key] = value.toLowerCase();
    } else {
      return { error: `Unknown setting "${key}".` };
    }
  }
  if (!Object.keys(out).length) return { error: 'Nothing to change.' };
  return { prefs: out };
}

/** Saved settings merged over the defaults; anything invalid in storage is ignored. */
export function storedPrefs(u) {
  let raw = {};
  try { raw = JSON.parse(u.premium_prefs || '{}'); } catch { /* corrupt JSON -> defaults */ }
  const prefs = { ...DEFAULT_PREFS };
  for (const [k, v] of Object.entries(raw)) {
    const check = validatePatch({ [k]: v });
    if (check.prefs) prefs[k] = check.prefs[k];
  }
  return prefs;
}

/** The settings that actually apply right now: defaults unless the member is Premium. */
export const effectivePrefs = (u) => (isPremium(u) ? storedPrefs(u) : { ...DEFAULT_PREFS });

/** Public look of a member (safe to show to everybody): badge, name colour, font, frame. */
export function publicStyle(u) {
  if (!isPremium(u)) return { isPremium: false, style: null };
  const p = storedPrefs(u);
  return {
    isPremium: true,
    style: { nameColor: p.nameColor, font: p.font, frame: p.frame, decoration: p.decoration, badgeAnimated: p.badgeAnimated },
  };
}

/** Extra profile-page look, only for Premium members. */
export function profileLook(u) {
  if (!isPremium(u)) return null;
  const p = storedPrefs(u);
  return {
    theme: p.profileTheme, layout: p.profileLayout, background: p.background, effects: p.effects,
    borderAnimated: p.borderAnimated, coverUrl: u.cover_path || '', label: 'Premium Member',
  };
}

export const getUserRow = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
