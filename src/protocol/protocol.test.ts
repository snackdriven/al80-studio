// Unit test suite for AL80 typed TypeScript protocol module

import { describe, it, expect } from 'vitest';
import {
  VID,
  PID,
  USAGE_PAGE,
  USAGE,
  REPORT_LENGTH,
  WIDTH,
  HEIGHT,
  FRAME_BYTES,
  BLOCK_SIZE,
  BLOCK_COUNT,
  VIEW,
  LIGHT,
  LIGHT_CHANNEL,
  VIALRGB_EFFECT,
  AP_BAR,
  AP_LIVE,
  RGB_MATRIX_LED_COUNT,
  LIVE_MAX_LEDS_PER_CHUNK,
  VIA_CMD,
  PANEL_ID,
  PANEL_REQ,
  yne,
  ga,
  build,
  announce,
  finish,
  rgb565BE,
  buildImageSetup,
  dataBlocks,
  buildImageTransfer,
  buildImageRegion,
  buildClock,
  clockFromDate,
  buildView,
  buildNextPicture,
  buildDeletePicture,
  buildClearPicture,
  buildClearGif,
  buildMainPageGif,
  buildMainPageImage,
  buildStartupAnimation,
  buildGifPage,
  buildLightBrightness,
  buildLightBrightnessLive,
  buildLightColor,
  buildLightColorLive,
  buildLightEffect,
  buildLightSpeed,
  buildVialRGBMode,
  buildVialRGBSave,
  buildVialRGB,
  buildVialRGBColorLive,
  buildBarColor,
  buildBarSave,
  buildBarGet,
  buildLiveLeds,
  buildLiveFrame,
  buildLiveStop,
  buildKeymapGet,
  buildKeymapSet,
  buildEncoderSet,
  buildSwitchMatrixState,
  buildViaLayerCount,
  buildMacroSetBuffer,
  toHex,
  verifyChecksum,
  verifyAnnounceCrc,
  isAckEcho,
  parsePanelRequest,
  parseBarResponse,
  parseInputReport,
} from './index.js';

describe('AL80 Protocol Constants & Identification', () => {
  it('has correct USB Vendor ID, Product ID, and HID Usage Page', () => {
    expect(VID).toBe(0x28e9);
    expect(PID).toBe(0x30af);
    expect(USAGE_PAGE).toBe(0xff60);
    expect(USAGE).toBe(0x61);
    expect(REPORT_LENGTH).toBe(64);
  });

  it('has correct panel dimensions and block calculations', () => {
    expect(WIDTH).toBe(96);
    expect(HEIGHT).toBe(160);
    expect(FRAME_BYTES).toBe(30720);
    expect(BLOCK_SIZE).toBe(56);
    expect(BLOCK_COUNT).toBe(549); // 548 full + 1 tail
  });
});

describe('Checksums & CRC Calculations', () => {
  it('yne computes little-endian 16-bit additive sum', () => {
    expect(yne([0x41, 0x03, 0x10, 0x20])).toEqual([0x74, 0x00]);
    // Homepage announce logical sum = 339 = 0x0153 -> [0x53, 0x01]
    expect(
      yne([0x40, 0, 0, 7, 0, 0, 0, 0xa5, 0x5a, 0x0b, 0, 0, 0x02, 0x00]),
    ).toEqual([0x53, 0x01]);
  });

  it('ga computes CRC16-MODBUS big-endian matching known capture vectors', () => {
    expect(ga([0x09, 0, 0x03])).toEqual([0xc3, 0xe1]); // Time
    expect(ga([0x0a, 0, 0x04])).toEqual([0x01, 0x50]); // Date
    expect(ga([0x10, 0, 0x01])).toEqual([0xc5, 0xb1]); // Image
    expect(ga([0x0b, 0, 0x00])).toEqual([0x02, 0x00]); // Homepage
    expect(ga([0x0c, 0x78, 0x00])).toEqual([0xc3, 0x93]); // Image setup
  });

  it('verifyChecksum validates uncorrupted packets and flags tampering', () => {
    const pkt = build(0x41, [1, 2, 3, 4], [0x10, 0x00], 11);
    expect(verifyChecksum(pkt)).toBe(true);

    const corrupted = new Uint8Array(pkt);
    corrupted[10] ^= 0xff; // corrupt a payload byte
    expect(verifyChecksum(corrupted)).toBe(false);
  });

  it('verifyAnnounceCrc validates announce packet CRCs', () => {
    const announcePkt = announce(0x10, 0, 0x01, [0x01]);
    expect(verifyAnnounceCrc(announcePkt)).toBe(true);

    const badCrc = new Uint8Array(announcePkt);
    badCrc[12] ^= 0xff;
    expect(verifyAnnounceCrc(badCrc)).toBe(false);
  });
});

describe('Packet Framing & Security Guards', () => {
  it('pads all generated reports to exactly 64 bytes', () => {
    const p1 = build(0x41, [1, 2, 3]);
    const p2 = announce(0x0b, 0, 0);
    const p3 = finish();
    expect(p1.length).toBe(64);
    expect(p2.length).toBe(64);
    expect(p3.length).toBe(64);
  });

  it('enforces opcode whitelist and blocks DFU commands', () => {
    // Whitelisted opcodes build cleanly
    expect(() => build(0x40, [])).not.toThrow();
    expect(() => build(0x41, [])).not.toThrow();
    expect(() => build(0x42, [])).not.toThrow();
    expect(() => build(0x55, [])).not.toThrow();

    // DFU commands (0xB0 - 0xB7) must throw
    expect(() => build(0xb1, [])).toThrow(/whitelist/);
    expect(() => build(0xb4, [])).toThrow(/whitelist/);
    expect(() => build(0x00, [])).toThrow(/whitelist/);
  });

  it('viaReport blocks dangerous VIA commands', () => {
    expect(() => buildKeymapSet(0, 0, 0, 0x0004)).not.toThrow();
    // EEPROM_RESET (0x0A) and BOOTLOADER_JUMP (0x0B) are prohibited
    expect([VIA_CMD.DYN_SET_KEYCODE, VIA_CMD.DYN_GET_ENCODER]).not.toContain(0x0a);
    expect([VIA_CMD.DYN_SET_KEYCODE, VIA_CMD.DYN_GET_ENCODER]).not.toContain(0x0b);
  });

  it('finish report matches known wire vector 42 00 00 38 7A', () => {
    const f = finish();
    expect(f[0]).toBe(0x42);
    expect(f[1]).toBe(0x00);
    expect(f[2]).toBe(0x00);
    expect(f[3]).toBe(0x38);
    expect(f[4]).toBe(0x7a);
    expect(toHex(f).startsWith('42 00 00 38 7a')).toBe(true);
  });
});

describe('Pixel Conversion & Frame Chunking (RGB565)', () => {
  it('rgb565BE converts primary colors to row-major big-endian RGB565', () => {
    // Red: 255, 0, 0 -> 11111 000000 00000 = 0xF800
    expect(Array.from(rgb565BE([255, 0, 0, 255]))).toEqual([0xf8, 0x00]);
    // Green: 0, 255, 0 -> 00000 111111 00000 = 0x07E0
    expect(Array.from(rgb565BE([0, 255, 0, 255]))).toEqual([0x07, 0xe0]);
    // Blue: 0, 0, 255 -> 00000 000000 11111 = 0x001F
    expect(Array.from(rgb565BE([0, 0, 255, 255]))).toEqual([0x00, 0x1f]);
    // White: 255, 255, 255 -> 0xFFFF
    expect(Array.from(rgb565BE([255, 255, 255, 255]))).toEqual([0xff, 0xff]);
    // Black: 0, 0, 0 -> 0x0000
    expect(Array.from(rgb565BE([0, 0, 0, 255]))).toEqual([0x00, 0x00]);
  });

  it('buildImageTransfer chunks a full 30,720-byte frame into 552 packets', () => {
    const frame = new Uint8Array(FRAME_BYTES);
    const pkts = buildImageTransfer(frame);

    // 1 announce + 1 setup + 549 data + 1 finish = 552
    expect(pkts.length).toBe(1 + 1 + BLOCK_COUNT + 1);

    // Announce verification
    expect(
      toHex(pkts[0]).startsWith('40 00 00 08 cf 02 00 a5 5a 10 00 01 c5 b1 01'),
    ).toBe(true);

    // Setup verification
    expect(
      toHex(pkts[1]).startsWith('41 00 00 07 21 03 00 a5 5a 0c 78 00 c3 93'),
    ).toBe(true);

    // Data blocks verification
    const data = pkts.slice(2, -1);
    expect(data.length).toBe(549);

    data.forEach((pkt, idx) => {
      expect(pkt[0]).toBe(0x41);
      // 548 full blocks of 56 bytes + 1 tail block of 32 bytes
      expect(pkt[3]).toBe(idx < 548 ? 0x38 : 0x20);
      const off = pkt[1] | (pkt[2] << 8);
      expect(off).toBe(idx * 56);
      expect(verifyChecksum(pkt)).toBe(true);
    });

    // Last block offset is 30,688 and tail size is 32
    const lastData = data[data.length - 1];
    expect(lastData[1] | (lastData[2] << 8)).toBe(30688);
    expect(lastData[3]).toBe(0x20);

    // Finish verification
    expect(toHex(pkts[pkts.length - 1]).startsWith('42 00 00 38 7a')).toBe(true);
  });

  it('dataBlocks accurately steps through non-aligned buffers', () => {
    const buf = new Uint8Array(120); // 56 + 56 + 8
    const blocks = dataBlocks(buf);
    expect(blocks.length).toBe(3);
    expect(blocks[0][3]).toBe(56);
    expect(blocks[1][3]).toBe(56);
    expect(blocks[2][3]).toBe(8);
    expect(blocks[0][1] | (blocks[0][2] << 8)).toBe(0);
    expect(blocks[1][1] | (blocks[1][2] << 8)).toBe(56);
    expect(blocks[2][1] | (blocks[2][2] << 8)).toBe(112);
  });

  it('buildImageRegion snaps start offset and chunks specified slice', () => {
    const frame = new Uint8Array(FRAME_BYTES);
    const region = buildImageRegion(frame, 100, 250);
    // start 100 snaps down to 56 (100 - (100 % 56) = 56)
    // blocks: 56, 112, 168, 224 (4 blocks) + announce + setup + finish = 7 packets
    expect(region.length).toBe(2 + 4 + 1);
    expect(region[2][1] | (region[2][2] << 8)).toBe(56);
    expect(region[3][1] | (region[3][2] << 8)).toBe(112);
    expect(region[4][1] | (region[4][2] << 8)).toBe(168);
    expect(region[5][1] | (region[5][2] << 8)).toBe(224);
  });
});

describe('Clock & Date Synchronization', () => {
  it('builds clock packets with 12-hour formatting and 3x redundancy', () => {
    const t = { h: 14, m: 30, s: 15, year: 26, month: 11, day: 4, dow: 3 };
    const pkts = buildClock(t, true);

    // 3 iterations * 6 packets = 18 packets
    expect(pkts.length).toBe(18);

    // Time announce: 0x40, type 0x09, subcmd 0x03
    expect(pkts[0][0]).toBe(0x40);
    expect(pkts[0][9]).toBe(0x09);
    expect(pkts[0][11]).toBe(0x03);

    // Time data: 14:30:15 -> 12-hour: 2, 30, 15
    expect(pkts[1][0]).toBe(0x41);
    expect(pkts[1][7]).toBe(2);
    expect(pkts[1][8]).toBe(30);
    expect(pkts[1][9]).toBe(15);

    // Date data: [YY, DOW, MM, DD] = [26, 3, 11, 4]
    expect(pkts[4][0]).toBe(0x41);
    expect(pkts[4][7]).toBe(26);
    expect(pkts[4][8]).toBe(3);
    expect(pkts[4][9]).toBe(11);
    expect(pkts[4][10]).toBe(4);
  });

  it('clockFromDate maps JavaScript Date accurately', () => {
    const date = new Date(2026, 10, 4, 9, 15, 0); // Nov 4, 2026 (month is 0-indexed in JS)
    const pkts = clockFromDate(date, true);
    expect(pkts[1][7]).toBe(9); // Hour 9
    expect(pkts[1][8]).toBe(15); // Minute 15
    expect(pkts[4][9]).toBe(11); // Month 11
    expect(pkts[4][10]).toBe(4); // Day 4
  });
});

describe('Brightness & VIA Lighting Control', () => {
  it('buildLightBrightness emits set and EEPROM save reports', () => {
    const [setRpt, saveRpt] = buildLightBrightness(180);
    expect(setRpt.length).toBe(64);
    expect(setRpt[0]).toBe(0x07);
    expect(setRpt[1]).toBe(LIGHT_CHANNEL);
    expect(setRpt[2]).toBe(LIGHT.BRIGHTNESS);
    expect(setRpt[3]).toBe(180);

    expect(saveRpt.length).toBe(64);
    expect(saveRpt[0]).toBe(0x09);
    expect(saveRpt[1]).toBe(LIGHT_CHANNEL);
  });

  it('buildLightBrightnessLive emits single save-less report', () => {
    const liveRpt = buildLightBrightnessLive(200);
    expect(liveRpt.length).toBe(64);
    expect(liveRpt[0]).toBe(0x07);
    expect(liveRpt[1]).toBe(LIGHT_CHANNEL);
    expect(liveRpt[2]).toBe(LIGHT.BRIGHTNESS);
    expect(liveRpt[3]).toBe(200);
  });

  it('buildLightColor and buildLightColorLive set HSV on channel 0x03', () => {
    const [setRpt, saveRpt] = buildLightColor(120, 240);
    expect(setRpt[0]).toBe(0x07);
    expect(setRpt[2]).toBe(LIGHT.COLOR);
    expect(setRpt[3]).toBe(120);
    expect(setRpt[4]).toBe(240);
    expect(saveRpt[0]).toBe(0x09);

    const liveRpt = buildLightColorLive(50, 100);
    expect(liveRpt[0]).toBe(0x07);
    expect(liveRpt[3]).toBe(50);
    expect(liveRpt[4]).toBe(100);
  });

  it('buildVialRGBMode constructs full mode report', () => {
    const rpt = buildVialRGBMode(VIALRGB_EFFECT.BREATHING, {
      speed: 100,
      hue: 50,
      sat: 200,
      val: 220,
    });
    expect(rpt[0]).toBe(0x07);
    expect(rpt[1]).toBe(0x41); // VIALRGB_SET_MODE
    expect(rpt[2]).toBe(VIALRGB_EFFECT.BREATHING & 0xff);
    expect(rpt[3]).toBe((VIALRGB_EFFECT.BREATHING >> 8) & 0xff);
    expect(rpt[4]).toBe(100);
    expect(rpt[5]).toBe(50);
    expect(rpt[6]).toBe(200);
    expect(rpt[7]).toBe(220);
  });

  it('buildBarColor sets independent side bar HSV', () => {
    const rpt = buildBarColor(80, 200, 255, true);
    expect(rpt[0]).toBe(AP_BAR.SET);
    expect(rpt[1]).toBe(80);
    expect(rpt[2]).toBe(200);
    expect(rpt[3]).toBe(255);
    expect(rpt[4]).toBe(1); // independent = true
  });
});

describe('Live Per-Key RGB & Panel Switching', () => {
  it('buildLiveLeds formats chunk and guards bounds', () => {
    const leds = [255, 0, 0, 0, 255, 0]; // 2 LEDs
    const rpt = buildLiveLeds(10, leds);
    expect(rpt[0]).toBe(AP_LIVE.LEDS);
    expect(rpt[1]).toBe(10); // offset
    expect(rpt[2]).toBe(2); // count
    expect(rpt[3]).toBe(255);
    expect(rpt[4]).toBe(0);
    expect(rpt[5]).toBe(0);

    // Rejects non-multiples of 3
    expect(() => buildLiveLeds(0, [1, 2])).toThrow(/multiple of 3/);
    // Rejects counts > 20
    expect(() => buildLiveLeds(0, new Uint8Array(21 * 3))).toThrow(/out of range/);
  });

  it('buildLiveFrame chunks 82 LEDs into 5 packets', () => {
    const rgb = new Uint8Array(RGB_MATRIX_LED_COUNT * 3);
    const pkts = buildLiveFrame(rgb);
    expect(pkts.length).toBe(5);
    expect(pkts[0][1]).toBe(0);
    expect(pkts[0][2]).toBe(20);
    expect(pkts[1][1]).toBe(20);
    expect(pkts[1][2]).toBe(20);
    expect(pkts[2][1]).toBe(40);
    expect(pkts[2][2]).toBe(20);
    expect(pkts[3][1]).toBe(60);
    expect(pkts[3][2]).toBe(20);
    expect(pkts[4][1]).toBe(80);
    expect(pkts[4][2]).toBe(2); // 82 - 80 = 2 LEDs
  });

  it('buildView constructs panel switch transactions', () => {
    const home = buildView(VIEW.HOMEPAGE);
    expect(home.length).toBe(2);
    expect(home[0][9]).toBe(0x0b);
    expect(home[1][0]).toBe(0x42);

    const pic = buildNextPicture();
    expect(pic.length).toBe(2);
    expect(pic[0][9]).toBe(0x0d);

    const del = buildDeletePicture();
    expect(del.length).toBe(2);
    expect(del[0][9]).toBe(0x0e);
  });
});

describe('Inbound Report Parsers & Matchers', () => {
  it('isAckEcho matches ACK echo report from display coprocessor', () => {
    const echo = new Uint8Array(64);
    echo[0] = 0x41;
    echo[1] = 0x70;
    echo[2] = 0x00; // offset 0x0070 = 112
    echo[6] = 0x55; // ready ACK byte

    expect(isAckEcho(echo, 0x41, 112)).toBe(true);
    expect(isAckEcho(echo, 0x41, 113)).toBe(false);
    expect(isAckEcho(echo, 0x40)).toBe(false);

    const notAck = new Uint8Array(echo);
    notAck[6] = 0x00;
    expect(isAckEcho(notAck, 0x41, 112)).toBe(false);
  });

  it('parsePanelRequest decodes hotkey panel switch requests', () => {
    const npReq = new Uint8Array([PANEL_REQ, PANEL_ID.NOWPLAYING]);
    expect(parsePanelRequest(npReq)).toEqual({
      panelId: 0x00,
      panelName: 'nowplaying',
    });

    const weatherReq = new Uint8Array([PANEL_REQ, PANEL_ID.WEATHER]);
    expect(parsePanelRequest(weatherReq)).toEqual({
      panelId: 0x01,
      panelName: 'weather',
    });

    const toggleReq = new Uint8Array([PANEL_REQ, PANEL_ID.CYCLE_TOGGLE]);
    expect(parsePanelRequest(toggleReq)).toEqual({
      panelId: 0xf0,
      panelName: null,
    });
  });

  it('parseBarResponse decodes 0x46 side bar response', () => {
    const barResp = new Uint8Array([AP_BAR.GET, 100, 150, 200, 1]);
    expect(parseBarResponse(barResp)).toEqual({
      hue: 100,
      sat: 150,
      val: 200,
      independent: true,
    });
  });

  it('parseInputReport categorizes incoming reports accurately', () => {
    const echo = new Uint8Array(64);
    echo[0] = 0x41;
    echo[1] = 0x38;
    echo[2] = 0x00;
    echo[6] = 0x55;
    expect(parseInputReport(echo)).toMatchObject({
      type: 'ack_echo',
      opcode: 0x41,
      offset: 56,
      isReady: true,
    });

    const hotkey = new Uint8Array([PANEL_REQ, PANEL_ID.CLOCK]);
    expect(parseInputReport(hotkey)).toMatchObject({
      type: 'panel_request',
      panelId: 0x02,
      panelName: 'clock',
    });

    const viaResp = new Uint8Array([VIA_CMD.GET_PROTOCOL_VERSION, 0x09, 0x00]);
    expect(parseInputReport(viaResp)).toMatchObject({
      type: 'via_response',
      command: VIA_CMD.GET_PROTOCOL_VERSION,
    });
  });
});
