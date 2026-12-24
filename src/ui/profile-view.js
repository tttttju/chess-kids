// Local chess-kid profiles UI: top-bar chip, switch/editor/import/delete
// dialogs, occupancy gate and the #profiles management view, including local
// avatar cropping/compression. Catalog rules stay in the profile modules.
import {
  PROFILES_KEY,
  PROFILE_DATA_PREFIX,
  AVATAR_IDS,
  AVATARS,
  DEFAULT_AVATAR,
  MAX_CUSTOM_AVATAR_INPUT_BYTES,
  avatarPiece,
  isAvatarValue,
  isCustomAvatar,
  validateName,
  nameKey,
} from '../profiles.js';
import { MAX_BACKUP_BYTES, previewProfileImport, profileSummary, createRescueDump } from '../profile-backup.js';
import { text } from '../text.js?v=editorial-v4';
import { createPieceSvg, createIconSvg } from '../pieces-svg.js';
import { $, element, openDialog, closeDialog, bindDialogClose, downloadJson, formatDateTime } from './dom.js';

const promotionDialog = $('#promotion-dialog');

export function createProfileView(ctx) {
  let switchNoticeMessage = '';
  let profilesStatus = '';
  let editorSubmitting = false;
  let editorTarget = null;
  let editorCustomAvatar = null;
  let avatarRequest = null;
  let importRequest = 0;
  let deleteTarget = null;
  let importPreview = null;
  let editorOpener = null;
  let importOpener = null;
  let pendingRescue = null;
  let gateInfo = null;
  let profileInfo = null;
  let activeProfile = null;
  let profileWarnings = [];

  function fillAvatar(container, avatar) {
    container.replaceChildren();
    if (isCustomAvatar(avatar)) {
      const image = document.createElement('img');
      image.className = 'profile-avatar-image';
      image.src = avatar;
      image.alt = '';
      image.draggable = false;
      container.append(image);
      return;
    }
    const svg = createPieceSvg(avatarPiece(avatar) || 'r', 'emerald');
    if (svg) container.append(svg);
  }

  const avatarNode = (avatar, sizeClass = '') => {
    const wrap = document.createElement('span');
    wrap.className = `profile-avatar${sizeClass ? ` ${sizeClass}` : ''}`;
    wrap.setAttribute('aria-hidden', 'true');
    fillAvatar(wrap, avatar);
    return wrap;
  };

  const buttonNode = (className, label) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    return button;
  };

  function fillProfileText() {
    for (const element of document.querySelectorAll('[data-copy]')) {
      element.textContent = text.pages[element.dataset.copy];
    }
    $('#profile-dialog-title').textContent = text.profiles.dialogTitle;
    $('#profile-dialog-note').textContent = text.profiles.dialogNote;
    $('#profile-dialog-close').textContent = text.profiles.close;
    $('#profile-dialog-add').textContent = text.profiles.add;
    $('#profile-dialog-manage').textContent = text.profiles.manage;
    $('#profile-dialog-cancel').textContent = text.profiles.cancel;
    $('#profile-dialog-rescue').textContent = text.profiles.rescue;
    $('#profile-editor-save').textContent = text.profiles.save;
    $('#profile-editor-cancel').textContent = text.profiles.cancel;
    $('#profile-name-label').textContent = text.profiles.nameLabel;
    $('#profile-name-hint').textContent = text.profiles.nameHint;
    $('#profile-name-input').placeholder = text.profiles.namePlaceholder;
    $('#profile-avatar-label').textContent = text.profiles.avatarLabel;
    $('#profile-avatar-upload').textContent = text.profiles.customAvatar;
    $('#profile-avatar-hint').textContent = text.profiles.avatarHint;
    $('#profile-import-title').textContent = text.profiles.importTitle;
    $('#profile-import-intro').textContent = text.profiles.importIntro;
    $('#profile-import-name-label').textContent = text.profiles.importNameLabel;
    $('#profile-import-name-hint').textContent = text.profiles.importNameHint;
    $('#profile-import-name').placeholder = text.profiles.namePlaceholder;
    $('#profile-import-confirm').textContent = text.profiles.importConfirm;
    $('#profile-import-cancel').textContent = text.profiles.cancel;
    $('#profile-delete-export').textContent = text.profiles.deleteExport;
    $('#profile-delete-cancel').textContent = text.profiles.cancel;
    $('#profile-delete-confirm').textContent = text.profiles.deleteConfirm;
    $('#profile-banner-rescue').textContent = text.profiles.rescue;
    $('#profiles-add').textContent = text.profiles.add;
    $('#profiles-import').textContent = text.profiles.importButton;
    $('#profiles-rescue').textContent = text.profiles.rescue;
    $('#profiles-lead').textContent = text.profiles.manageIntro;
    $('#profiles-scope').textContent = text.profiles.manageScope;
    $('#open-profiles').textContent = text.profiles.manage;
    $('#profile-gate-title').textContent = text.profiles.gateTitle;
    $('#profile-switch-list').setAttribute('aria-label', text.profiles.switchListLabel);
  }

  function temporaryMessage() {
    const reason = profileInfo?.reason || 'unavailable';
    return text.profiles.temporary[reason] || text.profiles.temporary.unavailable;
  }

  function renderProfileChip() {
    const chip = $('#profile-chip');
    if (!chip || !activeProfile) return;
    fillAvatar($('#profile-chip-avatar'), activeProfile.avatar);
    $('#profile-chip-name').textContent = activeProfile.name;
    chip.setAttribute('aria-label', text.profiles.chipLabel(activeProfile.name));
  }

  function renderProfileBanner() {
    const banner = $('#profile-banner');
    const messageEl = $('#profile-banner-text');
    const rescueBtn = $('#profile-banner-rescue');
    if (!banner) return;
    const messages = [];
    if (profileInfo?.state === 'temporary') messages.push(temporaryMessage());
    if (profileWarnings.includes('stale-active')) messages.push(text.profiles.staleActive);
    if (profileWarnings.includes('unwritable')) messages.push(text.profiles.temporary.unwritable);
    if (profileWarnings.includes('pending-cleanup') && profileInfo?.state === 'bound') {
      messages.push(text.profiles.temporary.pendingCleanup);
    }
    if (ctx.state.frozen) messages.push(text.profiles.temporary.frozen);
    const message = messages.join(' ');
    banner.hidden = !message;
    messageEl.textContent = message;
    rescueBtn.hidden = !(profileInfo?.rescueAvailable || ctx.state.frozen);
  }

  function setSwitchNotice(message) {
    switchNoticeMessage = message || '';
    if (gateInfo) {
      $('#profile-gate-status').textContent = switchNoticeMessage;
      return;
    }
    const notice = $('#profile-dialog-notice');
    if (!notice) return;
    notice.hidden = !switchNoticeMessage;
    notice.textContent = switchNoticeMessage;
  }

  function switchReasonText(reason, occupiedId = null) {
    switch (reason) {
      case 'occupied': {
        const profile = ctx.state.profileSession?.profiles().find((item) => item.id === occupiedId);
        return profile ? text.profiles.occupied(profile.name) : text.profiles.switchOccupied;
      }
      case 'conflict':
        return text.profiles.switchConflict;
      case 'missing':
        return text.profiles.missing;
      case 'binding-lost':
        return text.profiles.bindingLost.removed;
      case 'catalog-unavailable':
        return text.profiles.catalogUnavailable;
      default:
        return text.profiles.switchFailed;
    }
  }

  function profileErrorText(reason) {
    const key = reason === 'type' ? 'empty' : reason;
    if (key === 'missing') return text.profiles.missing;
    return text.profiles.errors[key] || text.profiles.errors.write;
  }

  function onSwitchListKey(event, button) {
    const keys = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const items = [...$('#profile-switch-list').querySelectorAll('.profile-switch-item')];
    if (!items.length) return;
    const index = items.indexOf(button);
    let next;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else next = items.length - 1;
    for (const item of items) item.tabIndex = item === items[next] ? 0 : -1;
    items[next].focus();
  }

  function renderSwitchDialog(notice = '') {
    const list = $('#profile-switch-list');
    const note = $('#profile-dialog-note');
    const rescueBtn = $('#profile-dialog-rescue');
    const addBtn = $('#profile-dialog-add');
    const manageLink = $('#profile-dialog-manage');
    const temporary = profileInfo?.state === 'temporary';
    const lostCatalog =
      ctx.state.frozen &&
      ctx.state.profileSession?.mode === 'lost' &&
      ctx.state.profileSession?.bindingLost === 'catalog';
    rescueBtn.hidden = !(profileInfo?.rescueAvailable || ctx.state.frozen || pendingRescue);
    manageLink.hidden = false;
    if (temporary || lostCatalog) {
      addBtn.hidden = true;
      note.textContent = '';
      list.replaceChildren();
      list.hidden = true;
      const message =
        notice || switchNoticeMessage || (temporary ? temporaryMessage() : text.profiles.bindingLost.catalog);
      setSwitchNotice(message);
      return;
    }
    addBtn.hidden = !ctx.state.profileSession?.canEditCatalog || ctx.state.frozen;
    list.hidden = false;
    note.textContent = text.profiles.dialogNote;
    let message = notice || switchNoticeMessage;
    if (!message && profileWarnings.includes('single-page')) message = text.profiles.temporary.singlePage;
    if (!message && profileWarnings.includes('pending-cleanup')) message = text.profiles.temporary.pendingCleanup;
    if (!message && ctx.state.frozen) message = text.profiles.temporary.frozen;
    setSwitchNotice(message);
    const profiles = ctx.state.profileSession?.profiles() || [];
    const selectedId = activeProfile?.id || gateInfo?.occupiedId || profiles[0]?.id;
    const items = profiles.map((profile) => {
      const summary = profileSummary(ctx.state.rawStorage, profile.id);
      const isCurrent = Boolean(activeProfile && profile.id === activeProfile.id && !gateInfo);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'profile-switch-item';
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(isCurrent));
      button.dataset.profile = profile.id;
      button.tabIndex = profile.id === selectedId ? 0 : -1;
      button.setAttribute('aria-label', text.profiles.switchLabel(profile.name, summary.mastered, isCurrent));
      const main = document.createElement('span');
      main.className = 'profile-switch-main';
      main.append(
        element('strong', '', profile.name),
        element('small', '', text.profiles.masteredCount(summary.mastered)),
      );
      button.append(avatarNode(profile.avatar), main);
      if (isCurrent) {
        const mark = document.createElement('span');
        mark.className = 'profile-current-mark';
        const icon = createIconSvg('check');
        if (icon) mark.append(icon);
        mark.append(document.createTextNode(text.profiles.current));
        button.append(mark);
      }
      button.addEventListener('click', () => {
        if (isCurrent) {
          closeDialog($('#profile-dialog'));
          return;
        }
        performSwitch(profile.id);
      });
      button.addEventListener('keydown', (event) => onSwitchListKey(event, button));
      return button;
    });
    list.replaceChildren(...items);
  }

  function openSwitchDialog(opener = $('#profile-chip'), notice = '') {
    switchNoticeMessage = notice || '';
    renderSwitchDialog(switchNoticeMessage);
    const dialog = $('#profile-dialog');
    openDialog(dialog, opener);
    const target =
      $('#profile-switch-list .profile-switch-item[aria-checked="true"]') ||
      $('#profile-switch-list .profile-switch-item') ||
      $('#profile-dialog-close');
    target?.focus();
  }

  function renderGate(info) {
    gateInfo = info;
    $('#profile-gate-note').textContent = info.profile
      ? text.profiles.gateNote(info.profile.name)
      : text.profiles.bindingLost.removed;
    $('#profile-gate-status').textContent = switchNoticeMessage;
    const profiles = info.catalog?.profiles || [];
    const list = $('#profile-gate-list');
    list.replaceChildren(
      ...profiles.map((profile) => {
        const li = document.createElement('li');
        li.className = 'profile-manage-item';
        const summary = profileSummary(ctx.state.rawStorage, profile.id);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'profile-switch-item';
        button.dataset.profile = profile.id;
        button.setAttribute('aria-label', text.profiles.switchLabel(profile.name, summary.mastered, false));
        const main = document.createElement('span');
        main.className = 'profile-switch-main';
        main.append(
          element('strong', '', profile.name),
          element('small', '', text.profiles.masteredCount(summary.mastered)),
        );
        button.append(avatarNode(profile.avatar), main);
        if (profile.id === info.occupiedId) {
          button.append(element('span', 'profile-occupied-tag', text.profiles.occupiedShort));
        }
        button.addEventListener('click', () => {
          if (ctx.state.switching) return;
          performSwitch(profile.id);
        });
        li.append(button);
        return li;
      }),
    );
  }

  async function performSwitch(targetId, { skipOnlineGuard = false, skipFlush = false } = {}) {
    const profileSession = ctx.state.profileSession;
    if (ctx.state.switching) return false;
    if (!gateInfo && activeProfile && targetId === activeProfile.id) {
      closeDialog($('#profile-dialog'));
      return true;
    }
    if (!skipOnlineGuard && ctx.views.online?.isBusy()) {
      setSwitchNotice(text.profiles.leaveOnlineFirst);
      return false;
    }
    ctx.state.switching = true;
    document.body.classList.add('profile-switching');
    ctx.views.lesson?.cancelDrag();
    ctx.views.practice?.cancelDrag();
    ctx.views.online?.cancelDrag();
    if (promotionDialog.open) promotionDialog.close();
    let prepared;
    try {
      prepared = await profileSession.prepareSwitch(targetId);
    } catch {
      prepared = { ok: false, reason: 'write' };
    }
    if (!prepared.ok) {
      ctx.state.switching = false;
      document.body.classList.remove('profile-switching');
      setSwitchNotice(switchReasonText(prepared.reason, prepared.occupiedId));
      return false;
    }
    if (prepared.same) {
      ctx.state.switching = false;
      document.body.classList.remove('profile-switching');
      closeDialog($('#profile-dialog'));
      return true;
    }
    if (!skipFlush && !ctx.flushBusiness()) {
      prepared.cancel();
      ctx.state.switching = false;
      document.body.classList.remove('profile-switching');
      setSwitchNotice(text.profiles.flushFailed);
      return false;
    }
    ctx.invalidateTransient();
    let committed;
    try {
      committed = await prepared.commit();
    } catch {
      committed = { ok: false, reason: 'write' };
    }
    if (!committed.ok) {
      ctx.state.switching = false;
      document.body.classList.remove('profile-switching');
      prepared.cancel?.();
      ctx.state.practice?.resume();
      setSwitchNotice(switchReasonText(committed.reason, committed.occupiedId));
      return false;
    }
    // Keep `switching` true: the full navigation releases the page's locks.
    window.location.assign('./');
    return true;
  }

  function renderAvatarOptions(selected, customAvatar = null) {
    const container = $('#profile-avatar-options');
    const options = AVATAR_IDS.map((id) => {
      const label = document.createElement('label');
      label.className = 'avatar-choice';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'profile-avatar';
      input.value = id;
      input.checked = id === selected;
      const figure = document.createElement('span');
      figure.className = 'avatar-figure';
      figure.setAttribute('aria-hidden', 'true');
      const svg = createPieceSvg(AVATARS[id], 'emerald');
      if (svg) figure.append(svg);
      label.setAttribute('aria-label', text.profiles.avatarOption(text.profiles.avatarNames[id]));
      label.append(input, figure, element('span', '', text.profiles.avatarNames[id]));
      return label;
    });
    if (isCustomAvatar(customAvatar)) {
      const label = document.createElement('label');
      label.className = 'avatar-choice avatar-choice-custom';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'profile-avatar';
      input.value = 'custom';
      input.checked = selected === 'custom';
      const figure = document.createElement('span');
      figure.className = 'avatar-figure';
      figure.setAttribute('aria-hidden', 'true');
      const image = document.createElement('img');
      image.src = customAvatar;
      image.alt = '';
      image.draggable = false;
      figure.append(image);
      label.setAttribute('aria-label', text.profiles.customAvatarOption);
      label.append(input, figure, element('span', '', text.profiles.customAvatarName));
      options.push(label);
    }
    container.replaceChildren(...options);
    $('#profile-avatar-upload').textContent = isCustomAvatar(customAvatar)
      ? text.profiles.changeCustomAvatar
      : text.profiles.customAvatar;
  }

  function currentEditorAvatar() {
    const selected = document.querySelector('input[name="profile-avatar"]:checked')?.value || '';
    if (selected === 'custom') return isCustomAvatar(editorCustomAvatar) ? editorCustomAvatar : '';
    return selected;
  }

  function loadAvatarImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('decode'));
      image.src = url;
    });
  }

  function encodeAvatarImage(image) {
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    const side = Math.min(width, height);
    if (!side) return null;
    for (const size of [96, 72, 48]) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d');
      if (!context) return null;
      const sx = (width - side) / 2;
      const sy = (height - side) / 2;
      context.clearRect(0, 0, size, size);
      context.drawImage(image, sx, sy, side, side, 0, 0, size, size);
      for (const quality of [0.85, 0.7, 0.5]) {
        try {
          const data = canvas.toDataURL('image/webp', quality);
          if (data.startsWith('data:image/webp;base64,') && isCustomAvatar(data)) return data;
        } catch {
          /* try the next quality or fallback */
        }
      }
      try {
        const data = canvas.toDataURL('image/png');
        if (data.startsWith('data:image/png;base64,') && isCustomAvatar(data)) return data;
      } catch {
        /* try a smaller size */
      }
    }
    return null;
  }

  async function processAvatarFile(file) {
    if (!file) return;
    const dialog = $('#profile-editor-dialog');
    const errorEl = $('#profile-editor-error');
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];
    if (!allowed.includes(file.type)) {
      errorEl.textContent = text.profiles.avatarErrors.type;
      return;
    }
    if (file.size > MAX_CUSTOM_AVATAR_INPUT_BYTES) {
      errorEl.textContent = text.profiles.avatarErrors.tooLarge;
      return;
    }
    const uploadButton = $('#profile-avatar-upload');
    const request = { target: editorTarget };
    avatarRequest = request;
    const current = () => dialog.open && avatarRequest === request && editorTarget === request.target;
    uploadButton.disabled = true;
    let url = null;
    try {
      url = URL.createObjectURL(file);
      const image = await loadAvatarImage(url);
      if (!current()) return;
      const data = encodeAvatarImage(image);
      if (!data) {
        errorEl.textContent = text.profiles.avatarErrors.tooBig;
        return;
      }
      editorCustomAvatar = data;
      renderAvatarOptions('custom', editorCustomAvatar);
      errorEl.textContent = '';
      document.querySelector('input[name="profile-avatar"][value="custom"]')?.focus();
    } catch (error) {
      if (current()) {
        errorEl.textContent = text.profiles.avatarErrors[error?.message] || text.profiles.avatarErrors.decode;
      }
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (current()) {
        avatarRequest = null;
        uploadButton.disabled = false;
      }
    }
  }

  function openProfileEditor(target = null, opener = null) {
    editorTarget = target;
    const profile = target ? ctx.state.profileSession.profiles().find((item) => item.id === target.id) : null;
    if (target && !profile) return;
    $('#profile-editor-title').textContent = profile ? text.profiles.editTitle : text.profiles.addTitle;
    $('#profile-editor-note').textContent = profile ? text.profiles.editNote : text.profiles.addNote;
    $('#profile-name-input').value = profile?.name || '';
    $('#profile-editor-error').textContent = '';
    const avatar = profile?.avatar || DEFAULT_AVATAR;
    editorCustomAvatar = isCustomAvatar(avatar) ? avatar : null;
    avatarRequest = null;
    $('#profile-avatar-file').value = '';
    $('#profile-avatar-upload').disabled = false;
    renderAvatarOptions(editorCustomAvatar ? 'custom' : avatar, editorCustomAvatar);
    editorOpener = opener || document.activeElement;
    openDialog($('#profile-editor-dialog'), editorOpener);
    $('#profile-name-input').focus();
  }

  async function submitProfileEditor(event) {
    event.preventDefault();
    if (editorSubmitting) return;
    const nameInput = $('#profile-name-input');
    const checked = validateName(nameInput.value);
    if (!checked.ok) {
      $('#profile-editor-error').textContent = profileErrorText(checked.reason);
      nameInput.focus();
      return;
    }
    if (avatarRequest) {
      $('#profile-editor-error').textContent = text.profiles.avatarErrors.processing;
      return;
    }
    const avatar = currentEditorAvatar();
    if (!avatar || !isAvatarValue(avatar)) {
      $('#profile-editor-error').textContent = text.profiles.errors.avatar;
      return;
    }
    const errorEl = $('#profile-editor-error');
    const saveButton = $('#profile-editor-save');
    if (editorTarget) {
      editorSubmitting = true;
      saveButton.disabled = true;
      const result = await ctx.state.profileSession.updateProfile(editorTarget.id, { name: checked.name, avatar });
      saveButton.disabled = false;
      editorSubmitting = false;
      if (!result.ok) {
        errorEl.textContent = profileErrorText(result.reason);
        return;
      }
      closeDialog($('#profile-editor-dialog'));
      if (ctx.state.profileSession.profile) activeProfile = { ...ctx.state.profileSession.profile };
      renderProfileChip();
      profilesStatus = text.profiles.editSaved;
      if (!$('#profiles-view').hidden) renderProfilesView();
      if (!$('#growth-view').hidden) ctx.views.overview?.render();
      return;
    }
    if (!ctx.state.profileSession?.canEditCatalog) {
      errorEl.textContent = text.profiles.errors.unavailable;
      return;
    }
    if (ctx.views.online?.isBusy()) {
      errorEl.textContent = text.profiles.leaveOnlineFirst;
      return;
    }
    if (!ctx.flushBusiness()) {
      errorEl.textContent = text.profiles.flushFailed;
      return;
    }
    editorSubmitting = true;
    saveButton.disabled = true;
    const result = await ctx.state.profileSession.createProfile({ name: checked.name, avatar });
    saveButton.disabled = false;
    editorSubmitting = false;
    if (!result.ok) {
      errorEl.textContent = profileErrorText(result.reason);
      return;
    }
    closeDialog($('#profile-editor-dialog'));
    openSwitchDialog($('#profile-chip'), '');
    await performSwitch(result.profile.id, { skipOnlineGuard: true, skipFlush: true });
  }

  function triggerRescue(dump = null) {
    const data =
      dump ||
      pendingRescue?.dump ||
      ctx.state.profileSession?.rescueDump() ||
      (ctx.state.rawStorage ? createRescueDump(ctx.state.rawStorage) : null);
    if (!data) return;
    const date = new Date().toISOString().slice(0, 10);
    downloadJson(`chess-kids-rescue-${date}.json`, data);
    if (pendingRescue && dump) {
      pendingRescue = null;
      renderProfilesView();
    }
    profilesStatus = text.profiles.rescueDone;
    if (!$('#profiles-view').hidden) renderProfilesView();
  }

  function describeDamaged(item) {
    if (!item) return '';
    if (item.type === 'lesson') return text.profiles.damagedItems.lesson(item.id);
    if (item.type === 'historyGame') return text.profiles.damagedItems.historyGame(item.index);
    return text.profiles.damagedItems[item.type] || '';
  }

  function describeImportEntry(entry) {
    if (!entry) return '';
    if (entry.type === 'lesson') return text.profiles.importEntries.lesson(entry.id);
    if (entry.type === 'historyGame') return text.profiles.importEntries.historyGame(entry.index);
    return text.profiles.importEntries[entry.type] || '';
  }

  function importFailureText(result) {
    const reason = text.profiles.importErrors[result.reason] || text.profiles.importErrors.invalid;
    const entry = describeImportEntry(result.entry);
    return entry ? `${reason}${text.profiles.importEntry(entry)}` : reason;
  }

  async function exportProfileById(id, op = {}) {
    const result = await ctx.state.profileSession.exportProfile(id);
    if (result.ok) {
      if (!(await validBackupAvatar(result.snapshot.profile.avatar))) {
        profilesStatus = text.profiles.invalidExportAvatar;
        renderProfilesView();
        return;
      }
      const date = result.snapshot.exportedAt.slice(0, 10);
      downloadJson(`chess-kids-${date}.json`, result.snapshot);
      profilesStatus = text.profiles.exportDone;
      renderProfilesView();
      return;
    }
    if (result.reason === 'occupied') {
      profilesStatus = text.profiles.exportOccupied;
      renderProfilesView();
      return;
    }
    if (result.reason === 'damaged') {
      pendingRescue = { dump: result.rescue };
      const items = result.damaged.map(describeDamaged).filter(Boolean).join('、');
      profilesStatus = `${text.profiles.exportDamagedTitle}${items}。${text.profiles.exportDamagedHint}`;
      renderProfilesView();
      return;
    }
    profilesStatus = text.profiles.exportFailed;
    renderProfilesView();
    void op;
  }

  function openDeleteDialog(profile, summary, opener) {
    deleteTarget = profile;
    $('#profile-delete-title').textContent = text.profiles.deleteTitle(profile.name);
    $('#profile-delete-summary').textContent = text.profiles.deleteSummary(summary.mastered, summary.historyCount);
    $('#profile-delete-warning').textContent = text.profiles.deleteWarning;
    $('#profile-delete-error').textContent = '';
    openDialog($('#profile-delete-dialog'), opener);
    $('#profile-delete-cancel').focus();
  }

  async function confirmDeleteProfile() {
    if (!deleteTarget) return;
    const button = $('#profile-delete-confirm');
    button.disabled = true;
    const result = await ctx.state.profileSession.deleteProfile(deleteTarget.id);
    button.disabled = false;
    if (!result.ok) {
      const message =
        result.reason === 'occupied'
          ? text.profiles.deleteOccupied
          : result.reason === 'locks-unsupported'
            ? text.profiles.deleteNoLockHint
            : result.reason === 'current'
              ? text.profiles.deleteCurrentHint
              : result.reason === 'last'
                ? text.profiles.deleteLastHint
                : text.profiles.deleteFailed;
      $('#profile-delete-error').textContent = message;
      return;
    }
    deleteTarget = null;
    closeDialog($('#profile-delete-dialog'));
    profilesStatus = result.fullyCleaned ? text.profiles.deleteDone : text.profiles.deletePending;
    renderProfilesView();
  }

  async function exportTargetProfile() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    closeDialog($('#profile-delete-dialog'));
    await exportProfileById(target.id);
  }

  function updateImportNameState() {
    if (!importPreview) return;
    const input = $('#profile-import-name');
    const checked = validateName(input.value);
    let message = '';
    if (!checked.ok) message = profileErrorText(checked.reason);
    else if (ctx.state.profileSession.profiles().some((profile) => nameKey(profile.name) === nameKey(checked.name))) {
      message = text.profiles.importConflict;
    }
    $('#profile-import-error').textContent = message;
    $('#profile-import-confirm').disabled = Boolean(message);
  }

  function openImportDialog(preview, opener) {
    importPreview = preview;
    importOpener = opener || $('#profiles-import');
    const previewBox = $('#profile-import-preview');
    const row = document.createElement('div');
    row.className = 'profile-manage-main';
    row.append(avatarNode(preview.avatar, 'profile-avatar-lg'), element('strong', '', preview.name));
    const meta = document.createElement('span');
    meta.textContent = text.profiles.importExportedAt(formatDateTime(preview.exportedAt));
    const counts = document.createElement('span');
    counts.textContent = `${text.profiles.importMastered(preview.mastered)} · ${text.profiles.importGames(preview.gameCount)} · ${preview.hasGame ? text.profiles.importHasGame : text.profiles.importNoGame}`;
    const privacy = document.createElement('span');
    privacy.textContent = text.profiles.importPrivacy;
    previewBox.replaceChildren(row, meta, counts, privacy);
    $('#profile-import-name').value = preview.name;
    updateImportNameState();
    if (preview.nameConflict) $('#profile-import-error').textContent = text.profiles.importConflict;
    openDialog($('#profile-import-dialog'), importOpener);
    $('#profile-import-name').focus();
    $('#profile-import-name').select();
  }

  // Backup images bypass the editor's canvas. Decode before preview or download.
  async function validBackupAvatar(avatar) {
    if (!isCustomAvatar(avatar)) return isAvatarValue(avatar);
    try {
      const image = await loadAvatarImage(avatar);
      await image.decode();
      return image.naturalWidth > 0 && image.naturalWidth === image.naturalHeight && image.naturalWidth <= 96;
    } catch {
      return false;
    }
  }

  async function onImportFileChosen(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const request = ++importRequest;
    const current = () =>
      request === importRequest && !$('#profiles-view').hidden && !ctx.state.switching && !ctx.state.frozen;
    if (file.size > MAX_BACKUP_BYTES) {
      profilesStatus = importFailureText({ reason: 'tooLarge', entry: { type: 'file' } });
      renderProfilesView();
      return;
    }
    let content;
    try {
      content = await file.text();
    } catch {
      if (!current()) return;
      profilesStatus = importFailureText({ reason: 'json', entry: { type: 'file' } });
      renderProfilesView();
      return;
    }
    if (!current()) return;
    const result = previewProfileImport(content, {
      catalog: ctx.state.profileSession.catalog,
      byteLength: file.size,
    });
    if (!result.ok) {
      profilesStatus = importFailureText(result);
      renderProfilesView();
      return;
    }
    const valid = await validBackupAvatar(result.preview.avatar);
    if (!current()) return;
    if (!valid) {
      profilesStatus = text.profiles.importErrors.avatar;
      renderProfilesView();
      return;
    }
    openImportDialog(result.preview, $('#profiles-import'));
  }

  async function confirmImportProfile() {
    if (!importPreview) return;
    const checked = validateName($('#profile-import-name').value);
    if (!checked.ok) {
      updateImportNameState();
      return;
    }
    const button = $('#profile-import-confirm');
    button.disabled = true;
    const result = await ctx.state.profileSession.importProfile(importPreview, { name: checked.name });
    if (!result.ok) {
      let message;
      if (result.reason === 'duplicate') message = text.profiles.importConflict;
      else if (result.reason === 'full') message = text.profiles.importFull;
      else if (result.reason === 'conflict') message = text.profiles.switchConflict;
      else if (result.reason === 'pending') message = text.profiles.importPending;
      else if (result.reason === 'uncertain') message = text.profiles.importUncertain;
      else if (result.detail) message = importFailureText(result.detail);
      else if (['empty', 'length', 'characters', 'avatar'].includes(result.reason))
        message = profileErrorText(result.reason);
      else message = text.profiles.importFailed;
      $('#profile-import-error').textContent = message;
      if (result.reason !== 'pending' && result.reason !== 'uncertain') button.disabled = false;
      return;
    }
    button.disabled = false;
    importPreview = null;
    closeDialog($('#profile-import-dialog'));
    profilesStatus = text.profiles.importSuccess(result.profile.name);
    renderProfilesView();
  }

  function renderProfilesView() {
    const notice = $('#profiles-notice');
    const list = $('#profiles-list');
    const temporary = profileInfo?.state === 'temporary';
    const lostCatalog = ctx.state.frozen && ctx.state.profileSession?.bindingLost === 'catalog';
    const notices = [];
    if (temporary) notices.push(temporaryMessage());
    if (lostCatalog) notices.push(text.profiles.bindingLost.catalog);
    if (profileWarnings.includes('single-page')) notices.push(text.profiles.temporary.singlePage);
    if (profileWarnings.includes('pending-cleanup')) notices.push(text.profiles.temporary.pendingCleanup);
    if (profileWarnings.includes('unwritable')) notices.push(text.profiles.temporary.unwritable);
    if (ctx.state.frozen && !lostCatalog) notices.push(profilesStatus || text.profiles.temporary.frozen);
    notice.hidden = !notices.length;
    notice.textContent = notices.join(' ');
    const canEdit = Boolean(ctx.state.profileSession?.canEditCatalog && !ctx.state.frozen);
    $('#profiles-add').hidden = !canEdit;
    $('#profiles-import').hidden = !canEdit;
    $('#profiles-rescue').hidden = !(profileInfo?.rescueAvailable || ctx.state.frozen || pendingRescue);
    $('#profiles-status').textContent = profilesStatus;
    if (temporary || !ctx.state.profileSession?.catalog) {
      list.replaceChildren();
      return;
    }
    const profiles = ctx.state.profileSession.profiles();
    const activeId = activeProfile?.id;
    const locks = ctx.state.profileSession.locksAvailable;
    list.replaceChildren(
      ...profiles.map((profile) => {
        const summary = profileSummary(ctx.state.rawStorage, profile.id);
        const li = document.createElement('li');
        li.className = 'profile-manage-item';
        const main = document.createElement('div');
        main.className = 'profile-manage-main';
        main.append(avatarNode(profile.avatar, 'profile-avatar-lg'));
        const textWrap = document.createElement('div');
        textWrap.className = 'profile-manage-text';
        textWrap.append(element('strong', '', profile.name));
        const bits = [text.profiles.masteredCount(summary.mastered), text.profiles.historyCount(summary.historyCount)];
        if (summary.hasGame) bits.push(text.profiles.hasGameBadge);
        textWrap.append(element('small', '', bits.join(' · ')));
        const badges = document.createElement('span');
        badges.className = 'profile-badge';
        if (profile.id === activeId) {
          const icon = createIconSvg('check');
          if (icon) badges.append(icon);
          badges.append(document.createTextNode(text.profiles.current));
        }
        main.append(textWrap, badges);
        if (summary.damaged) {
          main.append(element('span', 'profile-badge profile-badge-warn', text.profiles.damagedBadge));
        }
        li.append(main);
        const actions = document.createElement('div');
        actions.className = 'profile-manage-actions';
        const editBtn = buttonNode('secondary', text.profiles.editButton);
        editBtn.disabled = !canEdit;
        editBtn.addEventListener('click', () => openProfileEditor(profile, editBtn));
        const exportBtn = buttonNode('secondary', text.profiles.exportButton);
        exportBtn.addEventListener('click', () => exportProfileById(profile.id));
        const deleteBtn = buttonNode('secondary', text.profiles.deleteButton);
        const isCurrent = profile.id === activeId;
        const isLast = profiles.length <= 1;
        const disableReason = isCurrent
          ? text.profiles.deleteCurrentHint
          : isLast
            ? text.profiles.deleteLastHint
            : !locks
              ? text.profiles.deleteNoLockHint
              : '';
        deleteBtn.disabled = Boolean(disableReason) || ctx.state.frozen || !ctx.state.profileSession.canEditCatalog;
        const noteId = `delete-note-${profile.id}`;
        if (disableReason) deleteBtn.setAttribute('aria-describedby', noteId);
        deleteBtn.addEventListener('click', () => openDeleteDialog(profile, summary, deleteBtn));
        actions.append(editBtn, exportBtn, deleteBtn);
        li.append(actions);
        if (disableReason) {
          const note = element('p', 'profile-delete-note', disableReason);
          note.id = noteId;
          li.append(note);
        }
        return li;
      }),
    );
  }

  function handleCatalogChange() {
    if (ctx.state.profileSession?.mode === 'bound' && ctx.state.profileSession.profile) {
      activeProfile = { ...ctx.state.profileSession.profile };
      renderProfileChip();
    }
    if (gateInfo && ctx.state.profileSession?.catalog) {
      gateInfo = { ...gateInfo, catalog: ctx.state.profileSession.catalog };
      renderGate(gateInfo);
    }
    if ($('#profile-dialog').open) renderSwitchDialog(switchNoticeMessage);
    if (!$('#profiles-view').hidden) renderProfilesView();
  }

  function handleBindingLost(reason) {
    ctx.state.frozen = true;
    ctx.state.switching = false;
    document.body.classList.remove('profile-switching');
    document.querySelector('main').inert = true;
    document.querySelector('.main-nav').inert = true;
    ctx.pauseTransient();
    profilesStatus = text.profiles.bindingLost[reason] || text.profiles.temporary.frozen;
    renderProfileBanner();
    if (!$('#profiles-view').hidden) renderProfilesView();
    if (gateInfo) return;
    renderSwitchDialog(profilesStatus);
    openDialog($('#profile-dialog'), $('#profile-chip'));
  }

  function bindProfileEvents() {
    const dialogs = ['#profile-dialog', '#profile-editor-dialog', '#profile-import-dialog', '#profile-delete-dialog'];
    for (const selector of dialogs) bindDialogClose($(selector));

    $('#profile-chip').addEventListener('click', () => {
      if (ctx.state.switching) return;
      openSwitchDialog($('#profile-chip'), ctx.state.frozen ? profilesStatus || text.profiles.temporary.frozen : '');
    });
    $('#profile-dialog-close').addEventListener('click', () => closeDialog($('#profile-dialog')));
    $('#profile-dialog-cancel').addEventListener('click', () => closeDialog($('#profile-dialog')));
    $('#profile-dialog-add').addEventListener('click', () => {
      closeDialog($('#profile-dialog'));
      openProfileEditor(null, $('#profile-chip'));
    });
    $('#profile-dialog-manage').addEventListener('click', (event) => {
      event.preventDefault();
      closeDialog($('#profile-dialog'));
      window.location.hash = 'profiles';
    });
    $('#profile-dialog-rescue').addEventListener('click', () => triggerRescue());
    $('#profile-banner-rescue').addEventListener('click', () => triggerRescue());
    $('#profile-editor-form').addEventListener('submit', submitProfileEditor);
    $('#profile-avatar-upload').addEventListener('click', () => {
      if (avatarRequest || editorSubmitting) return;
      $('#profile-avatar-file').click();
    });
    $('#profile-avatar-file').addEventListener('change', (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) processAvatarFile(file);
    });
    $('#profile-editor-cancel').addEventListener('click', () => {
      closeDialog($('#profile-editor-dialog'));
    });
    $('#profile-editor-dialog').addEventListener('close', () => {
      if (!$('#profile-editor-dialog').open) {
        avatarRequest = null;
        editorTarget = null;
      }
    });
    $('#profile-import-cancel').addEventListener('click', () => closeDialog($('#profile-import-dialog')));
    $('#profile-import-dialog').addEventListener('close', () => {
      if (!$('#profile-import-dialog').open) importPreview = null;
    });
    $('#profile-import-name').addEventListener('input', updateImportNameState);
    $('#profile-import-confirm').addEventListener('click', confirmImportProfile);
    $('#profile-delete-cancel').addEventListener('click', () => closeDialog($('#profile-delete-dialog')));
    $('#profile-delete-confirm').addEventListener('click', confirmDeleteProfile);
    $('#profile-delete-export').addEventListener('click', exportTargetProfile);
    $('#profile-delete-dialog').addEventListener('close', () => {
      if (!$('#profile-delete-dialog').open) deleteTarget = null;
    });
    $('#profiles-add').addEventListener('click', () => {
      if (!ctx.state.profileSession?.canEditCatalog || ctx.state.frozen) return;
      openProfileEditor(null, $('#profiles-add'));
    });
    $('#profiles-import').addEventListener('click', () => {
      if (!ctx.state.profileSession?.canEditCatalog || ctx.state.frozen) return;
      $('#profiles-import-file').click();
    });
    $('#profiles-import-file').addEventListener('change', onImportFileChosen);
    $('#profiles-rescue').addEventListener('click', () => triggerRescue());
  }

  function bindGlobalProfileWatchers() {
    window.addEventListener('storage', (event) => {
      if (!ctx.state.profileSession) return;
      if (event.key !== null && event.key !== PROFILES_KEY && !String(event.key).startsWith(PROFILE_DATA_PREFIX)) {
        return;
      }
      ctx.state.profileSession
        .refreshCatalog()
        .then((result) => {
          if (result.status === 'lost') return;
          if (gateInfo && result.status === 'ok' && ctx.state.profileSession.catalog) {
            gateInfo = { ...gateInfo, catalog: ctx.state.profileSession.catalog };
            renderGate(gateInfo);
          }
        })
        .catch(() => {});
    });
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) {
        window.location.reload();
        return;
      }
      if (ctx.state.profileSession && !ctx.state.frozen) ctx.state.profileSession.recheckBinding().catch(() => {});
    });
  }

  function noteSessionStart(info) {
    profileInfo = info;
    profileWarnings = info.warnings || [];
    activeProfile = info.profile ? { ...info.profile } : null;
  }

  return {
    fillProfileText,
    bindProfileEvents,
    bindGlobalProfileWatchers,
    renderProfileChip,
    renderProfileBanner,
    renderGate,
    renderProfilesView,
    renderSwitchDialog,
    openSwitchDialog,
    performSwitch,
    handleCatalogChange,
    handleBindingLost,
    noteSessionStart,
    fillAvatar,
    getActiveProfile: () => (activeProfile ? { ...activeProfile } : null),
    canEditProfiles: () => Boolean(ctx.state.profileSession?.canEditCatalog && !ctx.state.frozen),
    openCurrentEditor: (opener = null) => {
      if (!activeProfile || !ctx.state.profileSession?.canEditCatalog || ctx.state.frozen) return;
      openProfileEditor(activeProfile, opener);
    },
  };
}
