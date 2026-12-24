import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SVG_NS,
  PIECE_TYPES,
  ICON_NAMES,
  BADGE_MATERIALS,
  createPieceDefsSvg,
  ensurePieceDefs,
  createPieceSvg,
  createIconSvg,
  createBadgeSvg,
  createCodexDiagramSvg,
} from '../src/pieces-svg.js';

function createFakeDocument() {
  const byId = new Map();
  class FakeElement {
    constructor(ns, tag) {
      this.namespaceURI = ns;
      this.tagName = tag;
      this.attributes = new Map();
      this.children = [];
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name === 'id') byId.set(String(value), this);
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    append(...nodes) {
      this.children.push(...nodes);
    }
    prepend(...nodes) {
      this.children.unshift(...nodes);
    }
    findAll(predicate, acc = []) {
      if (predicate(this)) acc.push(this);
      for (const child of this.children) {
        if (child instanceof FakeElement) child.findAll(predicate, acc);
      }
      return acc;
    }
  }
  const body = new FakeElement(null, 'body');
  return {
    body,
    createElementNS(ns, tag) {
      return new FakeElement(ns, tag);
    },
    getElementById(id) {
      return byId.get(id) ?? null;
    },
  };
}

test('createPieceDefsSvg defines gradients, base, and all 6 Staunton symbols', () => {
  const doc = createFakeDocument();
  const defsSvg = createPieceDefsSvg(doc);
  assert.equal(defsSvg.namespaceURI, SVG_NS);
  assert.equal(defsSvg.getAttribute('id'), 'chess-piece-defs');
  assert.equal(defsSvg.getAttribute('aria-hidden'), 'true');

  const ids = new Set(defsSvg.findAll((el) => el.getAttribute('id')).map((el) => el.getAttribute('id')));
  for (const id of ['g-day-ivory', 'g-day-onyx', 'g-day-brass', 'piece-base']) {
    assert.ok(ids.has(id), `missing definition ${id}`);
  }
  for (const type of PIECE_TYPES) {
    assert.ok(ids.has(`piece-${type}`), `missing piece symbol piece-${type}`);
  }
});

test('ensurePieceDefs injects definitions once per document', () => {
  const doc = createFakeDocument();
  const first = ensurePieceDefs(doc.body, doc);
  const second = ensurePieceDefs(doc.body, doc);
  assert.equal(first, second);
  assert.equal(doc.body.children.length, 1);
});

test('createPieceSvg renders valid SVG <use> elements for all types and tones, and rejects unknown types', () => {
  const doc = createFakeDocument();
  for (const type of PIECE_TYPES) {
    for (const tone of ['w', 'b', 'brass', 'emerald']) {
      const svg = createPieceSvg(type, tone, { className: 'extra', doc });
      assert.ok(svg, `expected SVG for ${type}/${tone}`);
      assert.equal(svg.namespaceURI, SVG_NS);
      assert.equal(svg.getAttribute('aria-hidden'), 'true');
      assert.equal(svg.getAttribute('viewBox'), '0 0 45 45');
      assert.equal(svg.getAttribute('class'), `piece-svg piece-svg-${tone} extra`);
      const use = svg.children.find((child) => child.tagName === 'use');
      assert.ok(use);
      assert.equal(use.getAttribute('href'), `#piece-${type}`);
    }
  }
  assert.equal(createPieceSvg('x', 'w', { doc }), null);
  assert.equal(createPieceSvg('', 'w', { doc }), null);
});

test('createIconSvg builds every declared icon and returns null for unknown names', () => {
  const doc = createFakeDocument();
  assert.ok(ICON_NAMES.includes('sun'), 'missing sun icon');
  assert.ok(ICON_NAMES.includes('moon'), 'missing moon icon');
  for (const name of ICON_NAMES) {
    const icon = createIconSvg(name, { className: 'btn-ico', doc });
    assert.ok(icon, `expected icon for ${name}`);
    assert.equal(icon.namespaceURI, SVG_NS);
    assert.equal(icon.getAttribute('aria-hidden'), 'true');
    assert.equal(icon.getAttribute('viewBox'), '0 0 20 20');
    assert.equal(icon.getAttribute('class'), `ui-icon ui-icon-${name} btn-ico`);
    assert.ok(icon.children.length >= 1);
  }
  assert.equal(createIconSvg('nonexistent', { doc }), null);
});

test('createBadgeSvg builds all 12 sculpted brass/enamel/wax medallions in earned and locked states', () => {
  const doc = createFakeDocument();
  const badgeIds = Object.keys(BADGE_MATERIALS);
  assert.equal(badgeIds.length, 12);
  for (const id of badgeIds) {
    const earned = createBadgeSvg(id, 'crown', { earned: true, doc });
    const locked = createBadgeSvg(id, 'piece:q', { earned: false, doc });
    assert.equal(earned.namespaceURI, SVG_NS);
    assert.equal(earned.getAttribute('viewBox'), '0 0 64 64');
    assert.ok(earned.getAttribute('class').includes('is-earned'));
    assert.ok(locked.getAttribute('class').includes('is-locked'));
    assert.ok(earned.children.length >= 3);
  }
});

test('createCodexDiagramSvg builds a 5x5 movement diagram for all 6 chess pieces', () => {
  const doc = createFakeDocument();
  for (const type of PIECE_TYPES) {
    const svg = createCodexDiagramSvg(type, { doc });
    assert.ok(svg, `expected codex diagram for ${type}`);
    assert.equal(svg.namespaceURI, SVG_NS);
    assert.equal(svg.getAttribute('viewBox'), '0 0 100 100');
    const squares = svg.findAll((el) => el.tagName === 'rect' && /codex-sq-/.test(el.getAttribute('class') || ''));
    assert.equal(squares.length, 25, `expected 25 squares for ${type}`);
    const use = svg.findAll((el) => el.tagName === 'use' && el.getAttribute('href') === `#piece-${type}`);
    assert.equal(use.length, 1, `expected piece symbol for ${type}`);
  }
  assert.equal(createCodexDiagramSvg('x', { doc }), null);
});
