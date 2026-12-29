import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeQr } from '../src/qr.js';

// Independent ISO/IEC 18004 Level-L Byte-mode decoder to mathematically verify
// that every generated QR matrix decodes back to the exact input string with
// zero Reed-Solomon syndrome errors across Versions 1–10.
const SPECS = [
  null,
  { v: 1, data: 19, ec: 7, g1: [1, 19], g2: [0, 0], align: [] },
  { v: 2, data: 34, ec: 10, g1: [1, 34], g2: [0, 0], align: [6, 18] },
  { v: 3, data: 55, ec: 15, g1: [1, 55], g2: [0, 0], align: [6, 22] },
  { v: 4, data: 80, ec: 20, g1: [1, 80], g2: [0, 0], align: [6, 26] },
  { v: 5, data: 108, ec: 26, g1: [1, 108], g2: [0, 0], align: [6, 30] },
  { v: 6, data: 136, ec: 18, g1: [2, 68], g2: [0, 0], align: [6, 34] },
  { v: 7, data: 156, ec: 20, g1: [2, 78], g2: [0, 0], align: [6, 22, 38] },
  { v: 8, data: 194, ec: 24, g1: [2, 97], g2: [0, 0], align: [6, 24, 42] },
  { v: 9, data: 232, ec: 30, g1: [2, 116], g2: [0, 0], align: [6, 26, 46] },
  { v: 10, data: 274, ec: 18, g1: [2, 68], g2: [2, 69], align: [6, 28, 50] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]);

const MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function decodeQr(encoded) {
  const { version, size, modules } = encoded;
  const spec = SPECS[version];
  assert.ok(spec, `unexpected version ${version}`);
  assert.equal(size, version * 4 + 17);

  // Verify dark module & timing patterns
  assert.equal(modules[size - 8][8], true);
  for (let i = 8; i < size - 8; i++) {
    assert.equal(modules[6][i], i % 2 === 0, `horizontal timing at ${i}`);
    assert.equal(modules[i][6], i % 2 === 0, `vertical timing at ${i}`);
  }

  // Read both copies of format info and ensure they match
  const firstCoords = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  const secondCoords = [
    [size - 1, 8],
    [size - 2, 8],
    [size - 3, 8],
    [size - 4, 8],
    [size - 5, 8],
    [size - 6, 8],
    [size - 7, 8],
    [8, size - 8],
    [8, size - 7],
    [8, size - 6],
    [8, size - 5],
    [8, size - 4],
    [8, size - 3],
    [8, size - 2],
    [8, size - 1],
  ];
  let fmt1 = 0;
  let fmt2 = 0;
  for (let i = 0; i < 15; i++) {
    fmt1 = (fmt1 << 1) | (modules[firstCoords[i][0]][firstCoords[i][1]] ? 1 : 0);
    fmt2 = (fmt2 << 1) | (modules[secondCoords[i][0]][secondCoords[i][1]] ? 1 : 0);
  }
  assert.equal(fmt1, fmt2, 'two format info copies must be identical');
  const unmaskedFmt = fmt1 ^ 0x5412;
  const ecBits = (unmaskedFmt >>> 13) & 0b11;
  const mask = (unmaskedFmt >>> 10) & 0b111;
  assert.equal(ecBits, 0b01, 'EC level must be L (01)');
  assert.equal(mask, encoded.mask);

  // Build function-module mask to read data codewords
  const func = Array.from({ length: size }, () => new Uint8Array(size));
  const markBox = (r0, c0, r1, c1) => {
    for (let r = Math.max(0, r0); r <= Math.min(size - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(size - 1, c1); c++) func[r][c] = 1;
    }
  };
  markBox(0, 0, 8, 8);
  markBox(0, size - 8, 8, size - 1);
  markBox(size - 8, 0, size - 1, 8);
  for (const rCenter of spec.align) {
    for (const cCenter of spec.align) {
      if (func[rCenter][cCenter]) continue;
      markBox(rCenter - 2, cCenter - 2, rCenter + 2, cCenter + 2);
    }
  }
  for (let i = 0; i < size; i++) {
    func[6][i] = 1;
    func[i][6] = 1;
  }
  if (version >= 7) {
    markBox(0, size - 11, 5, size - 9);
    markBox(size - 11, 0, size - 9, 5);
  }

  // Extract raw stream bits
  const bits = [];
  const maskFn = MASK_FNS[mask];
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (func[row][c]) continue;
        const bit = (modules[row][c] ? 1 : 0) ^ (maskFn(row, c) ? 1 : 0);
        bits.push(bit);
      }
    }
    upward = !upward;
  }

  const totalCodewords = spec.data + (spec.g1[0] + spec.g2[0]) * spec.ec;
  const codewords = [];
  for (let i = 0; i < totalCodewords; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b];
    codewords.push(byte);
  }

  // De-interleave blocks & verify Reed-Solomon syndromes === 0 for every block
  const blockLengths = [
    ...Array.from({ length: spec.g1[0] }, () => spec.g1[1]),
    ...Array.from({ length: spec.g2[0] }, () => spec.g2[1]),
  ];
  const dataBlocks = blockLengths.map(() => []);
  const ecBlocks = blockLengths.map(() => []);
  const maxData = Math.max(...blockLengths);
  let cursor = 0;
  for (let i = 0; i < maxData; i++) {
    for (let b = 0; b < blockLengths.length; b++) {
      if (i < blockLengths[b]) dataBlocks[b].push(codewords[cursor++]);
    }
  }
  for (let i = 0; i < spec.ec; i++) {
    for (let b = 0; b < blockLengths.length; b++) {
      ecBlocks[b].push(codewords[cursor++]);
    }
  }

  for (let b = 0; b < blockLengths.length; b++) {
    const full = [...dataBlocks[b], ...ecBlocks[b]];
    // Evaluate polynomial at alpha^0 .. alpha^(ec-1); every syndrome must be 0.
    for (let root = 0; root < spec.ec; root++) {
      let acc = 0;
      const alpha = GF_EXP[root];
      for (const cw of full) acc = gfMul(acc, alpha) ^ cw;
      assert.equal(acc, 0, `RS syndrome failed for V${version} block ${b} root ${root}`);
    }
  }

  // Decode byte-mode payload from concatenated data blocks
  const dataBytes = dataBlocks.flat();
  const dataBits = [];
  for (const byte of dataBytes) {
    for (let i = 7; i >= 0; i--) dataBits.push((byte >>> i) & 1);
  }
  let pos = 0;
  const readBits = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | dataBits[pos++];
    return v;
  };
  assert.equal(readBits(4), 0b0100, 'mode must be Byte (0100)');
  const len = readBits(version <= 9 ? 8 : 16);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = readBits(8);
  return new TextDecoder().decode(out);
}

test('QR 编码器覆盖 V1–V10、纠错校验零余数并能完整还原邀请链接', () => {
  const samples = [
    'http://a.cn/#r=K7',
    'http://192.168.1.5:8000/#online?room=K7M2QX&mode=family',
    'https://example.github.io/chess-kids/#online?room=K7M2QX&mode=family&server=wss%3A%2F%2Frelay.example.com',
    'https://very-long-family-domain.example.org/apps/chess-kids/index.html#online?room=ABCDEF&mode=family&server=wss%3A%2F%2Fchess-relay-prod.fly.dev%3A443',
    'A'.repeat(145), // V7 (version info blocks)
    'B'.repeat(185), // V8
    'C'.repeat(220), // V9
    'D'.repeat(260), // V10 (16-bit byte length + 2 groups)
  ];

  const seenVersions = new Set();
  for (const sample of samples) {
    const encoded = encodeQr(sample);
    assert.ok(encoded, `failed to encode length ${sample.length}`);
    seenVersions.add(encoded.version);
    const decoded = decodeQr(encoded);
    assert.equal(decoded, sample);
  }
  assert.ok(seenVersions.has(1), 'should exercise V1');
  assert.ok(seenVersions.has(7), 'should exercise V7 with version info');
  assert.ok(seenVersions.has(10), 'should exercise V10 with 16-bit length & 2 groups');
});

test('空串与超长输入安全返回 null', () => {
  assert.equal(encodeQr(''), null);
  assert.equal(encodeQr(null), null);
  assert.equal(encodeQr('X'.repeat(400)), null);
});
