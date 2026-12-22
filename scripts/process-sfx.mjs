// 音效后期处理：把 docs/design/2026-12-22-sfx-sources/ 下的原始 WAV（44.1 kHz
// 立体声 Int16，AI 生成）下混单声道、剪起始/尾部静音、峰值归一到 -1 dBFS，
// 再经 afconvert 转码为 assets/audio/sfx/<名>.m4a（AAC 单声道 96 kbps）。
// 原始 WAV 不入库；本脚本可重复运行。macOS 专用（afconvert）。
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const srcDir = path.join(root, 'docs', 'design', '2026-12-22-sfx-sources');
const outDir = path.join(root, 'assets', 'audio', 'sfx');

const LEAD_KEEP_MS = 5; // 起始静音最多保留 5 ms
const TAIL_KEEP_MS = 20; // 尾部静音最多保留 20 ms
const SILENCE_RATIO = 0.02; // 低于峰值 2% 视为静音
const TARGET_PEAK_DBFS = -1;

// 解析 RIFF/WAVE，返回 { sampleRate, samples: Float64Array（单声道） }。
function readWavMono(file) {
  const buf = readFileSync(file);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`${file}: 不是 RIFF/WAVE`);
  }
  let offset = 12;
  let fmt = null;
  let data = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(offset + 8),
        channels: buf.readUInt16LE(offset + 10),
        sampleRate: buf.readUInt32LE(offset + 12),
        bits: buf.readUInt16LE(offset + 22),
      };
    } else if (id === 'data') {
      data = buf.subarray(offset + 8, offset + 8 + size);
    }
    offset += 8 + size + (size % 2);
  }
  if (!fmt || !data || fmt.format !== 1 || fmt.bits !== 16) {
    throw new Error(`${file}: 需要 PCM 16-bit WAV`);
  }
  const frames = Math.floor(data.length / (2 * fmt.channels));
  const samples = new Float64Array(frames);
  for (let i = 0; i < frames; i += 1) {
    let sum = 0;
    for (let c = 0; c < fmt.channels; c += 1) {
      sum += data.readInt16LE((i * fmt.channels + c) * 2);
    }
    samples[i] = sum / fmt.channels;
  }
  return { sampleRate: fmt.sampleRate, samples };
}

function writeWavMono(file, sampleRate, samples) {
  const bytes = samples.length * 2;
  const buf = Buffer.alloc(44 + bytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + bytes, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(bytes, 40);
  for (let i = 0; i < samples.length; i += 1) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i]))), 44 + i * 2);
  }
  writeFileSync(file, buf);
}

function process(file, tmp) {
  const { sampleRate, samples } = readWavMono(file);
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  if (peak === 0) throw new Error(`${file}: 全静音`);
  const threshold = peak * SILENCE_RATIO;
  let first = 0;
  while (first < samples.length && Math.abs(samples[first]) <= threshold) first += 1;
  let last = samples.length - 1;
  while (last > first && Math.abs(samples[last]) <= threshold) last -= 1;
  const lead = Math.round((LEAD_KEEP_MS / 1000) * sampleRate);
  const tail = Math.round((TAIL_KEEP_MS / 1000) * sampleRate);
  const start = Math.max(0, first - lead);
  const end = Math.min(samples.length, last + 1 + tail);
  const trimmed = samples.subarray(start, end);
  const gain = (32768 * 10 ** (TARGET_PEAK_DBFS / 20)) / peak;
  const out = new Float64Array(trimmed.length);
  for (let i = 0; i < trimmed.length; i += 1) out[i] = trimmed[i] * gain;
  const wav = path.join(tmp, path.basename(file));
  writeWavMono(wav, sampleRate, out);
  return wav;
}

const tmp = mkdtempSync(path.join(tmpdir(), 'chess-sfx-'));
try {
  const files = readdirSync(srcDir)
    .filter((f) => f.endsWith('.wav'))
    .sort();
  if (files.length === 0) throw new Error(`没有找到原始 WAV：${srcDir}`);
  for (const name of files) {
    const wav = process(path.join(srcDir, name), tmp);
    const out = path.join(outDir, name.replace(/\.wav$/, '.m4a'));
    execFileSync('afconvert', ['--mix', '-c', '1', '-f', 'm4af', '-d', 'aac', '-b', '96000', wav, out]);
    console.log(`${name} -> ${path.relative(root, out)}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
