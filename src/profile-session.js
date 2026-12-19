// Profile lifecycle: catalog initialization, per-profile write locks, binding a
// page to one profile, and catalog mutations (create/edit/switch/delete/import).
// Storage, locks, clock, ID generator and session storage are all injectable;
// this module never touches the DOM.
import {
  LEGACY_PROFILE_ID,
  PROFILE_TARGET_KEY,
  DEFAULT_AVATAR,
  MAX_PROFILES,
  validateName,
  hasNameConflict,
  isAvatarValue,
  isProfileId,
  freshCatalog,
  readCatalog,
  writeCatalog,
  profileStorage,
  profileHasAnyKeys,
  clearProfileData,
  memoryStorage,
} from './profiles.js';
import { text } from './text.js';
import { exportProfileSnapshot, validateImportData, writeProfileData, createRescueDump } from './profile-backup.js';

export const CATALOG_LOCK = 'chess-kids-profiles-catalog-v1';
export const profileLockName = (id) => `chess-kids-profile:${id}`;

function readSessionTarget(sessionStore) {
  if (!sessionStore) return null;
  try {
    const value = sessionStore.getItem(PROFILE_TARGET_KEY);
    return typeof value === 'string' && value ? value : null;
  } catch {
    return null;
  }
}

function rememberTarget(store, id) {
  try {
    store?.setItem(PROFILE_TARGET_KEY, id);
  } catch {
    // A failed switch must not leave a stale tab preference on the next load.
    try {
      store?.removeItem(PROFILE_TARGET_KEY);
    } catch {
      /* Session storage blocked. */
    }
  }
}

async function acquireProfileLock(locks, profileId) {
  if (!locks?.request) return { supported: false, ok: true, release() {}, isHeld: () => true };
  let releaseHeld;
  let released = false;
  const held = new Promise((resolve) => {
    releaseHeld = resolve;
  });
  const release = () => {
    if (released) return;
    released = true;
    releaseHeld();
  };
  let outcome;
  try {
    outcome = await new Promise((resolve) => {
      let settled = false;
      const settle = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      try {
        const request = locks.request(profileLockName(profileId), { mode: 'exclusive', ifAvailable: true }, (lock) => {
          if (!lock) {
            settle({ ok: false });
            return undefined;
          }
          settle({ ok: true, lock });
          return held;
        });
        Promise.resolve(request).catch(() => settle({ ok: false }));
      } catch {
        settle({ ok: false });
      }
    });
  } catch {
    outcome = { ok: false };
  }
  if (!outcome?.ok) return { supported: true, ok: false, release() {}, isHeld: () => false };
  return { supported: true, ok: true, lock: outcome.lock, release, isHeld: () => !released };
}

export class ProfileSession {
  constructor({
    rawStorage = null,
    sessionStore = null,
    locks = null,
    newId = null,
    now = () => new Date(),
    onCatalogChange = null,
    onBindingLost = null,
  } = {}) {
    this.rawStorage = rawStorage;
    this.sessionStore = sessionStore;
    this.locks = locks?.request ? locks : null;
    this.newId = newId || defaultId;
    this.now = now;
    this.onCatalogChange = onCatalogChange;
    this.onBindingLost = onBindingLost;
    this.catalog = null;
    this.profile = null;
    this.profileId = null;
    this.profileLock = null;
    this.storage = null;
    this.mode = null;
    this.bootInfo = null;
    this.bindingLost = null;
    this.storageFreeze = null;
    this.readOnlyCatalog = false;
  }

  get locksAvailable() {
    return Boolean(this.locks?.request);
  }

  get canEditCatalog() {
    return Boolean(
      this.catalog && !this.readOnlyCatalog && this.mode !== 'temporary' && this.mode !== 'lost' && !this.bindingLost,
    );
  }

  snapshot() {
    return {
      ...(this.bootInfo || {}),
      state: this.mode === 'lost' ? 'lost' : this.bootInfo?.state,
      profile: this.profile ? { ...this.profile } : null,
      catalog: this.catalog
        ? {
            ...this.catalog,
            profiles: this.catalog.profiles.map((profile) => ({ ...profile })),
            pendingCleanup: [...this.catalog.pendingCleanup],
          }
        : null,
      bindingLost: this.bindingLost,
      locksAvailable: this.locksAvailable,
      catalogWritable: this.canEditCatalog,
    };
  }

  profiles() {
    return (this.catalog?.profiles || []).map((profile) => ({ ...profile }));
  }

  async start() {
    if (this.mode) return this.snapshot();
    if (!this.rawStorage) {
      this.#enterTemporary('unavailable', false);
      return this.snapshot();
    }
    const read = readCatalog(this.rawStorage);
    if (read.status === 'unavailable') {
      this.#enterTemporary('unavailable', false);
      return this.snapshot();
    }
    if (read.status === 'damaged') {
      this.#enterTemporary(read.code === 'version' ? 'version' : 'damaged', true);
      return this.snapshot();
    }
    if (read.status === 'orphaned') {
      this.#enterTemporary('orphaned', true);
      return this.snapshot();
    }
    let catalog = read.catalog;
    if (read.status === 'missing') {
      const init = await this.#initializeCatalog();
      if (!init.ok) {
        if (init.status === 'unavailable') {
          this.#enterTemporary('unavailable', false);
          return this.snapshot();
        }
        if (init.damaged) {
          this.#enterTemporary(init.code === 'version' ? 'version' : 'damaged', true);
          return this.snapshot();
        }
        if (init.orphaned) {
          this.#enterTemporary('orphaned', true);
          return this.snapshot();
        }
        if (init.writeFailed) {
          await this.#enterReadOnlyLegacy('unwritable');
          return this.snapshot();
        }
        this.#enterTemporary('unavailable', false);
        return this.snapshot();
      }
      catalog = init.catalog;
    }
    this.catalog = catalog;
    if (this.locks) {
      const cleaned = await this.#cleanupPending();
      if (cleaned?.catalog) {
        this.catalog = cleaned.catalog;
        catalog = cleaned.catalog;
      }
      const again = readCatalog(this.rawStorage);
      if (again.status === 'ok') {
        this.catalog = again.catalog;
        catalog = again.catalog;
      } else if (again.status === 'damaged') {
        this.#enterTemporary(again.code === 'version' ? 'version' : 'damaged', true);
        return this.snapshot();
      } else if (again.status === 'orphaned') {
        this.#enterTemporary('orphaned', true);
        return this.snapshot();
      } else if (again.status === 'unavailable') {
        this.#enterTemporary('unavailable', false);
        return this.snapshot();
      }
    }

    const sessionTarget = readSessionTarget(this.sessionStore);
    for (let attempt = 0; attempt < 4; attempt++) {
      const current = readCatalog(this.rawStorage);
      if (current.status === 'damaged') {
        this.#enterTemporary(current.code === 'version' ? 'version' : 'damaged', true);
        return this.snapshot();
      }
      if (current.status === 'orphaned') {
        this.#enterTemporary('orphaned', true);
        return this.snapshot();
      }
      if (current.status === 'unavailable') {
        this.#enterTemporary('unavailable', false);
        return this.snapshot();
      }
      if (current.status !== 'ok') continue;
      catalog = current.catalog;
      this.catalog = catalog;
      const staleActive = !catalog.profiles.some((profile) => profile.id === catalog.lastActiveId);
      const targetId = sessionTarget ?? (staleActive ? catalog.profiles[0].id : catalog.lastActiveId);
      let targetProfile = catalog.profiles.find((profile) => profile.id === targetId);
      const lock = targetProfile ? await acquireProfileLock(this.locks, targetId) : null;
      if (!lock?.ok) {
        this.profile = targetProfile ? { ...targetProfile } : null;
        this.profileId = null;
        this.mode = 'gate';
        this.bootInfo = {
          state: 'gate',
          mode: 'gate',
          catalog,
          occupiedId: targetProfile ? targetId : null,
          locksAvailable: true,
          warnings: [],
          rescueAvailable: false,
          catalogWritable: false,
        };
        return this.snapshot();
      }

      // Re-read after obtaining the lock; another tab may have changed or removed it.
      const verified = readCatalog(this.rawStorage);
      if (verified.status === 'ok' && verified.catalog.profiles.some((profile) => profile.id === targetId)) {
        catalog = verified.catalog;
        this.catalog = catalog;
        targetProfile = catalog.profiles.find((profile) => profile.id === targetId);
        const warnings = [];
        if (!this.locksAvailable) warnings.push('single-page');
        // A refresh restores this tab without changing the default for new tabs.
        if (staleActive && !catalog.profiles.some((profile) => profile.id === catalog.lastActiveId)) {
          warnings.push('stale-active');
          const fixed = await this.#fixActive(targetId);
          if (fixed.ok) {
            catalog = fixed.catalog;
            this.catalog = catalog;
          }
        }
        if (catalog.pendingCleanup.length) warnings.push('pending-cleanup');
        rememberTarget(this.sessionStore, targetId);
        this.#bind(catalog, targetProfile, lock, { warnings });
        return this.snapshot();
      }
      lock.release();
      if (verified.status === 'damaged') {
        this.#enterTemporary(verified.code === 'version' ? 'version' : 'damaged', true);
        return this.snapshot();
      }
      if (verified.status === 'orphaned') {
        this.#enterTemporary('orphaned', true);
        return this.snapshot();
      }
      if (verified.status === 'unavailable') {
        this.#enterTemporary('unavailable', false);
        return this.snapshot();
      }
      // Profile vanished or catalog became missing: resolve again from the latest catalog.
    }
    this.#enterTemporary('damaged', true);
    return this.snapshot();
  }

  async #initializeCatalog() {
    const attempt = async () => {
      const current = readCatalog(this.rawStorage);
      if (current.status === 'ok') return { ok: true, catalog: current.catalog, existing: true };
      if (current.status === 'missing') {
        const fresh = freshCatalog();
        const written = writeCatalog(this.rawStorage, fresh);
        if (!written.ok) return { ok: false, writeFailed: true };
        return { ok: true, catalog: written.catalog };
      }
      if (current.status === 'damaged') return { ok: false, damaged: true, code: current.code };
      if (current.status === 'orphaned') return { ok: false, orphaned: true };
      return { ok: false, status: 'unavailable' };
    };
    try {
      if (this.locks) return await this.locks.request(CATALOG_LOCK, { mode: 'exclusive' }, attempt);
      return await attempt();
    } catch {
      return { ok: false, status: 'unavailable' };
    }
  }

  async #enterReadOnlyLegacy(warning) {
    const catalog = freshCatalog();
    let lock = { ok: true, release() {}, isHeld: () => true, supported: false };
    if (this.locks) {
      const acquired = await acquireProfileLock(this.locks, LEGACY_PROFILE_ID);
      if (acquired.ok) lock = acquired;
    }
    this.catalog = catalog;
    this.readOnlyCatalog = true;
    return this.#bind(catalog, catalog.profiles[0], lock, {
      warnings: [warning, ...(this.locksAvailable ? [] : ['single-page'])],
      catalogWritable: false,
      rescueAvailable: true,
    });
  }

  #enterTemporary(reason, rescue) {
    this.mode = 'temporary';
    const memory = memoryStorage();
    this.storage = profileStorage(memory, LEGACY_PROFILE_ID);
    this.profile = { id: LEGACY_PROFILE_ID, name: text.profiles.defaultName, avatar: DEFAULT_AVATAR };
    this.profileId = null;
    this.catalog = null;
    this.readOnlyCatalog = true;
    const warnings = [`temporary-${reason}`];
    if (!this.locksAvailable) warnings.push('single-page');
    this.bootInfo = {
      state: 'temporary',
      mode: 'temporary',
      reason,
      profile: { ...this.profile },
      catalog: null,
      storage: this.storage,
      locksAvailable: this.locksAvailable,
      warnings,
      rescueAvailable: Boolean(rescue),
      catalogWritable: false,
    };
    return this.bootInfo;
  }

  #bind(catalog, profile, lock, extra = {}) {
    this.mode = 'bound';
    this.bindingLost = null;
    this.catalog = catalog;
    this.profile = { ...profile };
    this.profileId = profile.id;
    this.profileLock = lock;
    this.storageFreeze = null;
    const boundState = { frozen: false };
    const inner = profileStorage(this.rawStorage, profile.id);
    this.storageFreeze = () => {
      boundState.frozen = true;
    };
    this.storage = {
      getItem: (key) => inner.getItem(key),
      setItem: (key, value) => {
        if (boundState.frozen) throw new Error('Profile binding is frozen');
        inner.setItem(key, value);
      },
      removeItem: (key) => {
        if (boundState.frozen) throw new Error('Profile binding is frozen');
        inner.removeItem(key);
      },
    };
    const warnings = [...(extra.warnings || [])];
    this.bootInfo = {
      state: 'bound',
      mode: 'bound',
      profile: { ...profile },
      catalog,
      storage: this.storage,
      locksAvailable: this.locksAvailable,
      warnings,
      rescueAvailable: Boolean(extra.rescueAvailable),
      catalogWritable: extra.catalogWritable !== false && !this.readOnlyCatalog,
      readOnlyCatalog: Boolean(this.readOnlyCatalog),
    };
    return this.bootInfo;
  }

  async #fixActive(targetId) {
    try {
      if (this.locks) {
        return await this.locks.request(CATALOG_LOCK, { mode: 'exclusive' }, () => {
          const read = readCatalog(this.rawStorage);
          if (read.status !== 'ok') return { ok: false };
          if (!read.catalog.profiles.some((profile) => profile.id === targetId)) return { ok: false };
          if (read.catalog.lastActiveId === targetId) return { ok: true, catalog: read.catalog };
          const next = { ...read.catalog, lastActiveId: targetId, revision: read.catalog.revision + 1 };
          const written = writeCatalog(this.rawStorage, next);
          return written.ok ? { ok: true, catalog: written.catalog } : { ok: false };
        });
      }
      const read = readCatalog(this.rawStorage);
      if (read.status !== 'ok') return { ok: false };
      if (!read.catalog.profiles.some((profile) => profile.id === targetId)) return { ok: false };
      if (read.catalog.lastActiveId === targetId) return { ok: true, catalog: read.catalog };
      if (this.catalog && read.catalog.revision !== this.catalog.revision) return { ok: false };
      const next = { ...read.catalog, lastActiveId: targetId, revision: read.catalog.revision + 1 };
      const written = writeCatalog(this.rawStorage, next);
      return written.ok ? { ok: true, catalog: written.catalog } : { ok: false };
    } catch {
      return { ok: false };
    }
  }

  async #cleanupPending() {
    if (!this.locks) return null;
    try {
      return await this.locks.request(CATALOG_LOCK, { mode: 'exclusive' }, () => {
        const read = readCatalog(this.rawStorage);
        if (read.status !== 'ok') return null;
        const catalog = read.catalog;
        if (!catalog.pendingCleanup.length) return { catalog };
        const remaining = [];
        for (const id of catalog.pendingCleanup) {
          if (catalog.profiles.some((profile) => profile.id === id)) {
            remaining.push(id);
            continue;
          }
          const cleaned = clearProfileData(this.rawStorage, id);
          if (!cleaned.ok) remaining.push(id);
        }
        if (remaining.length === catalog.pendingCleanup.length) return { catalog };
        const next = { ...catalog, pendingCleanup: remaining, revision: catalog.revision + 1 };
        const written = writeCatalog(this.rawStorage, next);
        return written.ok ? { catalog: written.catalog } : { catalog };
      });
    } catch {
      return null;
    }
  }

  async #withCatalog(mutator) {
    const run = async (locked) => {
      const read = readCatalog(this.rawStorage);
      if (read.status === 'damaged') return { ok: false, reason: read.code === 'version' ? 'version' : 'damaged' };
      if (read.status === 'orphaned') return { ok: false, reason: 'orphaned' };
      if (read.status !== 'ok') return { ok: false, reason: 'unavailable' };
      if (!locked && this.catalog && read.catalog.revision !== this.catalog.revision) {
        return { ok: false, reason: 'conflict' };
      }
      return mutator(read.catalog);
    };
    try {
      if (this.locks) return await this.locks.request(CATALOG_LOCK, { mode: 'exclusive' }, () => run(true));
      return await run(false);
    } catch {
      return { ok: false, reason: 'write' };
    }
  }

  #pickNewId(catalog) {
    for (let attempt = 0; attempt < 16; attempt++) {
      let candidate;
      try {
        candidate = this.newId();
      } catch {
        return null;
      }
      if (typeof candidate !== 'string' || candidate === LEGACY_PROFILE_ID || !isProfileId(candidate)) continue;
      if (catalog.profiles.some((profile) => profile.id === candidate)) continue;
      if (catalog.pendingCleanup.includes(candidate)) continue;
      if (profileHasAnyKeys(this.rawStorage, candidate)) continue;
      return candidate;
    }
    return null;
  }

  async createProfile({ name, avatar } = {}) {
    if (!this.canEditCatalog) return { ok: false, reason: 'catalog-unavailable' };
    const checked = validateName(name);
    if (!checked.ok) {
      return { ok: false, reason: checked.reason === 'type' || checked.reason === 'empty' ? 'empty' : checked.reason };
    }
    if (!isAvatarValue(avatar)) return { ok: false, reason: 'avatar' };
    const result = await this.#withCatalog((catalog) => {
      if (catalog.profiles.length >= MAX_PROFILES) return { ok: false, reason: 'full' };
      if (hasNameConflict(catalog.profiles, checked.name)) return { ok: false, reason: 'duplicate' };
      const id = this.#pickNewId(catalog);
      if (!id) return { ok: false, reason: 'id' };
      const profile = { id, name: checked.name, avatar };
      const next = { ...catalog, profiles: [...catalog.profiles, profile], revision: catalog.revision + 1 };
      const written = writeCatalog(this.rawStorage, next);
      if (!written.ok) return { ok: false, reason: 'write' };
      return { ok: true, catalog: written.catalog, profile: { ...profile } };
    });
    if (result.ok) {
      this.catalog = result.catalog;
      this.onCatalogChange?.({ reason: 'create', id: result.profile.id });
    }
    return result;
  }

  async updateProfile(id, { name, avatar } = {}) {
    if (!this.canEditCatalog) return { ok: false, reason: 'catalog-unavailable' };
    if (!isProfileId(id)) return { ok: false, reason: 'missing' };
    const checked = validateName(name);
    if (!checked.ok) {
      return { ok: false, reason: checked.reason === 'type' || checked.reason === 'empty' ? 'empty' : checked.reason };
    }
    if (!isAvatarValue(avatar)) return { ok: false, reason: 'avatar' };
    const result = await this.#withCatalog((catalog) => {
      const index = catalog.profiles.findIndex((profile) => profile.id === id);
      if (index < 0) return { ok: false, reason: 'missing' };
      if (hasNameConflict(catalog.profiles, checked.name, id)) return { ok: false, reason: 'duplicate' };
      const current = catalog.profiles[index];
      if (current.name === checked.name && current.avatar === avatar) {
        return { ok: true, catalog, profile: { ...current }, unchanged: true };
      }
      const profile = { id, name: checked.name, avatar };
      const next = {
        ...catalog,
        profiles: catalog.profiles.map((item, position) => (position === index ? profile : item)),
        revision: catalog.revision + 1,
      };
      const written = writeCatalog(this.rawStorage, next);
      if (!written.ok) return { ok: false, reason: 'write' };
      return { ok: true, catalog: written.catalog, profile: { ...profile } };
    });
    if (result.ok) {
      this.catalog = result.catalog;
      if (this.profileId === id) this.profile = { ...result.profile };
      if (!result.unchanged) this.onCatalogChange?.({ reason: 'update', id });
    }
    return result;
  }

  async prepareSwitch(targetId) {
    if (!isProfileId(targetId)) return { ok: false, reason: 'missing' };
    if (this.mode === 'bound' && targetId === this.profileId) {
      return { ok: true, same: true, cancel() {}, release() {} };
    }
    if (this.mode === 'bound' && this.bindingLost) return { ok: false, reason: 'binding-lost' };
    if (!['bound', 'gate', 'lost'].includes(this.mode)) return { ok: false, reason: 'catalog-unavailable' };
    if (this.mode === 'bound' && this.readOnlyCatalog) return { ok: false, reason: 'catalog-unavailable' };
    const initial = readCatalog(this.rawStorage);
    if (initial.status !== 'ok') return { ok: false, reason: 'catalog-unavailable' };
    if (!initial.catalog.profiles.some((profile) => profile.id === targetId)) return { ok: false, reason: 'missing' };
    if (!this.locks && this.mode === 'bound' && this.catalog && initial.catalog.revision !== this.catalog.revision) {
      return { ok: false, reason: 'conflict' };
    }
    let lock = { ok: true, release() {}, isHeld: () => true, supported: false };
    if (this.locks) {
      lock = await acquireProfileLock(this.locks, targetId);
      if (!lock.ok) return { ok: false, reason: 'occupied', occupiedId: targetId };
      const verified = readCatalog(this.rawStorage);
      if (verified.status !== 'ok' || !verified.catalog.profiles.some((profile) => profile.id === targetId)) {
        lock.release();
        return { ok: false, reason: verified.status === 'ok' ? 'missing' : 'catalog-unavailable' };
      }
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      lock.release();
    };
    const commit = async () => {
      if (released) return { ok: false, reason: 'cancelled' };
      const result = await this.#withCatalog((catalog) => {
        if (this.mode === 'bound' && this.bindingLost) return { ok: false, reason: 'binding-lost' };
        if (this.mode === 'bound' && !catalog.profiles.some((profile) => profile.id === this.profileId)) {
          return { ok: false, reason: 'binding-lost' };
        }
        const target = catalog.profiles.find((profile) => profile.id === targetId);
        if (!target) return { ok: false, reason: 'missing' };
        const next = { ...catalog, lastActiveId: targetId, revision: catalog.revision + 1 };
        const written = writeCatalog(this.rawStorage, next);
        if (!written.ok) return { ok: false, reason: 'write' };
        return { ok: true, catalog: written.catalog, profile: { ...target } };
      });
      if (!result.ok) {
        release();
        return result;
      }
      this.catalog = result.catalog;
      rememberTarget(this.sessionStore, targetId);
      return { ok: true, profile: result.profile, catalog: result.catalog };
    };
    return { ok: true, same: false, commit, cancel: release, release };
  }

  async deleteProfile(id) {
    if (!this.locks) return { ok: false, reason: 'locks-unsupported' };
    if (this.mode !== 'bound' || this.bindingLost) return { ok: false, reason: 'binding-lost' };
    if (!this.canEditCatalog) return { ok: false, reason: 'catalog-unavailable' };
    if (!isProfileId(id)) return { ok: false, reason: 'missing' };
    if (id === this.profileId) return { ok: false, reason: 'current' };
    try {
      return await this.locks.request(CATALOG_LOCK, { mode: 'exclusive' }, async () => {
        const read = readCatalog(this.rawStorage);
        if (read.status !== 'ok') {
          return {
            ok: false,
            reason: read.status === 'damaged' && read.code === 'version' ? 'version' : 'catalog-unavailable',
          };
        }
        const catalog = read.catalog;
        if (!catalog.profiles.some((profile) => profile.id === id)) return { ok: false, reason: 'missing' };
        if (catalog.profiles.length <= 1) return { ok: false, reason: 'last' };
        if (id === this.profileId) return { ok: false, reason: 'current' };
        if (!catalog.profiles.some((profile) => profile.id === this.profileId)) {
          return { ok: false, reason: 'binding-lost' };
        }
        const targetLock = await acquireProfileLock(this.locks, id);
        if (!targetLock.ok) return { ok: false, reason: 'occupied' };
        try {
          const remaining = catalog.profiles.filter((profile) => profile.id !== id);
          const lastActiveId = remaining.some((profile) => profile.id === catalog.lastActiveId)
            ? catalog.lastActiveId
            : remaining.some((profile) => profile.id === this.profileId)
              ? this.profileId
              : remaining[0].id;
          const next = {
            ...catalog,
            lastActiveId,
            profiles: remaining,
            pendingCleanup: [...catalog.pendingCleanup.filter((item) => item !== id), id],
            revision: catalog.revision + 1,
          };
          const written = writeCatalog(this.rawStorage, next);
          if (!written.ok) return { ok: false, reason: 'write' };
          this.catalog = written.catalog;
          this.onCatalogChange?.({ reason: 'delete', id });
          const cleaned = clearProfileData(this.rawStorage, id);
          let fullyCleaned = false;
          if (cleaned.ok) {
            const finalCatalog = {
              ...written.catalog,
              pendingCleanup: written.catalog.pendingCleanup.filter((item) => item !== id),
              revision: written.catalog.revision + 1,
            };
            const finalWritten = writeCatalog(this.rawStorage, finalCatalog);
            if (finalWritten.ok) {
              this.catalog = finalWritten.catalog;
              fullyCleaned = true;
            }
          }
          return { ok: true, profileId: id, fullyCleaned, failures: cleaned.failures };
        } finally {
          targetLock.release();
        }
      });
    } catch {
      return { ok: false, reason: 'write' };
    }
  }

  async importProfile(preview, { name } = {}) {
    if (!this.canEditCatalog) return { ok: false, reason: 'catalog-unavailable' };
    if (!preview || typeof preview !== 'object' || !preview.data) return { ok: false, reason: 'invalid' };
    if (!isAvatarValue(preview.avatar)) return { ok: false, reason: 'avatar' };
    const checked = validateName(name ?? preview.name);
    if (!checked.ok) {
      return { ok: false, reason: checked.reason === 'type' || checked.reason === 'empty' ? 'empty' : checked.reason };
    }
    const validated = validateImportData(preview.data);
    if (!validated.ok) return { ok: false, reason: 'invalid', detail: validated };
    const run = async (catalog, locked) =>
      this.#doImport(catalog, locked, checked.name, preview.avatar, validated.data);
    try {
      if (this.locks) {
        return await this.locks.request(CATALOG_LOCK, { mode: 'exclusive' }, () => {
          const read = readCatalog(this.rawStorage);
          if (read.status !== 'ok') return { ok: false, reason: 'catalog-unavailable' };
          return run(read.catalog, true);
        });
      }
      const read = readCatalog(this.rawStorage);
      if (read.status !== 'ok') return { ok: false, reason: 'catalog-unavailable' };
      if (this.catalog && read.catalog.revision !== this.catalog.revision) {
        return { ok: false, reason: 'conflict' };
      }
      return await run(read.catalog, false);
    } catch {
      return { ok: false, reason: 'write' };
    }
  }

  async #doImport(catalog, locked, name, avatar, data) {
    if (catalog.profiles.length >= MAX_PROFILES) return { ok: false, reason: 'full' };
    if (hasNameConflict(catalog.profiles, name)) return { ok: false, reason: 'duplicate' };
    const id = this.#pickNewId(catalog);
    if (!id) return { ok: false, reason: 'id' };
    const profile = { id, name, avatar };
    const registered = {
      ...catalog,
      pendingCleanup: [...catalog.pendingCleanup.filter((item) => item !== id), id],
      revision: catalog.revision + 1,
    };
    const regWritten = writeCatalog(this.rawStorage, registered);
    if (!regWritten.ok) return { ok: false, reason: 'write' };
    this.catalog = regWritten.catalog;
    const dataStorage = profileStorage(this.rawStorage, id);
    const written = writeProfileData(dataStorage, data);
    if (!written.ok) return this.#rollbackImport(id, 'write');
    if (!locked) {
      const check = readCatalog(this.rawStorage);
      if (check.status !== 'ok' || check.catalog.revision !== regWritten.catalog.revision) {
        return this.#rollbackImport(id, 'conflict');
      }
    }
    const finalCatalog = {
      ...regWritten.catalog,
      profiles: [...regWritten.catalog.profiles, profile],
      pendingCleanup: regWritten.catalog.pendingCleanup.filter((item) => item !== id),
      revision: regWritten.catalog.revision + 1,
    };
    const finalWritten = writeCatalog(this.rawStorage, finalCatalog);
    if (finalWritten.ok) {
      this.catalog = finalWritten.catalog;
      this.onCatalogChange?.({ reason: 'import', id });
      return { ok: true, profile: { ...profile }, catalog: finalWritten.catalog };
    }
    // The final catalog write could not be confirmed. Re-read before touching data.
    const after = readCatalog(this.rawStorage);
    if (after.status !== 'ok') return { ok: false, reason: 'uncertain', pendingId: id };
    const published = after.catalog.profiles.find((item) => item.id === id);
    if (published) {
      this.catalog = after.catalog;
      this.onCatalogChange?.({ reason: 'import', id });
      return { ok: true, profile: { ...published }, catalog: after.catalog };
    }
    if (!after.catalog.pendingCleanup.includes(id)) {
      return { ok: false, reason: 'uncertain', pendingId: id };
    }
    this.catalog = after.catalog;
    return this.#rollbackImport(id, 'write');
  }

  async #rollbackImport(id, failureReason) {
    const read = readCatalog(this.rawStorage);
    if (read.status !== 'ok') return { ok: false, reason: 'uncertain', pendingId: id };
    if (read.catalog.profiles.some((profile) => profile.id === id)) {
      this.catalog = read.catalog;
      const profile = read.catalog.profiles.find((item) => item.id === id);
      this.onCatalogChange?.({ reason: 'import', id });
      return { ok: true, profile: { ...profile }, catalog: read.catalog };
    }
    if (!read.catalog.pendingCleanup.includes(id)) {
      return { ok: false, reason: 'uncertain', pendingId: id };
    }
    this.catalog = read.catalog;
    const cleaned = clearProfileData(this.rawStorage, id);
    if (!cleaned.ok) {
      this.onCatalogChange?.({ reason: 'rollback', id });
      return { ok: false, reason: 'pending', pendingId: id };
    }
    const attemptClearMarker = (base) => {
      const next = {
        ...base,
        pendingCleanup: base.pendingCleanup.filter((item) => item !== id),
        revision: base.revision + 1,
      };
      return writeCatalog(this.rawStorage, next);
    };
    let markerCleared = false;
    if (this.locks) {
      const written = attemptClearMarker(read.catalog);
      if (written.ok) {
        this.catalog = written.catalog;
        markerCleared = true;
      }
    } else {
      const again = readCatalog(this.rawStorage);
      if (again.status === 'ok' && again.catalog.revision === read.catalog.revision) {
        const written = attemptClearMarker(again.catalog);
        if (written.ok) {
          this.catalog = written.catalog;
          markerCleared = true;
        }
      }
    }
    this.onCatalogChange?.({ reason: 'rollback', id });
    return { ok: false, reason: markerCleared ? failureReason : 'pending', pendingId: id };
  }

  async refreshCatalog() {
    if (this.mode === 'temporary') return { status: 'temporary' };
    if (this.mode === 'lost' || this.bindingLost) return { status: 'lost', reason: this.bindingLost };
    const read = readCatalog(this.rawStorage);
    if (read.status === 'ok') {
      this.catalog = read.catalog;
      if (this.mode === 'bound') {
        const profile = read.catalog.profiles.find((item) => item.id === this.profileId);
        if (!profile) {
          this.#loseBinding('removed');
          return { status: 'lost', reason: 'removed' };
        }
        this.profile = { ...profile };
        const held = await this.#verifyLockHeld();
        if (!held) {
          this.#loseBinding('lock');
          return { status: 'lost', reason: 'lock' };
        }
      }
      this.onCatalogChange?.({ reason: 'refresh' });
      return { status: 'ok', catalog: read.catalog, staleActive: read.staleActive };
    }
    if (this.mode === 'bound') {
      this.#loseBinding('catalog');
      return { status: 'lost', reason: 'catalog' };
    }
    if (this.mode === 'gate') {
      this.catalog = read.catalog || null;
      this.onCatalogChange?.({ reason: 'refresh' });
    }
    return { status: read.status, ...(read.code ? { code: read.code } : {}) };
  }

  async recheckBinding() {
    if (this.mode !== 'bound') return { status: this.mode };
    if (this.bindingLost) return { status: 'lost', reason: this.bindingLost };
    const held = await this.#verifyLockHeld();
    if (!held) {
      this.#loseBinding('lock');
      return { status: 'lost', reason: 'lock' };
    }
    return this.refreshCatalog();
  }

  async #verifyLockHeld() {
    if (!this.profileLock?.supported) return true;
    if (!this.profileLock.isHeld()) return false;
    if (typeof this.locks?.query === 'function') {
      try {
        const state = await this.locks.query();
        const held = (state?.held || []).map((lock) => lock.name);
        if (!held.includes(profileLockName(this.profileId))) return false;
      } catch {
        /* query is a best-effort check */
      }
    }
    return true;
  }

  #loseBinding(reason) {
    if (this.bindingLost) return;
    this.bindingLost = reason;
    this.mode = 'lost';
    try {
      this.storageFreeze?.();
    } catch {
      /* already frozen */
    }
    const lock = this.profileLock;
    this.profileLock = null;
    const notify = this.onBindingLost;
    this.onCatalogChange = null;
    this.onBindingLost = null;
    lock?.release?.();
    notify?.(reason);
  }

  async exportProfile(targetId) {
    if (this.mode === 'temporary' || !this.catalog) return { ok: false, reason: 'catalog-unavailable' };
    const profileFromCatalog = (catalog) => catalog?.profiles.find((profile) => profile.id === targetId) || null;
    if (this.mode === 'bound' && targetId === this.profileId && !this.bindingLost) {
      return exportProfileSnapshot(
        this.rawStorage,
        this.profileId,
        { name: this.profile.name, avatar: this.profile.avatar },
        { now: this.now },
      );
    }
    if (this.locks) {
      const lock = await acquireProfileLock(this.locks, targetId);
      if (!lock.ok) return { ok: false, reason: 'occupied' };
      try {
        const read = readCatalog(this.rawStorage);
        if (read.status !== 'ok') return { ok: false, reason: 'catalog-unavailable' };
        const profile = profileFromCatalog(read.catalog);
        if (!profile) return { ok: false, reason: 'missing' };
        return exportProfileSnapshot(
          this.rawStorage,
          targetId,
          { name: profile.name, avatar: profile.avatar },
          { now: this.now },
        );
      } finally {
        lock.release();
      }
    }
    const read = readCatalog(this.rawStorage);
    if (read.status === 'ok') {
      const profile = profileFromCatalog(read.catalog);
      if (!profile) return { ok: false, reason: 'missing' };
      return exportProfileSnapshot(
        this.rawStorage,
        targetId,
        { name: profile.name, avatar: profile.avatar },
        { now: this.now },
      );
    }
    const profile = profileFromCatalog(this.catalog);
    if (!profile) return { ok: false, reason: 'missing' };
    return exportProfileSnapshot(
      this.rawStorage,
      targetId,
      { name: profile.name, avatar: profile.avatar },
      { now: this.now },
    );
  }

  rescueDump(profileId = null) {
    if (!this.rawStorage) return null;
    return createRescueDump(this.rawStorage, { profileId, now: this.now });
  }

  dispose() {
    const lock = this.profileLock;
    this.profileLock = null;
    this.onCatalogChange = null;
    this.onBindingLost = null;
    lock?.release?.();
  }
}

function defaultId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
