// Type definitions for YUNZII AL80 Protocol

export interface ClockTime {
  h: number;
  m: number;
  s: number;
  year: number; // 2-digit year (e.g. 26 for 2026)
  month: number; // 1-12
  day: number; // 1-31
  dow: number; // 1-7 (Mon=1 ... Sun=7)
}

export interface ClockOptions {
  is12hr?: boolean;
}

export interface RGBColor {
  r: number;
  g: number;
  b: number;
}

export interface HSVColor {
  h: number; // 0-255
  s: number; // 0-255
  v?: number; // 0-255
}

export interface VialRGBOptions {
  speed?: number;
  hue?: number;
  sat?: number;
  val?: number;
}

export interface ImageRegion {
  startOffset: number;
  endOffset: number;
}

export interface AckEchoPacket {
  type: 'ack_echo';
  opcode: number;
  offset: number;
  isReady: boolean;
  raw: Uint8Array;
}

export interface PanelRequestPacket {
  type: 'panel_request';
  panelId: number;
  panelName: string | null;
  raw: Uint8Array;
}

export interface BarResponsePacket {
  type: 'bar_response';
  hue: number;
  sat: number;
  val: number;
  independent: boolean;
  raw: Uint8Array;
}

export interface ViaResponsePacket {
  type: 'via_response';
  command: number;
  data: Uint8Array;
  raw: Uint8Array;
}

export interface UnknownPacket {
  type: 'unknown';
  raw: Uint8Array;
}

export type InboundPacket =
  | AckEchoPacket
  | PanelRequestPacket
  | BarResponsePacket
  | ViaResponsePacket
  | UnknownPacket;
