/**
 * Raw DEFLATE (RFC 1951) decoding in plain TypeScript, for the deflated frames a computer sends on an
 * `/api/events` socket opened with `encoding=deflate` (server/src/server/link_compression.rs). One
 * `FrameInflater` per socket: each frame ends at a sync flush and may point back into the 32 KiB of text
 * the frames before it decoded to, as permessage-deflate does with context takeover.
 *
 * CDXC:StateSync 2026-11-12 WHY:
 * Written here rather than taken from a package: React Native's WebSocket has no compression extension on
 * iOS and Hermes has no DecompressionStream, and a new dependency would change the over-the-air runtime
 * (scripts/ota-runtime-version.js), so a compressed link could not reach the phones already installed.
 * SEE-ALSO: server/src/server/link_compression.rs (`FrameDeflater`)
 */

const WINDOW = 32 * 1024;
/** Flat lookup table bit width: covers >98% of literal/length codes and ~100% of distance codes in one lookup. */
const FAST_BITS = 9;
const FAST_SIZE = 1 << FAST_BITS;
const FAST_MASK = FAST_SIZE - 1;
/** Safe argument count for `String.fromCharCode.apply` across Hermes, JSC, and V8. */
const ASCII_CHUNK = 4096;

const LENGTH_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
]);
const LENGTH_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
]);
const DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145,
  8193, 12289, 16385, 24577,
]);
const DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
]);
const CODE_LENGTH_ORDER = new Uint8Array([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);

/**
 * A canonical Huffman code with a flat `FAST_BITS` lookup table for O(1) decoding of short codes.
 * Each non-zero `fast[bits]` entry packs `(symbol << 4) | bitLength`; `0` falls through to canonical decode.
 */
type Huffman = {
  fast: Int32Array;
  counts: Uint16Array;
  symbols: Uint16Array;
  hasSlow: boolean;
};

/** Reverse the bottom `bitCount` bits of `code` (MSB-first Huffman code -> LSB-first DEFLATE bit stream). */
function reverseBits(code: number, bitCount: number): number {
  let out = 0;
  let value = code;
  for (let i = 0; i < bitCount; i += 1) {
    out = (out << 1) | (value & 1);
    value >>>= 1;
  }
  return out;
}

function buildHuffman(lengths: ArrayLike<number>): Huffman {
  const counts = new Uint16Array(16);
  let maxLen = 0;
  for (let index = 0; index < lengths.length; index += 1) {
    const len = lengths[index]!;
    if (len > 0) {
      counts[len]! += 1;
      if (len > maxLen) maxLen = len;
    }
  }
  counts[0] = 0;

  const offsets = new Uint16Array(16);
  const firstCode = new Uint16Array(16);
  let code = 0;
  for (let length = 1; length < 16; length += 1) {
    offsets[length] = offsets[length - 1]! + counts[length - 1]!;
    code = (code + counts[length - 1]!) << 1;
    firstCode[length] = code;
  }

  const symbols = new Uint16Array(lengths.length);
  const fast = new Int32Array(FAST_SIZE);
  const nextCode = new Uint16Array(firstCode);

  for (let symbol = 0; symbol < lengths.length; symbol += 1) {
    const len = lengths[symbol]!;
    if (len === 0) continue;
    symbols[offsets[len]!++] = symbol;
    const canonical = nextCode[len]!++;
    if (len <= FAST_BITS) {
      const rev = reverseBits(canonical, len);
      const entry = (symbol << 4) | len;
      const step = 1 << len;
      for (let slot = rev; slot < FAST_SIZE; slot += step) {
        fast[slot] = entry;
      }
    }
  }

  return { fast, counts, symbols, hasSlow: maxLen > FAST_BITS };
}

const FIXED_LITERALS = buildHuffman(
  Array.from({ length: 288 }, (_, symbol) => (symbol < 144 ? 8 : symbol < 256 ? 9 : symbol < 280 ? 7 : 8)),
);
const FIXED_DISTANCES = buildHuffman(Array.from({ length: 30 }, () => 5));

class InflateError extends Error {}

/** Reusable mutable bit reader passed across dynamic header parsing and block loops. */
type BitState = {
  input: Uint8Array;
  pos: number;
  buf: number;
  cnt: number;
};

function readBits(s: BitState, count: number): number {
  let buf = s.buf;
  let cnt = s.cnt;
  let pos = s.pos;
  const input = s.input;
  const len = input.length;
  while (cnt < count) {
    if (pos >= len) throw new InflateError('Deflate input ended early.');
    buf |= input[pos++]! << cnt;
    cnt += 8;
  }
  const value = buf & ((1 << count) - 1);
  s.buf = buf >>> count;
  s.cnt = cnt - count;
  s.pos = pos;
  return value;
}

/** Canonical bit-by-bit decode for codes longer than `FAST_BITS` (lengths 10..15). */
function decodeSlow(s: BitState, code: Huffman): number {
  let value = 0;
  let first = 0;
  let index = 0;
  const counts = code.counts;
  const symbols = code.symbols;
  for (let length = 1; length < 16; length += 1) {
    value |= readBits(s, 1);
    const count = counts[length]!;
    if (value - first < count) return symbols[index + value - first]!;
    index += count;
    first = (first + count) << 1;
    value <<= 1;
  }
  throw new InflateError('Bad Huffman code.');
}

function decodeFast(s: BitState, code: Huffman): number {
  const input = s.input;
  const len = input.length;
  let buf = s.buf;
  let cnt = s.cnt;
  let pos = s.pos;
  while (cnt < FAST_BITS && pos < len) {
    buf |= input[pos++]! << cnt;
    cnt += 8;
  }
  const entry = code.fast[buf & FAST_MASK]!;
  if (entry !== 0) {
    const bits = entry & 0xf;
    if (bits > cnt) throw new InflateError('Deflate input ended early.');
    s.buf = buf >>> bits;
    s.cnt = cnt - bits;
    s.pos = pos;
    return entry >>> 4;
  }
  s.buf = buf;
  s.cnt = cnt;
  s.pos = pos;
  if (!code.hasSlow) throw new InflateError('Bad Huffman code.');
  return decodeSlow(s, code);
}

function dynamicCodes(s: BitState): [Huffman, Huffman] {
  const literalCount = readBits(s, 5) + 257;
  const distanceCount = readBits(s, 5) + 1;
  const codeLengthCount = readBits(s, 4) + 4;
  const codeLengths = new Uint8Array(19);
  for (let index = 0; index < codeLengthCount; index += 1) {
    codeLengths[CODE_LENGTH_ORDER[index]!] = readBits(s, 3);
  }
  const codeLengthCode = buildHuffman(codeLengths);
  const total = literalCount + distanceCount;
  const lengths = new Uint8Array(total);
  let index = 0;
  while (index < total) {
    const symbol = decodeFast(s, codeLengthCode);
    if (symbol < 16) {
      lengths[index++] = symbol;
      continue;
    }
    let repeat: number;
    let value = 0;
    if (symbol === 16) {
      if (index === 0) throw new InflateError('Repeat with no length before it.');
      value = lengths[index - 1]!;
      repeat = 3 + readBits(s, 2);
    } else if (symbol === 17) {
      repeat = 3 + readBits(s, 3);
    } else {
      repeat = 11 + readBits(s, 7);
    }
    if (index + repeat > total) throw new InflateError('Too many code lengths.');
    lengths.fill(value, index, index + repeat);
    index += repeat;
  }
  return [buildHuffman(lengths.subarray(0, literalCount)), buildHuffman(lengths.subarray(literalCount))];
}

function growBuffer(bytes: Uint8Array, used: number, needed: number): Uint8Array<ArrayBuffer> {
  let size = bytes.length * 2;
  while (size < needed) size *= 2;
  const next = new Uint8Array(size);
  next.set(bytes.subarray(0, used));
  return next;
}

function inflateBlocks(input: Uint8Array, history: Uint8Array): { bytes: Uint8Array; length: number } {
  const inputLen = input.length;
  const s: BitState = { input, pos: 0, buf: 0, cnt: 0 };
  let outBytes = new Uint8Array(Math.max(history.length + inputLen * 4, history.length * 2, 64 * 1024));
  if (history.length > 0) outBytes.set(history);
  let outLen = history.length;

  while (!(s.pos >= inputLen && (s.cnt === 0 || (s.cnt < 8 && s.buf === 0)))) {
    readBits(s, 1); // BFINAL: a frame ends at a sync flush, so the stream goes on either way.
    const type = readBits(s, 2);
    if (type === 0) {
      // Align to byte boundary before stored block header, returning any pre-buffered whole bytes to `pos`.
      const drop = s.cnt & 7;
      s.buf >>>= drop;
      s.cnt -= drop;
      s.pos -= s.cnt >>> 3;
      s.buf = 0;
      s.cnt = 0;
      if (s.pos + 4 > inputLen) throw new InflateError('Deflate input ended early.');
      const length = input[s.pos]! | (input[s.pos + 1]! << 8);
      const inverse = input[s.pos + 2]! | (input[s.pos + 3]! << 8);
      s.pos += 4;
      if ((length ^ 0xffff) !== inverse) throw new InflateError('Stored block length check failed.');
      if (s.pos + length > inputLen) throw new InflateError('Deflate input ended early.');
      if (outLen + length > outBytes.length) outBytes = growBuffer(outBytes, outLen, outLen + length);
      if (length > 0) {
        outBytes.set(input.subarray(s.pos, s.pos + length), outLen);
        s.pos += length;
        outLen += length;
      }
      continue;
    }
    if (type === 3) throw new InflateError('Reserved block type.');
    const [literals, distances] = type === 1 ? [FIXED_LITERALS, FIXED_DISTANCES] : dynamicCodes(s);
    const litFast = literals.fast;
    const litHasSlow = literals.hasSlow;
    const distFast = distances.fast;
    const distHasSlow = distances.hasSlow;

    // Hoist bit state into local variables for the inner hot decode loop.
    let buf = s.buf;
    let cnt = s.cnt;
    let pos = s.pos;

    for (;;) {
      while (cnt < 15 && pos < inputLen) {
        buf |= input[pos++]! << cnt;
        cnt += 8;
      }
      let symbol: number;
      const litEntry = litFast[buf & FAST_MASK]!;
      if (litEntry !== 0) {
        const bits = litEntry & 0xf;
        if (bits > cnt) throw new InflateError('Deflate input ended early.');
        buf >>>= bits;
        cnt -= bits;
        symbol = litEntry >>> 4;
      } else {
        if (!litHasSlow) throw new InflateError('Bad Huffman code.');
        s.buf = buf;
        s.cnt = cnt;
        s.pos = pos;
        symbol = decodeSlow(s, literals);
        buf = s.buf;
        cnt = s.cnt;
        pos = s.pos;
      }

      if (symbol < 256) {
        if (outLen >= outBytes.length) outBytes = growBuffer(outBytes, outLen, outLen + 1);
        outBytes[outLen++] = symbol;
        continue;
      }
      if (symbol === 256) break;

      const lengthIndex = symbol - 257;
      if (lengthIndex >= 29) throw new InflateError('Bad length symbol.');
      const lenExtra = LENGTH_EXTRA[lengthIndex]!;
      if (cnt < lenExtra) {
        while (cnt < lenExtra) {
          if (pos >= inputLen) throw new InflateError('Deflate input ended early.');
          buf |= input[pos++]! << cnt;
          cnt += 8;
        }
      }
      const matchLen = LENGTH_BASE[lengthIndex]! + (buf & ((1 << lenExtra) - 1));
      buf >>>= lenExtra;
      cnt -= lenExtra;

      while (cnt < 15 && pos < inputLen) {
        buf |= input[pos++]! << cnt;
        cnt += 8;
      }
      let distSymbol: number;
      const distEntry = distFast[buf & FAST_MASK]!;
      if (distEntry !== 0) {
        const bits = distEntry & 0xf;
        if (bits > cnt) throw new InflateError('Deflate input ended early.');
        buf >>>= bits;
        cnt -= bits;
        distSymbol = distEntry >>> 4;
      } else {
        if (!distHasSlow) throw new InflateError('Bad Huffman code.');
        s.buf = buf;
        s.cnt = cnt;
        s.pos = pos;
        distSymbol = decodeSlow(s, distances);
        buf = s.buf;
        cnt = s.cnt;
        pos = s.pos;
      }

      if (distSymbol >= 30) throw new InflateError('Bad distance symbol.');
      const distExtra = DIST_EXTRA[distSymbol]!;
      while (cnt < distExtra) {
        if (pos >= inputLen) throw new InflateError('Deflate input ended early.');
        buf |= input[pos++]! << cnt;
        cnt += 8;
      }
      const distance = DIST_BASE[distSymbol]! + (buf & ((1 << distExtra) - 1));
      buf >>>= distExtra;
      cnt -= distExtra;

      if (distance > outLen) throw new InflateError('Deflate distance reaches before the window.');
      if (outLen + matchLen > outBytes.length) outBytes = growBuffer(outBytes, outLen, outLen + matchLen);

      if (distance >= matchLen) {
        outBytes.copyWithin(outLen, outLen - distance, outLen - distance + matchLen);
        outLen += matchLen;
      } else if (distance === 1) {
        outBytes.fill(outBytes[outLen - 1]!, outLen, outLen + matchLen);
        outLen += matchLen;
      } else {
        let from = outLen - distance;
        const end = outLen + matchLen;
        while (outLen < end) outBytes[outLen++] = outBytes[from++]!;
      }
    }

    s.buf = buf;
    s.cnt = cnt;
    s.pos = pos;
  }

  return { bytes: outBytes, length: outLen };
}

/**
 * UTF-8 bytes to text (Hermes has no TextDecoder). Malformed sequences become U+FFFD.
 * Uses a zero-allocation ASCII run fast-path via `String.fromCharCode.apply` on `Uint8Array.subarray`
 * chunks (JSON chat/summary payloads are >98% ASCII).
 */
export function utf8Text(bytes: Uint8Array, start: number, end: number): string {
  const parts: string[] = [];
  let index = start;
  while (index < end) {
    // Fast-path: scan contiguous pure-ASCII runs directly without per-byte JS array pushes.
    const asciiStart = index;
    const asciiLimit = Math.min(end, asciiStart + ASCII_CHUNK);
    while (index < asciiLimit && bytes[index]! < 0x80) index += 1;
    if (index > asciiStart) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(asciiStart, index) as unknown as number[]));
      if (index >= end || bytes[index]! < 0x80) continue;
    }

    // Slow-path: decode UTF-8 multi-byte / malformed sequence(s) until ASCII resumes.
    const chunk: number[] = [];
    while (index < end && chunk.length < ASCII_CHUNK) {
      const first = bytes[index]!;
      if (first < 0x80) break;
      index += 1;
      let code: number;
      if (first >= 0xf0 && index + 2 < end) {
        code =
          ((first & 0x07) << 18) |
          ((bytes[index]! & 0x3f) << 12) |
          ((bytes[index + 1]! & 0x3f) << 6) |
          (bytes[index + 2]! & 0x3f);
        index += 3;
      } else if (first >= 0xe0 && index + 1 < end) {
        code = ((first & 0x0f) << 12) | ((bytes[index]! & 0x3f) << 6) | (bytes[index + 1]! & 0x3f);
        index += 2;
      } else if (first >= 0xc0 && index < end) {
        code = ((first & 0x1f) << 6) | (bytes[index]! & 0x3f);
        index += 1;
      } else {
        code = 0xfffd;
      }
      if (code > 0xffff) {
        code -= 0x10000;
        chunk.push(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
      } else {
        chunk.push(code);
      }
    }
    if (chunk.length > 0) parts.push(String.fromCharCode.apply(null, chunk));
  }
  return parts.length === 1 ? parts[0]! : parts.join('');
}

/** One socket's inflate stream. `frame` throws on bytes that do not decode; the socket is then unusable. */
export class FrameInflater {
  private history = new Uint8Array(0);

  frame(data: ArrayBuffer | Uint8Array): string {
    const input = data instanceof Uint8Array ? data : new Uint8Array(data);
    const start = this.history.length;
    const { bytes, length } = inflateBlocks(input, this.history);
    const text = utf8Text(bytes, start, length);
    this.history = bytes.slice(Math.max(0, length - WINDOW), length);
    return text;
  }
}
