import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeBoardEffects, diffBoardMotion } from '../src/ui/board-view.js';

function snap(entries) {
  const map = new Map();
  for (const [square, code] of Object.entries(entries)) {
    map.set(square, { color: code[0], type: code[1] });
  }
  return map;
}

test('普通走子与吃子识别单步滑动和吃子格', () => {
  const a = snap({ e2: 'wp', e7: 'bp' });
  const b = snap({ e4: 'wp', e7: 'bp' });
  assert.deepEqual(diffBoardMotion(a, b), {
    slides: [{ from: 'e2', to: 'e4', delay: 0 }],
    capture: null,
    capturedPiece: null,
  });

  const c = snap({ d4: 'wr', d7: 'bp' });
  const d = snap({ d7: 'wr' });
  assert.deepEqual(diffBoardMotion(c, d), {
    slides: [{ from: 'd4', to: 'd7', delay: 0 }],
    capture: 'd7',
    capturedPiece: { color: 'b', type: 'p' },
  });
});

test('兵升变、吃过路兵、王车易位和演练关双步回应均能识别动效', () => {
  assert.deepEqual(diffBoardMotion(snap({ a7: 'wp', b8: 'br' }), snap({ b8: 'wq' })), {
    slides: [{ from: 'a7', to: 'b8', delay: 0 }],
    capture: 'b8',
    capturedPiece: { color: 'b', type: 'r' },
  });

  assert.deepEqual(diffBoardMotion(snap({ e5: 'wp', d5: 'bp' }), snap({ d6: 'wp' })), {
    slides: [{ from: 'e5', to: 'd6', delay: 0 }],
    capture: 'd6',
    capturedPiece: { color: 'b', type: 'p' },
  });

  assert.deepEqual(diffBoardMotion(snap({ e1: 'wk', h1: 'wr' }), snap({ g1: 'wk', f1: 'wr' })), {
    slides: [
      { from: 'e1', to: 'g1', delay: 0 },
      { from: 'h1', to: 'f1', delay: 0 },
    ],
    capture: null,
    capturedPiece: null,
  });

  assert.deepEqual(diffBoardMotion(snap({ e2: 'wp', d7: 'bp' }), snap({ e4: 'wp', d5: 'bp' })), {
    slides: [
      { from: 'e2', to: 'e4', delay: 0 },
      { from: 'd7', to: 'd5', delay: 70 },
    ],
    capture: null,
    capturedPiece: null,
  });
});

test('重开或多步跳变不产生错乱滑动', () => {
  const initial = snap({ a1: 'wr', b1: 'wn', e1: 'wk' });
  const reset = snap({ a8: 'br', b8: 'bn', e8: 'bk' });
  assert.deepEqual(diffBoardMotion(initial, reset), { slides: [], capture: null, capturedPiece: null });
  assert.deepEqual(diffBoardMotion(null, initial), { slides: [], capture: null, capturedPiece: null });
});

test('describeBoardEffects 区分马跳、升变、吃过路兵被吃格、易位与将军格', () => {
  // Knight jump
  const knightFx = describeBoardEffects(snap({ g1: 'wn', e8: 'bk' }), snap({ f3: 'wn', e8: 'bk' }), {
    inCheck: false,
    turn: 'b',
  });
  assert.equal(knightFx.slides.length, 1);
  assert.equal(knightFx.slides[0].kind, 'knight');
  assert.equal(knightFx.castling, false);
  assert.equal(knightFx.promotion, null);
  assert.equal(knightFx.checkSquare, null);

  // En passant: victim disappears from d5 while pawn lands on d6
  const epFx = describeBoardEffects(snap({ e5: 'wp', d5: 'bp' }), snap({ d6: 'wp' }));
  assert.equal(epFx.slides[0].kind, 'capture');
  assert.equal(epFx.capture, 'd6');
  assert.equal(epFx.captureOrigin, 'd5');
  assert.deepEqual(epFx.capturedPiece, { color: 'b', type: 'p' });

  // Promotion with capture and check
  const promoFx = describeBoardEffects(snap({ a7: 'wp', b8: 'br', e8: 'bk' }), snap({ b8: 'wq', e8: 'bk' }), {
    inCheck: true,
    turn: 'b',
  });
  assert.equal(promoFx.slides[0].kind, 'promote');
  assert.equal(promoFx.capture, 'b8');
  assert.deepEqual(promoFx.promotion, {
    square: 'b8',
    fromPiece: { color: 'w', type: 'p' },
    toPiece: { color: 'w', type: 'q' },
  });
  assert.equal(promoFx.checkSquare, 'e8');

  // Castling
  const castleFx = describeBoardEffects(
    snap({ e1: 'wk', h1: 'wr', e8: 'bk' }),
    snap({ g1: 'wk', f1: 'wr', e8: 'bk' }),
    {
      inCheck: false,
      turn: 'b',
    },
  );
  assert.equal(castleFx.castling, true);
  assert.equal(castleFx.slides.length, 2);
  assert.ok(castleFx.slides.every((s) => s.kind === 'castle'));

  // Reset / unrelated jump does not fire check shockwave
  const resetFx = describeBoardEffects(snap({ a1: 'wr', e8: 'bk' }), snap({ a8: 'br', e1: 'wk' }), {
    inCheck: true,
    turn: 'w',
  });
  assert.equal(resetFx.slides.length, 0);
  assert.equal(resetFx.checkSquare, null);
});
