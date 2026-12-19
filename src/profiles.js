// Local little-player profiles: the device-level catalog, name rules and the
// per-profile storage adapter. Pure data logic: no DOM, no chess rules.
import { PERSONAL_KEYS, isPersonalKey, lessonKey, DEVICE_KEYS, LESSON_IDS, isLessonId } from './storage.js';
import { text } from './text.js';

export const PROFILES_KEY = 'chess-kids-profiles-v1';
export const PROFILE_DATA_PREFIX = 'chess-kids-profile-v1:';
export const PROFILE_TARGET_KEY = 'chess-kids-profile-target-v1';
export const PROFILE_VERSION = 1;
export const MAX_PROFILES = 8;
export const LEGACY_PROFILE_ID = 'legacy';
export const DEFAULT_AVATAR = 'rook';

// Preset avatars reuse the shared Staunton piece SVGs.
export const AVATARS = Object.freeze({
  pawn: 'p',
  knight: 'n',
  bishop: 'b',
  rook: 'r',
  queen: 'q',
  king: 'k',
});
export const AVATAR_IDS = Object.freeze(Object.keys(AVATARS));
export const isAvatarId = (avatar) =>
  typeof avatar === 'string' && Object.prototype.hasOwnProperty.call(AVATARS, avatar);
export const avatarPiece = (avatar) => (isAvatarId(avatar) ? AVATARS[avatar] : null);

// Custom avatars are locally encoded small raster images stored inline in the
// profile catalog. SVG, external URLs and oversized data are rejected.
export const MAX_CUSTOM_AVATAR_LENGTH = 40000;
export const MAX_CUSTOM_AVATAR_INPUT_BYTES = 8 * 1024 * 1024;
const CUSTOM_AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const hasImageMagic = (format, bytes) => {
  if (format === 'png') {
    return (
      bytes.length > 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (format === 'jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (format === 'webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
};
export function isCustomAvatar(avatar) {
  if (typeof avatar !== 'string' || avatar.length > MAX_CUSTOM_AVATAR_LENGTH) return false;
  const match = CUSTOM_AVATAR_RE.exec(avatar);
  if (!match) return false;
  try {
    const binary = globalThis.atob(match[2]);
    if (binary.length === 0 || binary.length > (MAX_CUSTOM_AVATAR_LENGTH * 3) / 4) return false;
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return hasImageMagic(match[1], bytes);
  } catch {
    return false;
  }
}
export const isAvatarValue = (avatar) => isAvatarId(avatar) || isCustomAvatar(avatar);

export const NAME_MAX = 12;
// eslint-disable-next-line no-control-regex
const CONTROL_OR_BIDI = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\u061c\u2028\u2029]/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isPlainObject = (value) =>
  Boolean(value) &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

export const normalizeName = (value) => (typeof value === 'string' ? value.normalize('NFC').trim() : null);

export function graphemeCount(value) {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
    let count = 0;
    for (const part of segmenter.segment(value)) {
      if (part.segment.length) count++;
    }
    return count;
  }
  return [...value].length;
}

const hasVisibleCharacter = (name) => /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{M}\p{C}\u2800]/u.test(name);

export function validateName(input) {
  if (typeof input !== 'string') return { ok: false, reason: 'type' };
  const name = normalizeName(input);
  if (!name || !hasVisibleCharacter(name)) return { ok: false, reason: 'empty' };
  if (CONTROL_OR_BIDI.test(name)) return { ok: false, reason: 'characters' };
  const length = graphemeCount(name);
  if (length < 1 || length > NAME_MAX) return { ok: false, reason: 'length' };
  return { ok: true, name };
}

// Latin duplicate comparison ignores case; Chinese and other scripts are kept.
export const nameKey = (name) => normalizeName(name).toLowerCase();

export function hasNameConflict(profiles, name, exceptId = null) {
  const key = nameKey(name);
  return profiles.some((profile) => profile.id !== exceptId && nameKey(profile.name) === key);
}

export function defaultProfileId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const isProfileId = (id) => id === LEGACY_PROFILE_ID || (typeof id === 'string' && UUID_V4.test(id));

export function freshCatalog(defaultName = text.profiles.defaultName) {
  return {
    version: PROFILE_VERSION,
    revision: 1,
    lastActiveId: LEGACY_PROFILE_ID,
    profiles: [{ id: LEGACY_PROFILE_ID, name: defaultName, avatar: DEFAULT_AVATAR }],
    pendingCleanup: [],
  };
}

export function validateCatalog(value) {
  if (!isPlainObject(value)) return { ok: false, code: 'shape' };
  if (value.version !== PROFILE_VERSION) {
    return {
      ok: false,
      code: typeof value.version === 'number' && value.version > PROFILE_VERSION ? 'version' : 'shape',
    };
  }
  if (!Number.isInteger(value.revision) || value.revision < 1) return { ok: false, code: 'shape' };
  if (!Array.isArray(value.profiles) || value.profiles.length < 1 || value.profiles.length > MAX_PROFILES) {
    return { ok: false, code: 'profiles' };
  }
  if (typeof value.lastActiveId !== 'string' || !isProfileId(value.lastActiveId)) {
    return { ok: false, code: 'active' };
  }
  if (!Array.isArray(value.pendingCleanup)) return { ok: false, code: 'cleanup' };
  const profiles = [];
  const ids = new Set();
  const names = new Set();
  for (const raw of value.profiles) {
    if (!isPlainObject(raw)) return { ok: false, code: 'profile' };
    if (!isProfileId(raw.id) || ids.has(raw.id)) return { ok: false, code: 'id' };
    if (raw.id === LEGACY_PROFILE_ID && profiles.length > 0) return { ok: false, code: 'legacy' };
    const checked = validateName(raw.name);
    if (!checked.ok || checked.name !== raw.name) return { ok: false, code: 'name' };
    if (!isAvatarValue(raw.avatar)) return { ok: false, code: 'avatar' };
    const key = nameKey(raw.name);
    if (names.has(key)) return { ok: false, code: 'duplicate' };
    ids.add(raw.id);
    names.add(key);
    profiles.push({ id: raw.id, name: raw.name, avatar: raw.avatar });
  }
  const cleanup = [];
  const cleanupSeen = new Set();
  for (const id of value.pendingCleanup) {
    if (!isProfileId(id) || cleanupSeen.has(id) || ids.has(id)) return { ok: false, code: 'cleanup' };
    cleanupSeen.add(id);
    cleanup.push(id);
  }
  return {
    ok: true,
    catalog: {
      version: PROFILE_VERSION,
      revision: value.revision,
      lastActiveId: value.lastActiveId,
      profiles,
      pendingCleanup: cleanup,
    },
    staleActive: !ids.has(value.lastActiveId),
  };
}

export function enumerateStorageKeys(rawStorage) {
  if (!rawStorage) return null;
  try {
    if (typeof rawStorage.length === 'number' && typeof rawStorage.key === 'function') {
      const keys = [];
      for (let index = 0; index < rawStorage.length; index++) {
        const key = rawStorage.key(index);
        if (typeof key === 'string') keys.push(key);
      }
      return keys;
    }
    if (rawStorage instanceof Map) return [...rawStorage.keys()];
  } catch {
    return null;
  }
  return null;
}

export function profileDataKey(id, logicalKey) {
  return `${PROFILE_DATA_PREFIX}${id}:${logicalKey}`;
}

export const physicalKey = (profileId, logicalKey) =>
  profileId === LEGACY_PROFILE_ID ? logicalKey : profileDataKey(profileId, logicalKey);

export function profileDataKeyIds(rawStorage) {
  const keys = enumerateStorageKeys(rawStorage);
  if (!keys) return [];
  const result = [];
  for (const key of keys) {
    if (!key.startsWith(PROFILE_DATA_PREFIX)) continue;
    const rest = key.slice(PROFILE_DATA_PREFIX.length);
    const split = rest.indexOf(':');
    if (split <= 0) continue;
    result.push({ key, id: rest.slice(0, split), logical: rest.slice(split + 1) });
  }
  return result;
}

// Distinguish a truly missing catalog from read failures, damaged content,
// too-new versions and orphaned per-profile keys.
export function readCatalog(rawStorage) {
  if (!rawStorage) return { status: 'unavailable' };
  let raw;
  try {
    raw = rawStorage.getItem(PROFILES_KEY);
  } catch {
    return { status: 'unavailable' };
  }
  if (raw == null) {
    const dataKeys = profileDataKeyIds(rawStorage);
    if (dataKeys.length) return { status: 'orphaned', keys: dataKeys.map((item) => item.key) };
    return { status: 'missing' };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { status: 'damaged', code: 'json', raw };
  }
  // Previously accepted invisible names must not lock the entire family out.
  // Repair only the in-memory view until the next normal catalog write.
  if (data?.version === PROFILE_VERSION && Array.isArray(data.profiles) && data.profiles.length <= MAX_PROFILES) {
    const names = new Set(data.profiles.map((p) => p?.name));
    let suffix = 1;
    for (const profile of data.profiles) {
      const name = profile?.name;
      if (
        !name ||
        name !== normalizeName(name) ||
        hasVisibleCharacter(name) ||
        CONTROL_OR_BIDI.test(name) ||
        graphemeCount(name) > NAME_MAX
      )
        continue;
      let replacement;
      do {
        replacement = text.profiles.defaultName + suffix++;
      } while (names.has(replacement));
      profile.name = replacement;
      names.add(replacement);
    }
  }
  const checked = validateCatalog(data);
  if (!checked.ok) return { status: 'damaged', code: checked.code, raw };
  const known = new Set([...checked.catalog.profiles.map((profile) => profile.id), ...checked.catalog.pendingCleanup]);
  const orphans = profileDataKeyIds(rawStorage).filter((item) => !known.has(item.id));
  if (orphans.length) {
    return {
      status: 'orphaned',
      catalog: checked.catalog,
      staleActive: checked.staleActive,
      keys: orphans.map((item) => item.key),
      raw,
    };
  }
  return { status: 'ok', catalog: checked.catalog, staleActive: checked.staleActive, raw };
}

export function writeCatalog(rawStorage, catalog) {
  const checked = validateCatalog(catalog);
  if (!checked.ok) return { ok: false, reason: 'invalid' };
  if (checked.staleActive) return { ok: false, reason: 'active' };
  let serialized;
  try {
    serialized = JSON.stringify(checked.catalog);
    rawStorage.setItem(PROFILES_KEY, serialized);
    const readback = rawStorage.getItem(PROFILES_KEY);
    if (readback !== serialized) return { ok: false, reason: 'verify' };
  } catch {
    return { ok: false, reason: 'write' };
  }
  return { ok: true, catalog: checked.catalog };
}

// Synchronous storage adapter handed to existing lesson/practice modules.
// Default profile maps directly onto the original keys (legacy takeover);
// other profiles live under a namespaced key. Unregistered keys are refused.
export function profileStorage(rawStorage, profileId) {
  if (!rawStorage) throw new Error('Storage unavailable');
  if (!isProfileId(profileId)) throw new Error('Invalid profile id');
  const map = (key) => {
    if (!isPersonalKey(key)) return null;
    return physicalKey(profileId, key);
  };
  return {
    getItem(key) {
      const physical = map(key);
      if (!physical) return null;
      return rawStorage.getItem(physical);
    },
    setItem(key, value) {
      const physical = map(key);
      if (!physical) throw new Error('Unregistered storage key');
      rawStorage.setItem(physical, String(value));
    },
    removeItem(key) {
      const physical = map(key);
      if (!physical) throw new Error('Unregistered storage key');
      rawStorage.removeItem(physical);
    },
  };
}

export function hasProfileData(rawStorage, profileId) {
  if (!rawStorage || !isProfileId(profileId)) return false;
  for (const key of PERSONAL_KEYS) {
    try {
      if (rawStorage.getItem(physicalKey(profileId, key)) != null) return true;
    } catch {
      return true;
    }
  }
  return false;
}

export function profileHasAnyKeys(rawStorage, profileId) {
  if (!rawStorage || !isProfileId(profileId)) return false;
  if (hasProfileData(rawStorage, profileId)) return true;
  return profileDataKeyIds(rawStorage).some((item) => item.id === profileId);
}

// Remove only registered personal keys (old keys for `legacy`). Never clears
// the whole store, deletes by prefix alone, or touches device keys.
export function clearProfileData(rawStorage, profileId) {
  if (!rawStorage || !isProfileId(profileId)) return { ok: false, failures: PERSONAL_KEYS.slice() };
  const failures = [];
  for (const key of PERSONAL_KEYS) {
    const physical = physicalKey(profileId, key);
    try {
      rawStorage.removeItem(physical);
      if (rawStorage.getItem(physical) != null) failures.push(physical);
    } catch {
      failures.push(physical);
    }
  }
  return { ok: failures.length === 0, failures };
}

export function knownStorageKeys() {
  return [...new Set([PROFILES_KEY, ...PERSONAL_KEYS, ...LESSON_IDS.map(lessonKey), ...DEVICE_KEYS])];
}

export function collectRawEntries(rawStorage, keys = null) {
  if (!rawStorage) return [];
  const names = keys ? [...new Set(keys)] : enumerateStorageKeys(rawStorage);
  const list = names || knownStorageKeys();
  const entries = [];
  for (const key of list) {
    try {
      const value = rawStorage.getItem(key);
      if (value != null) entries.push({ key, value });
    } catch {
      /* an unreadable key is reported by the caller when needed */
    }
  }
  return entries;
}

export function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    map,
  };
}

export function allLessons() {
  return LESSON_IDS.map((id) => ({ id, key: lessonKey(id) }));
}

export { isLessonId };
