// YUNZII AL80 Hardware & LCD Protocol Constants

export const VID = 0x28e9;
export const PID = 0x30af;
export const USAGE_PAGE = 0xff60;
export const USAGE = 0x61;
export const REPORT_ID = 0x00;
export const REPORT_LENGTH = 64;

// Panel Dimensions & Geometry
export const WIDTH = 96;
export const HEIGHT = 160;
export const FRAME_BYTES = WIDTH * HEIGHT * 2; // 30,720 bytes
export const BLOCK_SIZE = 56;
export const BLOCK = BLOCK_SIZE;
export const BLOCK_COUNT = Math.ceil(FRAME_BYTES / BLOCK_SIZE); // 549 (548 full 56-byte + 1 partial 32-byte)

// Main Page (Mode-2)
export const MP_W = 96;
export const MP_H = 64;
export const MP_FRAME_BYTES = MP_W * MP_H * 2; // 12,288 bytes
export const MP_MAX_FRAMES = 42;
export const MP_BANK = 1024;
export const MP_FULL_BLOCKS = 18; // 18 * 56 + 16 = 1024

// Startup Animation (Mode-0)
export const SA_W = 96;
export const SA_H = 160;
export const SA_FRAME_BYTES = SA_W * SA_H * 2; // 30,720 bytes
export const SA_MAX_FRAMES = 64;

// GIF Page (Mode-1)
export const GP_W = 96;
export const GP_H = 160;
export const GP_FRAME_BYTES = GP_W * GP_H * 2; // 30,720 bytes
export const GP_MAX_FRAMES = 160;

// LCD Wire Opcodes
export const OP_ANNOUNCE = 0x40;
export const OP_DATA = 0x41;
export const OP_FINISH = 0x42;
export const OP_STATUS = 0x55;

export const WHITELISTED_LCD_OPCODES = [
  OP_ANNOUNCE,
  OP_DATA,
  OP_FINISH,
  OP_STATUS,
] as const;

// DFU opcodes that must never be emitted
export const DFU_OPCODES = [
  0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7,
] as const;

// Display Coprocessor PK_* Command Set (Wire opcodes match PK enum ordinals)
export const PK_CMD = Object.freeze({
  PROTOCOL_RET: 0x00,
  CONN_TYPE: 0x01,
  OS_TYPE: 0x02,
  CAPS_STATUS: 0x03,
  NUMLOCK_STATUS: 0x04,
  WINLOCK_STATUS: 0x05,
  BATT_QUANTITY: 0x06,
  BATT_STATUS: 0x07,
  LIGHT_MODE: 0x08,
  TIME: 0x09,
  DATE: 0x0a,
  GO_HOME: 0x0b,
  ADD_PIC: 0x0c,
  TOGGLE_PIC: 0x0d,
  DEL_PIC: 0x0e,
  GO_GIF: 0x0f,
  GUI_EVENT: 0x10,
  ADD_GIF: 0x11,
  GIF_NUM: 0x12,
  GIF_FRAME: 0x13,
});

// View Selection Constants
export const VIEW = Object.freeze({
  HOMEPAGE: PK_CMD.GO_HOME, // 0x0b
  PICTURE: PK_CMD.TOGGLE_PIC, // 0x0d
  GIF: PK_CMD.GO_GIF, // 0x0f
});

// VIA QMK RGB Matrix Lighting Channel & Value IDs
export const LIGHT_CHANNEL = 0x03;
export const LIGHT = Object.freeze({
  BRIGHTNESS: 1,
  EFFECT: 2,
  SPEED: 3,
  COLOR: 4,
});

// VialRGB (Custom QMK) Effects
export const VIALRGB_SET_MODE = 0x41;
export const VIALRGB_EFFECT = Object.freeze({
  OFF: 0,
  SOLID: 2,
  BREATHING: 6,
  BAND_VAL: 8,
  CYCLE_ALL: 13,
  CYCLE_LR: 14,
  CYCLE_UD: 15,
  RAINBOW_CHEVRON: 16,
  CYCLE_OUT_IN: 17,
  CYCLE_PINWHEEL: 19,
  CYCLE_SPIRAL: 20,
  DUAL_BEACON: 21,
  RAINBOW_BEACON: 22,
  RAINDROPS: 24,
  HUE_BREATHING: 26,
  HUE_WAVE: 28,
  DIGITAL_RAIN: 30,
  SOLID_REACTIVE_SIMPLE: 31,
  SOLID_REACTIVE: 32,
  SOLID_REACTIVE_WIDE: 33,
  SOLID_REACTIVE_MULTIWIDE: 34,
  SOLID_REACTIVE_CROSS: 35,
  SOLID_REACTIVE_MULTICROSS: 36,
  SOLID_REACTIVE_NEXUS: 37,
  SOLID_REACTIVE_MULTINEXUS: 38,
  SPLASH: 39,
  MULTISPLASH: 40,
  SOLID_SPLASH: 41,
  SOLID_MULTISPLASH: 42,
  PIXEL_RAIN: 43,
  PALETTE_CYCLE: 0x0100,
});

// Side LED Bar (Custom Firmware)
export const AP_BAR = Object.freeze({
  GET: 0x46,
  SET: 0x47,
  SAVE: 0x48,
});

// Per-Key Audio-Reactive Live RGB Stream
export const AP_LIVE = Object.freeze({
  LEDS: 0x49,
  CTRL: 0x4a,
});
export const RGB_MATRIX_LED_COUNT = 82;
export const LED_BAR_RANGE = [76, 78] as const;
export const LIVE_MAX_LEDS_PER_CHUNK = Math.floor((REPORT_LENGTH - 3) / 3); // 20

// VIA Protocol Commands
export const VIA_CMD = Object.freeze({
  GET_PROTOCOL_VERSION: 0x01,
  GET_KEYBOARD_VALUE: 0x02,
  SET_KEYBOARD_VALUE: 0x03,
  DYN_GET_KEYCODE: 0x04,
  DYN_SET_KEYCODE: 0x05,
  DYN_RESET: 0x06,
  CUSTOM_MENU_SET_VALUE: 0x07,
  CUSTOM_MENU_GET_VALUE: 0x08,
  CUSTOM_MENU_SAVE: 0x09,
  EEPROM_RESET: 0x0a, // Forbidden
  BOOTLOADER_JUMP: 0x0b, // Forbidden
  MACRO_GET_COUNT: 0x0c,
  MACRO_GET_BUFSIZE: 0x0d,
  MACRO_GET_BUFFER: 0x0e,
  MACRO_SET_BUFFER: 0x0f,
  MACRO_RESET: 0x10,
  DYN_GET_LAYER_COUNT: 0x11,
  DYN_GET_BUFFER: 0x12,
  DYN_SET_BUFFER: 0x13,
  DYN_GET_ENCODER: 0x14,
  DYN_SET_ENCODER: 0x15,
});

export const VIA_VALUE = Object.freeze({
  UPTIME: 0x01,
  LAYOUT_OPTIONS: 0x02,
  SWITCH_MATRIX_STATE: 0x03,
  FIRMWARE_VERSION: 0x04,
  DEVICE_INDICATION: 0x05,
});

// Inbound Hotkey Signal (Keyboard -> Host)
export const PANEL_REQ = 0x4b;
export const PANEL_ID = Object.freeze({
  NOWPLAYING: 0x00,
  WEATHER: 0x01,
  CLOCK: 0x02,
  CYCLE_TOGGLE: 0xf0,
  PANEL_NEXT: 0xf1,
});

export const PANEL_NAME_BY_ID = Object.freeze({
  [PANEL_ID.NOWPLAYING]: 'nowplaying',
  [PANEL_ID.WEATHER]: 'weather',
  [PANEL_ID.CLOCK]: 'clock',
} as const);
