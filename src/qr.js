// Zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, EC Level L,
// Versions 1–10, up to 271 UTF-8 bytes) for face-to-face invite link scanning.
// Pure data & SVG string/matrix output; no DOM dependency required for encodeQr.

// Version tables for Error Correction Level L (ISO/IEC 18004 Table 9).
// Format: [version, dataCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCenters]
const VERSION_SPECS = [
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

// GF(256) tables with primitive polynomial 0x11D (x^8 + x^4 + x^3 + x^2 + 1).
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

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let i = 0; i < ecCount; i++) {
        rem[i] ^= gfMul(gen[i + 1], factor);
      }
    }
  }
  return rem;
}

function selectSpec(byteLength) {
  for (let v = 1; v < VERSION_SPECS.length; v++) {
    const spec = VERSION_SPECS[v];
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    if (headerBits + byteLength * 8 <= spec.data * 8) return spec;
  }
  return null;
}

function encodeDataCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (value, count) => {
    for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  // Byte mode indicator (0100) + length indicator
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.v <= 9 ? 8 : 16);
  for (const byte of bytes) pushBits(byte, 8);

  const maxBits = spec.data * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(spec.data);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i + b];
    codewords[idx++] = byte;
  }
  const pads = [0xec, 0x11];
  for (let p = 0; idx < spec.data; idx++, p ^= 1) codewords[idx] = pads[p];
  return codewords;
}

function buildFinalBytes(dataCodewords, spec) {
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, len] of [spec.g1, spec.g2]) {
    for (let i = 0; i < count; i++) {
      const slice = dataCodewords.subarray(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ec));
    }
  }
  const out = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) out.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ec; i++) {
    for (const block of ecBlocks) out.push(block[i]);
  }
  return out;
}

function bchFormatBits(mask) {
  // EC level L = 01 (binary) -> 5-bit data = (0b01 << 3) | mask
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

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

function createGrid(size) {
  return Array.from({ length: size }, () => new Uint8Array(size));
}

function placeFunctionPatterns(spec) {
  const size = spec.v * 4 + 17;
  const grid = createGrid(size);
  const func = createGrid(size);

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    grid[r][c] = dark ? 1 : 0;
    func[r][c] = 1;
  };

  // Finder patterns + 1-module white separator
  const placeFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (onBorder || inCore));
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Alignment patterns (skip corners overlapping finder patterns)
  for (const rCenter of spec.align) {
    for (const cCenter of spec.align) {
      if (func[rCenter][cCenter]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(rCenter + dr, cCenter + dc, dist !== 1);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (!func[6][i]) setFunc(6, i, i % 2 === 0);
    if (!func[i][6]) setFunc(i, 6, i % 2 === 0);
  }

  // Dark module & reserve format info areas
  setFunc(size - 8, 8, true);
  for (let i = 0; i <= 8; i++) {
    if (!func[8][i]) func[8][i] = 1;
    if (!func[i][8]) func[i][8] = 1;
  }
  for (let i = size - 8; i < size; i++) {
    func[8][i] = 1;
    func[i][8] = 1;
  }

  // Version info (versions 7+)
  if (spec.v >= 7) {
    const vBits = bchVersionBits(spec.v);
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >>> i) & 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFunc(r, c, Boolean(bit));
      setFunc(c, r, Boolean(bit));
    }
  }

  return { size, grid, func };
}

function writeFormatInfo(grid, size, mask) {
  const bits = bchFormatBits(mask);
  // Bit 14 is MSB placed at (8,0) / (size-1, 8); bit 0 is LSB placed at (0,8) / (8, size-1).
  const first = [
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
  const second = [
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
  for (let i = 0; i < 15; i++) {
    const bit = (bits >>> (14 - i)) & 1;
    const [r1, c1] = first[i];
    const [r2, c2] = second[i];
    grid[r1][c1] = bit;
    grid[r2][c2] = bit;
  }
}

function placeDataBits(baseGrid, func, size, bytes, mask) {
  const grid = baseGrid.map((row) => Uint8Array.from(row));
  const maskFn = MASK_FNS[mask];
  let byteIndex = 0;
  let bitOffset = 7;
  let upward = true;

  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (func[row][c]) continue;
        let bit = 0;
        if (byteIndex < bytes.length) {
          bit = (bytes[byteIndex] >>> bitOffset) & 1;
          bitOffset--;
          if (bitOffset < 0) {
            bitOffset = 7;
            byteIndex++;
          }
        }
        grid[row][c] = maskFn(row, c) ? bit ^ 1 : bit;
      }
    }
    upward = !upward;
  }
  writeFormatInfo(grid, size, mask);
  return grid;
}

function penaltyScore(grid, size) {
  let score = 0;
  // Rule 1: runs of 5+ same-color modules in rows & columns
  for (let r = 0; r < size; r++) {
    let runRow = 1;
    let runCol = 1;
    for (let i = 1; i < size; i++) {
      if (grid[r][i] === grid[r][i - 1]) runRow++;
      else {
        if (runRow >= 5) score += runRow - 2;
        runRow = 1;
      }
      if (grid[i][r] === grid[i - 1][r]) runCol++;
      else {
        if (runCol >= 5) score += runCol - 2;
        runCol = 1;
      }
    }
    if (runRow >= 5) score += runRow - 2;
    if (runCol >= 5) score += runCol - 2;
  }
  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) score += 3;
    }
  }
  // Rule 3: finder-like 1:1:3:1:1 patterns with 4-module light margin
  const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
  const p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      let m1 = true;
      let m2 = true;
      let c1 = true;
      let c2 = true;
      for (let k = 0; k < 11; k++) {
        if (grid[r][c + k] !== p1[k]) m1 = false;
        if (grid[r][c + k] !== p2[k]) m2 = false;
        if (grid[c + k][r] !== p1[k]) c1 = false;
        if (grid[c + k][r] !== p2[k]) c2 = false;
      }
      if (m1 || m2) score += 40;
      if (c1 || c2) score += 40;
    }
  }
  // Rule 4: dark module balance around 50%
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) dark += grid[r][c];
  }
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

export function encodeQr(value) {
  if (typeof value !== 'string' || !value) return null;
  const bytes = new TextEncoder().encode(value);
  const spec = selectSpec(bytes.length);
  if (!spec) return null;

  const dataCodewords = encodeDataCodewords(bytes, spec);
  const finalBytes = buildFinalBytes(dataCodewords, spec);
  const { size, grid: baseGrid, func } = placeFunctionPatterns(spec);

  let bestGrid = null;
  let bestMask = 0;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = placeDataBits(baseGrid, func, size, finalBytes, mask);
    const score = penaltyScore(candidate, size);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = candidate;
      bestMask = mask;
    }
  }
  return {
    version: spec.v,
    size,
    mask: bestMask,
    modules: bestGrid.map((row) => Array.from(row, (v) => v === 1)),
  };
}

export function createQrSvg(value, { quietZone = 4, label = '' } = {}) {
  const encoded = encodeQr(value);
  if (!encoded) return null;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const total = encoded.size + quietZone * 2;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${total} ${total}`);
  svg.setAttribute('class', 'online-qr-svg');
  svg.setAttribute('shape-rendering', 'crispEdges');
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }
  const bg = document.createElementNS(SVG_NS, 'rect');
  bg.setAttribute('width', String(total));
  bg.setAttribute('height', String(total));
  bg.setAttribute('fill', '#fffdf8');
  svg.append(bg);

  let d = '';
  for (let r = 0; r < encoded.size; r++) {
    for (let c = 0; c < encoded.size; c++) {
      if (encoded.modules[r][c]) {
        d += `M${c + quietZone},${r + quietZone}h1v1h-1z`;
      }
    }
  }
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#173b32');
  svg.append(path);
  return svg;
}
