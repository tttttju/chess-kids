// Shared DOM helpers for the ui/ view modules. No chess rules or game state.
import { text } from '../text.js?v=editorial-v4';
import { createIconSvg } from '../pieces-svg.js';

export const $ = (selector) => document.querySelector(selector);

export function element(tag, className, content) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

export function setButtonContent(button, iconName, label) {
  if (!button) return;
  const icon = createIconSvg(iconName);
  button.replaceChildren(...(icon ? [icon, document.createTextNode(label)] : [document.createTextNode(label)]));
}

export function openDialog(dialog, opener) {
  if (!dialog) return;
  dialog._opener = opener || document.activeElement;
  if (!dialog.open) dialog.showModal();
}

export function closeDialog(dialog) {
  if (dialog?.open) dialog.close();
}

export function bindDialogClose(dialog) {
  dialog.addEventListener('close', () => {
    const opener = dialog._opener;
    dialog._opener = null;
    queueMicrotask(() => {
      if (!document.querySelector('dialog[open]') && opener?.isConnected) opener.focus({ preventScroll: true });
    });
  });
}

export function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

let stopSpeakingHandler = () => {};

export function setStopSpeakingHandler(handler) {
  stopSpeakingHandler = typeof handler === 'function' ? handler : () => {};
}

export function stopSpeaking() {
  stopSpeakingHandler();
}

export function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function fillHighlights(container, list, highlights) {
  container.hidden = !highlights.length;
  list.replaceChildren(
    ...highlights.map((item) => {
      const label = text.practice.highlights.kinds[item.kind];
      return element('li', '', label ? label(item.count) : '');
    }),
  );
}

export function historyResult(record) {
  const { result } = record;
  if (result.reason === 'early') return text.practice.history.results.early;
  if (result.winner === null) return text.practice.history.results.draw;
  return result.winner === record.settings.side
    ? text.practice.history.results.win
    : text.practice.history.results.lose;
}

export function historyDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN');
}
