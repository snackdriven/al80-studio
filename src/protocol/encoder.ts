// Byte-level protocol serialization and packet encoders for YUNZII AL80

import {
  REPORT_LENGTH,
  WIDTH,
  HEIGHT,
  FRAME_BYTES,
  BLOCK_SIZE,
  MP_W,
  MP_H,
  MP_FRAME_BYTES,
  MP_BANK,
  MP_FULL_BLOCKS,
  MP_MAX_FRAMES,
  SA_FRAME_BYTES,
  SA_MAX_FRAMES,
  GP_FRAME_BYTES,
  GP_MAX_FRAMES,
  OP_ANNOUNCE,
  OP_DATA,
  OP_FINISH,
  OP_STATUS,
  WHITELISTED_LCD_OPCODES,
  VIEW,
  LIGHT_CHANNEL,
  LIGHT,
  VIALRGB_SET_MODE,
  VIALRGB_EFFECT,
  AP_BAR,
  AP_LIVE,
  RGB_MATRIX_LED_COUNT,
  LIVE_MAX_LEDS_PER_CHUNK,
  VIA_CMD,
  VIA_VALUE,
} from './constants.js';
import type { ClockTime, VialRGBOptions } from './types.js';

/** 16-bit additive checksum of `bytes`, returned little-endian: [low, high]. (yne) */
export function yne(bytes: ArrayLike<number>): [number, number] {
  let n = 0;
  for (let i = 0; i < bytes.length; i++) {
    n += bytes[i];
  }
  n &= 0xffff;
  return [n & 0xff, (n >> 8) & 0xff];
}

/** CRC16-MODBUS of `bytes` (init 0xFFFF, poly 0xA001), returned big-endian: [high, low]. (ga) */
export function ga(bytes: ArrayLike<number>): [number, number] {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
    }
  }
  return [(crc >> 8) & 0xff, crc & 0xff];
}

export const le16 = (n: number): [number, number] => [n & 0xff, (n >> 8) & 0xff];
export const hi16 = (n: number): number => (n >> 8) & 0xff;
export const lo16 = (n: number): number => n & 0xff;
export const clamp8 = (n: number): number => Math.max(0, Math.min(255, Math.round(n) || 0));

export function padTo64(pkt: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(REPORT_LENGTH);
  const count = Math.min(pkt.length, REPORT_LENGTH);
  for (let i = 0; i < count; i++) {
    out[i] = pkt[i];
  }
  return out;
}

/**
 * Low-level LCD packet builder. Returns a 64-byte report body (Uint8Array).
 * Layout: [op, offLo, offHi, (reqLen-7), cLo, cHi, 0, ...payload] padded to 64 bytes.
 */
export function build(
  op: number,
  payload: ArrayLike<number> = [],
  offset: [number, number] = [0, 0],
  reqLen = 63,
): Uint8Array {
  const isWhitelisted = (WHITELISTED_LCD_OPCODES as readonly number[]).includes(op);
  if (!isWhitelisted) {
    throw new Error(`protocol.build: refusing opcode 0x${op.toString(16)} (whitelist 40/41/42/55)`);
  }

  const pkt = new Array<number>(REPORT_LENGTH).fill(0);
  pkt[0] = op & 0xff;
  pkt[1] = offset[0] & 0xff;
  pkt[2] = offset[1] & 0xff;
  pkt[3] = (reqLen - 7) & 0xff;
  pkt[4] = 0;
  pkt[5] = 0;
  pkt[6] = 0;

  for (let i = 0; i < payload.length && i + 7 < REPORT_LENGTH; i++) {
    pkt[i + 7] = payload[i] & 0xff;
  }

  const c = yne(pkt);
  pkt[4] = c[0];
  pkt[5] = c[1];
  return new Uint8Array(pkt);
}

/** 0x40 announce: A5 5A type flag subcmd crcHi crcLo ...extra. byte[3]=payload length. */
export function announce(
  type: number,
  flag: number,
  subcmd: number,
  extra: ArrayLike<number> = [],
): Uint8Array {
  const crc = ga([type, flag, subcmd]);
  const payload: number[] = [0xa5, 0x5a, type, flag, subcmd, crc[0], crc[1]];
  for (let i = 0; i < extra.length; i++) {
    payload.push(extra[i]);
  }
  return build(OP_ANNOUNCE, payload, [0, 0], 7 + payload.length);
}

/** 0x42 finish report — commits the transaction (42 00 00 38 7A ...). */
export function finish(): Uint8Array {
  return build(OP_FINISH, [], [0, 0], 63);
}

/** Convert RGBA bytes to RGB565 big-endian Uint8Array (2 bytes/pixel, row-major). */
export function rgb565BE(rgba: ArrayLike<number>): Uint8Array {
  const pixelCount = Math.floor(rgba.length / 4);
  const out = new Uint8Array(pixelCount * 2);
  for (let i = 0, o = 0; i < pixelCount * 4; i += 4, o += 2) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const v = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
    out[o] = (v >> 8) & 0xff;
    out[o + 1] = v & 0xff;
  }
  return out;
}

/** Length / setup descriptor required between still-image announce and data blocks. */
export function buildImageSetup(): Uint8Array {
  const crc = ga([0x0c, 0x78, 0x00]);
  return build(OP_DATA, [0xa5, 0x5a, 0x0c, 0x78, 0x00, crc[0], crc[1]], [0, 0], 14);
}

/** Chunk a frame buffer into 56-byte data packets with a final partial tail block. */
export function dataBlocks(frame: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let off = 0; off < frame.length; off += BLOCK_SIZE) {
    const end = Math.min(off + BLOCK_SIZE, frame.length);
    const chunk = frame.subarray(off, end);
    out.push(build(OP_DATA, chunk, le16(off), 7 + chunk.length));
  }
  return out;
}

/** Full still-image transfer (96x160): Announce -> Setup -> 549 data blocks -> Finish. */
export function buildImageTransfer(frame: Uint8Array): Uint8Array[] {
  if (frame.length !== FRAME_BYTES) {
    throw new Error(`frame must be ${FRAME_BYTES} bytes, got ${frame.length}`);
  }
  return [announce(0x10, 0, 0x01, [0x01]), buildImageSetup(), ...dataBlocks(frame), finish()];
}

/** Partial region update of the picture page. */
export function buildImageRegion(
  frame: Uint8Array,
  startOff: number,
  endOff: number,
): Uint8Array[] {
  if (frame.length !== FRAME_BYTES) {
    throw new Error(`frame must be ${FRAME_BYTES} bytes, got ${frame.length}`);
  }
  const s = Math.max(0, startOff - (startOff % BLOCK_SIZE));
  const e = Math.min(FRAME_BYTES, endOff);
  const packets: Uint8Array[] = [announce(0x10, 0, 0x01, [0x01]), buildImageSetup()];
  for (let off = s; off < e; off += BLOCK_SIZE) {
    const chunk = frame.subarray(off, Math.min(off + BLOCK_SIZE, FRAME_BYTES));
    packets.push(build(OP_DATA, chunk, le16(off), 7 + chunk.length));
  }
  packets.push(finish());
  return packets;
}

/** Build time & date sync packets (sent 3x for reliable reception). */
export function buildClock(t: ClockTime, is12hr = true): Uint8Array[] {
  const hh = is12hr ? t.h % 12 || 12 : t.h;
  const one: Uint8Array[] = [
    announce(0x09, 0, 0x03),
    build(OP_DATA, [hh, t.m, t.s], [0, 0], 10),
    finish(),
    announce(0x0a, 0, 0x04),
    build(OP_DATA, [t.year & 0xff, t.dow, t.month, t.day], [0, 0], 11),
    finish(),
  ];
  return [...one, ...one, ...one];
}

/** Build clock packets from a standard JavaScript Date object. */
export function clockFromDate(date: Date, is12hr = true): Uint8Array[] {
  return buildClock(
    {
      h: date.getHours(),
      m: date.getMinutes(),
      s: date.getSeconds(),
      year: date.getFullYear() % 100,
      month: date.getMonth() + 1,
      day: date.getDate(),
      dow: date.getDay() || 7,
    },
    is12hr,
  );
}

/** Switch LCD view: HOMEPAGE (0x0b), PICTURE (0x0d), GIF (0x0f). */
export function buildView(type: number): Uint8Array[] {
  return [announce(type, 0, 0), finish()];
}

/** Delete the currently displayed picture slot. */
export function buildDeletePicture(): Uint8Array[] {
  return [announce(0x0e, 0, 0), finish()];
}

/** Advance picture ring to the next stored slot (same as buildView(VIEW.PICTURE)). */
export function buildNextPicture(): Uint8Array[] {
  return buildView(VIEW.PICTURE);
}

/** Clear all stored picture slots (16x deletion loop). */
export function buildClearPicture(): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < 16; i++) {
    out.push(announce(0x0e, 0, 0), finish());
  }
  return out;
}

export const buildClearAllPictures = buildClearPicture;

/** Clear stored GIF slots. */
export function buildClearGif(): Uint8Array[] {
  return [announce(0x12, 0, 1, [1, 0]), finish(), announce(0x13, 0, 2, [1, 0]), finish()];
}

/** Helper for mode-based GIF transfers. */
function ctrl(
  op: number,
  type: number,
  flag: number,
  subcmd: number,
  extra: number[],
  reqLen: number,
): Uint8Array {
  const crc = ga([type, flag, subcmd]);
  return build(op, [0xa5, 0x5a, type, flag, subcmd, crc[0], crc[1], ...extra], [0, 0], reqLen);
}

function buildModeGif(
  frames: Uint8Array[],
  fps: number,
  mode: number,
  frameBytes: number,
  maxFrames: number,
): Uint8Array[] {
  if (!frames.length) throw new Error('buildModeGif: no frames');
  const safeFrames = frames.length > maxFrames ? frames.slice(0, maxFrames) : frames;
  const safeFps = Math.max(1, Math.min(60, Math.round(fps) || 30));
  const lenHi = (frameBytes >> 8) & 0xff;
  const lenLo = frameBytes & 0xff;
  const lenCrc = ga([0x11, lenHi, lenLo]);

  const packets: Uint8Array[] = [
    ctrl(OP_ANNOUNCE, 0x12, 0, 2, [mode, 0], 16),
    ctrl(OP_DATA, 0x13, 0, 2, [mode, 0], 16),
  ];

  safeFrames.forEach((frame, fi) => {
    if (frame.length !== frameBytes) {
      throw new Error(`mode-${mode} frame must be ${frameBytes} bytes, got ${frame.length}`);
    }
    packets.push(ctrl(OP_DATA, 0x10, 0, 3, [0x02, mode, fi & 0xff], 17));
    packets.push(build(OP_DATA, [0xa5, 0x5a, 0x11, lenHi, lenLo, lenCrc[0], lenCrc[1]], [0, 0], 14));

    for (let base = 0; base < frameBytes; base += MP_BANK) {
      const remain = frameBytes - base;
      const full = Math.min(MP_FULL_BLOCKS, Math.floor(remain / BLOCK_SIZE));
      for (let i = 0; i < full; i++) {
        const off = i * BLOCK_SIZE;
        packets.push(
          build(
            OP_DATA,
            frame.subarray(base + off, base + off + BLOCK_SIZE),
            [off & 0xff, (off >> 8) & 0xff],
            63,
          ),
        );
      }
      const off16 = full * BLOCK_SIZE;
      const tail = Math.min(16, remain - off16);
      if (tail > 0) {
        packets.push(
          build(
            OP_DATA,
            frame.subarray(base + off16, base + off16 + tail),
            [off16 & 0xff, (off16 >> 8) & 0xff],
            7 + tail,
          ),
        );
      }
    }
  });

  packets.push(ctrl(OP_DATA, 0x12, 0, 2, [mode, safeFrames.length & 0xff], 16));
  packets.push(ctrl(OP_DATA, 0x13, 0, 2, [mode, safeFps & 0xff], 16));
  packets.push(finish());
  return packets;
}

/** Main page GIF transfer (96x64, mode 2, max 42 frames). */
export function buildMainPageGif(frames: Uint8Array[], fps = 30): Uint8Array[] {
  return buildModeGif(frames, fps, 2, MP_FRAME_BYTES, MP_MAX_FRAMES);
}

/** Single still image on main page (1 frame mode-2 GIF). */
export function buildMainPageImage(frame: Uint8Array): Uint8Array[] {
  return buildMainPageGif([frame], 1);
}

/** Full-screen startup animation (96x160, mode 0, max 64 frames). */
export function buildStartupAnimation(frames: Uint8Array[], fps = 30): Uint8Array[] {
  return buildModeGif(frames, fps, 0, SA_FRAME_BYTES, SA_MAX_FRAMES);
}

/** GIF page transfer (96x160, mode 1, max 160 frames). */
export function buildGifPage(frames: Uint8Array[], fps = 30): Uint8Array[] {
  return buildModeGif(frames, fps, 1, GP_FRAME_BYTES, GP_MAX_FRAMES);
}

/** Experimental generic GIF transfer. */
export function buildGifTransfer(frames: Uint8Array[], fps: number, mode = 0): Uint8Array[] {
  if (!frames.length) throw new Error('buildGifTransfer: no frames');
  const safeFrames = frames.length > 255 ? frames.slice(0, 255) : frames;
  const safeFps = Math.max(1, Math.min(60, Math.round(fps) || 30));
  const packets: Uint8Array[] = [
    announce(0x12, 0, 0x02, [mode, 0]),
    announce(0x13, 0, 0x02, [mode, 0]),
  ];
  safeFrames.forEach((frame, i) => {
    if (frame.length !== FRAME_BYTES) throw new Error(`GIF frame ${i} must be ${FRAME_BYTES} bytes`);
    packets.push(announce(0x10, 0, 0x03, [0x02, mode, i & 0xff]));
    const lenBE = [(FRAME_BYTES >> 8) & 0xff, FRAME_BYTES & 0xff];
    const lcrc = ga([0x11, lenBE[0], lenBE[1]]);
    packets.push(build(OP_DATA, [0xa5, 0x5a, 0x11, lenBE[0], lenBE[1], lcrc[0], lcrc[1]], [0, 0], 14));
    for (const p of dataBlocks(frame)) packets.push(p);
  });
  packets.push(announce(0x12, 0, 0x02, [mode, safeFrames.length & 0xff]));
  packets.push(announce(0x13, 0, 0x02, [mode, safeFps & 0xff]));
  packets.push(finish());
  return packets;
}

// ---- VIA Lighting / Brightness ----

export function viaReport(bytes: ArrayLike<number>): Uint8Array {
  const cmd = bytes[0];
  if (cmd === VIA_CMD.EEPROM_RESET || cmd === VIA_CMD.BOOTLOADER_JUMP) {
    throw new Error(
      `protocol.viaReport: refusing VIA cmd 0x${cmd.toString(16)} (eeprom-reset/bootloader-jump)`,
    );
  }
  return padTo64(bytes);
}

export function buildLightSet(valueId: number, data: number[] = []): Uint8Array {
  return viaReport([0x07, LIGHT_CHANNEL, valueId & 0xff, ...data.map(clamp8)]);
}

export function buildLightSave(): Uint8Array {
  return viaReport([0x09, LIGHT_CHANNEL]);
}

export function buildLightGet(valueId: number): Uint8Array {
  return viaReport([0x08, LIGHT_CHANNEL, valueId & 0xff]);
}

export const buildLightBrightness = (v: number): [Uint8Array, Uint8Array] => [
  buildLightSet(LIGHT.BRIGHTNESS, [v]),
  buildLightSave(),
];

export const buildLightBrightnessLive = (v: number): Uint8Array =>
  buildLightSet(LIGHT.BRIGHTNESS, [v]);

export const buildLightEffect = (mode: number): [Uint8Array, Uint8Array] => [
  buildLightSet(LIGHT.EFFECT, [mode]),
  buildLightSave(),
];

export const buildLightSpeed = (v: number): [Uint8Array, Uint8Array] => [
  buildLightSet(LIGHT.SPEED, [v]),
  buildLightSave(),
];

export const buildLightColor = (hue: number, sat: number): [Uint8Array, Uint8Array] => [
  buildLightSet(LIGHT.COLOR, [hue, sat]),
  buildLightSave(),
];

export const buildLightColorLive = (hue: number, sat: number): Uint8Array =>
  buildLightSet(LIGHT.COLOR, [hue, sat]);

// ---- VialRGB ----

export function buildVialRGBMode(
  effect: number,
  { speed = 128, hue = 0, sat = 255, val = 255 }: VialRGBOptions = {},
): Uint8Array {
  return viaReport([
    0x07,
    VIALRGB_SET_MODE,
    effect & 0xff,
    (effect >> 8) & 0xff,
    clamp8(speed),
    clamp8(hue),
    clamp8(sat),
    clamp8(val),
  ]);
}

export function buildVialRGBSave(): Uint8Array {
  return viaReport([0x09]);
}

export const buildVialRGB = (
  effect: number,
  opts?: VialRGBOptions,
): [Uint8Array, Uint8Array] => [buildVialRGBMode(effect, opts), buildVialRGBSave()];

export const buildVialRGBColorLive = (hue: number, sat: number, val = 255): Uint8Array =>
  buildVialRGBMode(VIALRGB_EFFECT.SOLID, { hue, sat, val });

// ---- Side LED Bar ----

export function kbReport(bytes: ArrayLike<number>): Uint8Array {
  return padTo64(bytes);
}

export function buildBarColor(
  hue: number,
  sat: number,
  val: number,
  independent = true,
): Uint8Array {
  return kbReport([AP_BAR.SET, clamp8(hue), clamp8(sat), clamp8(val), independent ? 1 : 0]);
}

export function buildBarSave(): Uint8Array {
  return kbReport([AP_BAR.SAVE]);
}

export function buildBarGet(): Uint8Array {
  return kbReport([AP_BAR.GET]);
}

// ---- Per-Key Audio-Reactive Live RGB Stream ----

export function buildLiveLeds(offset: number, leds: ArrayLike<number>): Uint8Array {
  const count = Math.floor(leds.length / 3);
  if (leds.length % 3 !== 0) {
    throw new Error(`protocol.buildLiveLeds: leds length ${leds.length} is not a multiple of 3`);
  }
  if (count < 1 || count > LIVE_MAX_LEDS_PER_CHUNK) {
    throw new Error(`protocol.buildLiveLeds: count ${count} out of range 1..${LIVE_MAX_LEDS_PER_CHUNK}`);
  }
  const rgb: number[] = [];
  for (let i = 0; i < leds.length; i++) {
    rgb.push(clamp8(leds[i]));
  }
  return kbReport([AP_LIVE.LEDS, offset & 0xff, count & 0xff, ...rgb]);
}

export function buildLiveFrame(rgb246: ArrayLike<number>): Uint8Array[] {
  const expected = RGB_MATRIX_LED_COUNT * 3;
  if (rgb246.length !== expected) {
    throw new Error(
      `protocol.buildLiveFrame: expected ${expected} bytes (${RGB_MATRIX_LED_COUNT} LEDs x 3), got ${rgb246.length}`,
    );
  }
  const packets: Uint8Array[] = [];
  for (let led = 0; led < RGB_MATRIX_LED_COUNT; led += LIVE_MAX_LEDS_PER_CHUNK) {
    const ledCount = Math.min(LIVE_MAX_LEDS_PER_CHUNK, RGB_MATRIX_LED_COUNT - led);
    const slice: number[] = [];
    for (let i = led * 3; i < led * 3 + ledCount * 3; i++) {
      slice.push(rgb246[i]);
    }
    packets.push(buildLiveLeds(led, slice));
  }
  return packets;
}

export function buildLiveStop(): Uint8Array {
  return kbReport([AP_LIVE.CTRL, 0]);
}

// ---- VIA Keymap / Buffer Builders ----

export const buildViaProtocolVersion = (): Uint8Array => viaReport([VIA_CMD.GET_PROTOCOL_VERSION]);
export const buildViaLayerCount = (): Uint8Array => viaReport([VIA_CMD.DYN_GET_LAYER_COUNT]);
export const buildKeymapGet = (layer: number, row: number, col: number): Uint8Array =>
  viaReport([VIA_CMD.DYN_GET_KEYCODE, layer & 0xff, row & 0xff, col & 0xff]);
export const buildKeymapSet = (
  layer: number,
  row: number,
  col: number,
  kc: number,
): Uint8Array =>
  viaReport([VIA_CMD.DYN_SET_KEYCODE, layer & 0xff, row & 0xff, col & 0xff, hi16(kc), lo16(kc)]);
export const buildKeymapReset = (): Uint8Array => viaReport([VIA_CMD.DYN_RESET]);
export const buildKeymapGetBuffer = (offset: number, size: number): Uint8Array =>
  viaReport([VIA_CMD.DYN_GET_BUFFER, hi16(offset), lo16(offset), size & 0xff]);
export const buildKeymapSetBuffer = (offset: number, data: number[]): Uint8Array =>
  viaReport([VIA_CMD.DYN_SET_BUFFER, hi16(offset), lo16(offset), data.length & 0xff, ...data.map((b) => b & 0xff)]);
export const buildEncoderGet = (layer: number, idx: number, clockwise: boolean): Uint8Array =>
  viaReport([VIA_CMD.DYN_GET_ENCODER, layer & 0xff, idx & 0xff, clockwise ? 1 : 0]);
export const buildEncoderSet = (
  layer: number,
  idx: number,
  clockwise: boolean,
  kc: number,
): Uint8Array =>
  viaReport([VIA_CMD.DYN_SET_ENCODER, layer & 0xff, idx & 0xff, clockwise ? 1 : 0, hi16(kc), lo16(kc)]);
export const buildSwitchMatrixState = (): Uint8Array =>
  viaReport([VIA_CMD.GET_KEYBOARD_VALUE, VIA_VALUE.SWITCH_MATRIX_STATE]);
export const buildFirmwareVersion = (): Uint8Array =>
  viaReport([VIA_CMD.GET_KEYBOARD_VALUE, VIA_VALUE.FIRMWARE_VERSION]);
export const buildDeviceIndication = (): Uint8Array =>
  viaReport([VIA_CMD.SET_KEYBOARD_VALUE, VIA_VALUE.DEVICE_INDICATION, 0]);
export const buildMacroCount = (): Uint8Array => viaReport([VIA_CMD.MACRO_GET_COUNT]);
export const buildMacroBufferSize = (): Uint8Array => viaReport([VIA_CMD.MACRO_GET_BUFSIZE]);
export const buildMacroGetBuffer = (offset: number, size: number): Uint8Array =>
  viaReport([VIA_CMD.MACRO_GET_BUFFER, hi16(offset), lo16(offset), size & 0xff]);
export const buildMacroSetBuffer = (offset: number, data: number[]): Uint8Array =>
  viaReport([VIA_CMD.MACRO_SET_BUFFER, hi16(offset), lo16(offset), data.length & 0xff, ...data.map((b) => b & 0xff)]);
export const buildMacroReset = (): Uint8Array => viaReport([VIA_CMD.MACRO_RESET]);

export function toHex(pkt: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < pkt.length; i++) {
    parts.push(pkt[i].toString(16).padStart(2, '0'));
  }
  return parts.join(' ');
}
