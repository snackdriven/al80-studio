// Protocol packet parsers, validators, and inbound report decoders for YUNZII AL80

import {
  OP_ANNOUNCE,
  OP_DATA,
  PANEL_REQ,
  PANEL_NAME_BY_ID,
  AP_BAR,
  VIA_CMD,
} from './constants.js';
import { yne, ga } from './encoder.js';
import type {
  InboundPacket,
  AckEchoPacket,
  PanelRequestPacket,
  BarResponsePacket,
  ViaResponsePacket,
} from './types.js';

/**
 * Verify the 16-bit additive little-endian checksum (`yne`) stored in bytes[4..5].
 */
export function verifyChecksum(pkt: Uint8Array): boolean {
  if (pkt.length < 6) return false;
  const storedLo = pkt[4];
  const storedHi = pkt[5];
  const copy = new Uint8Array(pkt);
  copy[4] = 0;
  copy[5] = 0;
  const [calcLo, calcHi] = yne(copy);
  return storedLo === calcLo && storedHi === calcHi;
}

/**
 * Verify the CRC16-MODBUS checksum stored in bytes[12..13] of an 0x40 announce packet.
 */
export function verifyAnnounceCrc(pkt: Uint8Array): boolean {
  if (pkt.length < 14 || pkt[0] !== OP_ANNOUNCE) return false;
  if (pkt[7] !== 0xa5 || pkt[8] !== 0x5a) return false;
  const type = pkt[9];
  const flag = pkt[10];
  const subcmd = pkt[11];
  const [calcHi, calcLo] = ga([type, flag, subcmd]);
  return pkt[12] === calcHi && pkt[13] === calcLo;
}

/**
 * Check if an inbound input report is an ACK / echo packet matching an operation.
 * The display module echoes back [op, offLo, offHi, ...] with byte[6] set to 0x55.
 */
export function isAckEcho(
  report: Uint8Array,
  expectedOp: number = OP_DATA,
  expectedOffset?: number,
): boolean {
  if (report.length < 7) return false;
  if (report[0] !== expectedOp) return false;
  if (report[6] !== 0x55) return false;
  if (expectedOffset !== undefined) {
    const off = report[1] | (report[2] << 8);
    if (off !== expectedOffset) return false;
  }
  return true;
}

/**
 * Parse an unsolicited 0x4B hotkey panel request from the keyboard.
 */
export function parsePanelRequest(
  report: Uint8Array,
): { panelId: number; panelName: string | null } | null {
  if (report.length < 2 || report[0] !== PANEL_REQ) return null;
  const panelId = report[1];
  const panelName = (PANEL_NAME_BY_ID as Record<number, string>)[panelId] ?? null;
  return { panelId, panelName };
}

/**
 * Parse an 0x46 side LED bar probe response from the keyboard.
 */
export function parseBarResponse(
  report: Uint8Array,
): { hue: number; sat: number; val: number; independent: boolean } | null {
  if (report.length < 5 || report[0] !== AP_BAR.GET) return null;
  return {
    hue: report[1],
    sat: report[2],
    val: report[3],
    independent: report[4] === 1,
  };
}

/**
 * Comprehensive parser for any inbound 64-byte HID input report.
 */
export function parseInputReport(report: Uint8Array): InboundPacket {
  if (report.length < 1) {
    return { type: 'unknown', raw: report };
  }

  const op = report[0];

  // Hotkey panel request (0x4B)
  if (op === PANEL_REQ && report.length >= 2) {
    const panelId = report[1];
    const panelName = (PANEL_NAME_BY_ID as Record<number, string>)[panelId] ?? null;
    const pkt: PanelRequestPacket = {
      type: 'panel_request',
      panelId,
      panelName,
      raw: report,
    };
    return pkt;
  }

  // ACK echo (byte[6] === 0x55)
  if (report.length >= 7 && report[6] === 0x55) {
    const offset = report[1] | (report[2] << 8);
    const pkt: AckEchoPacket = {
      type: 'ack_echo',
      opcode: op,
      offset,
      isReady: true,
      raw: report,
    };
    return pkt;
  }

  // Side bar status probe response (0x46)
  if (op === AP_BAR.GET && report.length >= 5) {
    const pkt: BarResponsePacket = {
      type: 'bar_response',
      hue: report[1],
      sat: report[2],
      val: report[3],
      independent: report[4] === 1,
      raw: report,
    };
    return pkt;
  }

  // VIA response report (0x01 - 0x15)
  const isViaCmd = (Object.values(VIA_CMD) as readonly number[]).includes(op);
  if (isViaCmd) {
    const pkt: ViaResponsePacket = {
      type: 'via_response',
      command: op,
      data: report.subarray(1),
      raw: report,
    };
    return pkt;
  }

  return { type: 'unknown', raw: report };
}
