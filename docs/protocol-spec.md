# YUNZII AL80 USB/HID & LCD Protocol Specification

This specification documents the reverse-engineered USB/HID wire protocol for the YUNZII AL80 mechanical keyboard and its integrated smart LCD display. It covers device identification, multiplexed HID interfaces, packet framing, integrity checksums, clock synchronization, RGB/brightness control, view switching, and image/GIF framebuffer streaming.

---

## 1. Device Identification & Interface Model

The YUNZII AL80 presents multiple USB HID interfaces. The primary control interface for the LCD, RGB matrix, and keymap configuration is the raw HID vendor collection:

| Parameter | Value (Hex) | Value (Dec) | Description |
|:---|:---|:---|:---|
| **Vendor ID (VID)** | `0x28E9` | 10473 | Yunzii / Huasen vendor identifier |
| **Product ID (PID)** | `0x30AF` | 12463 | AL80 Keyboard product identifier |
| **Usage Page** | `0xFF60` | 65376 | Vendor-defined raw HID usage page |
| **Usage** | `0x61` | 97 | Raw HID endpoint / collection usage |
| **Report ID** | `0x00` | 0 | Unnumbered report (0 prefix on wire) |
| **Report Length** | 64 bytes | 64 bytes | Fixed output/input report body size |

### Single-Opener Requirement
The USB raw HID interface is exclusively single-opener. Only one application (e.g. WebHID browser session, VIA app, or local Node host) may communicate over `0xFF60/0x61` at any given time.

---

## 2. Interface Multiplexing & Opcode Routing

All host communication over the `0xFF60/0x61` collection occurs in 64-byte reports. The first byte (`byte[0]`) routes the command between the standard VIA configurator, the smart LCD display module, and custom keyboard extensions:

```
Report byte[0] Range:
 0x01 - 0x15 : Standard VIA Protocol (Keymaps, Macros, Custom Menus)
 0x40        : LCD Announce Packet
 0x41        : LCD Data / Descriptor Packet
 0x42        : LCD Finish / Commit Packet
 0x46 - 0x48 : Custom QMK Side LED Bar (GET / SET / SAVE)
 0x49 - 0x4A : Custom QMK Per-Key Audio-Reactive Stream & Control
 0x4B        : Keyboard -> Host Hotkey Panel Request (Inbound)
 0x55        : Status Query / Ready Echo ACK
 0xB0 - 0xB7 : Bootloader / DFU (STRICTLY FORBIDDEN / Whitelist Blocked)
```

### Architectural Hardware Separation
The STM32F103 keyboard MCU does not drive the LCD panel directly. Instead, it acts as a transparent USART3 bridge (460,800 baud, 8N1) forwarding incoming `0x40/0x41/0x42` packets to an autonomous smart display coprocessor. The display coprocessor interprets `PK_*` commands, manages stored flash slots, and renders to the LCD.

---

## 3. Packet Framing & Checksums

### 3.1 Packet Framing Structure

All LCD packets conform to the following 64-byte layout:

| Byte Offset | Field Name | Description |
|:---|:---|:---|
| `[0]` | `opcode` | `0x40` (Announce), `0x41` (Data/Setup), `0x42` (Finish), or `0x55` |
| `[1..2]` | `offset` | 16-bit little-endian destination byte offset (`offLo`, `offHi`) |
| `[3]` | `len` | Payload length indicator (`reqLen - 7`) |
| `[4..5]` | `checksum` | 16-bit little-endian additive checksum (`yne`), field zeroed during computation |
| `[6]` | `reserved` | Typically `0x00` (replaced with `0x55` by device in echo ACK) |
| `[7..63]` | `payload` | Packet payload, padded with zeros to 64 bytes |

### 3.2 Integrity Checksums

#### Additive Checksum (`yne`):
Used in `bytes[4..5]` for every LCD packet:
$$\text{Checksum} = \left(\sum_{i=0}^{63} \text{byte}[i]\text{ with bytes}[4..5]=0\right) \ \& \ \text{0xFFFF}$$
Stored as:
- `byte[4] = Checksum & 0xFF` (Low byte)
- `byte[5] = (Checksum >> 8) & 0xFF` (High byte)

#### Announce CRC16 (`ga`):
Used in announce packets (`bytes[12..13]`) over the `[type, flag, subcmd]` triple:
- Algorithm: CRC-16/MODBUS
- Polynomial: `0x8005` (reflected `0xA001`)
- Initial value: `0xFFFF`
- Input/Output reflected: `true`
- Final XOR: `0x0000`
- Stored **big-endian**: `[crc >> 8, crc & 0xFF]`

---

## 4. Subsystem Protocols

### 4.1 Clock & Date Synchronization
Clock sync consists of an Announce $\to$ Data $\to$ Finish sequence repeated **3 times** for both Time (`type 0x09`) and Date (`type 0x0A`).

#### Time Transaction:
1. **Announce (0x40)**: `40 00 00 07 F6 02 00 A5 5A 09 00 03 C3 E1 ...`
   - `type = 0x09`, `subcmd = 0x03`, CRC16 = `0xC3E1`
2. **Data (0x41)**: `41 00 00 03 [CKSUM] 00 00 [HH] [MM] [SS] ...`
   - Payload: `HH` (Hour), `MM` (Minute), `SS` (Second)
   - 12-Hour format hack: `HH = (hour24 % 12) || 12`
   - Checksum: `(0x41 + 0x03 + HH + MM + SS) & 0xFF` (or full `yne`)
3. **Finish (0x42)**: `42 00 00 38 7A ...`

#### Date Transaction:
1. **Announce (0x40)**: `40 00 00 07 26 01 00 A5 5A 0A 00 04 01 50 ...`
   - `type = 0x0A`, `subcmd = 0x04`, CRC16 = `0x0150`
2. **Data (0x41)**: `41 00 00 04 [CKSUM] 00 00 [YY] [DOW] [MM] [DD] ...`
   - Payload: `YY` (2-digit year), `DOW` (Day of week: 1=Mon .. 7=Sun), `MM` (Month: 1-12), `DD` (Day: 1-31)
3. **Finish (0x42)**: `42 00 00 38 7A ...`

---

### 4.2 Brightness & Lighting Control
Lighting is controlled through the multiplexed VIA raw HID channel or custom QMK extensions.

#### VIA QMK RGB Matrix (Channel 0x03):
- **Live Brightness (Save-less for real-time streaming)**:
  `[0x07, 0x03, 0x01, value]` (64 bytes, no EEPROM write)
- **Persistent Brightness**:
  `[0x07, 0x03, 0x01, value]` followed by `[0x09, 0x03]` (EEPROM save)
- **Live Color**:
  `[0x07, 0x03, 0x04, hue, sat]` (64 bytes)
- **Effect Mode**:
  `[0x07, 0x03, 0x02, modeId]`
- **Effect Speed**:
  `[0x07, 0x03, 0x03, speed]`

#### VialRGB Mode (Custom Firmware):
- `[0x07, 0x41, effLo, effHi, speed, hue, sat, val]`
- Save: `[0x09]`

#### Independent Side LED Bar (Custom Firmware):
- Set: `[0x47, hue, sat, val, independent]`
- Save: `[0x48]`
- Get: `[0x46]` $\to$ reply `[0x46, hue, sat, val, independent]`

---

### 4.3 Panel & View Switching

The display coprocessor executes `PK_*` commands:

| Command | Wire Opcode | Description |
|:---|:---|:---|
| `PK_GO_HOME` | `0x0B` | Switch to clock/homepage view |
| `PK_ADD_PIC` | `0x0C` | Commit scratch buffer to slot & display image |
| `PK_TOGGLE_PIC` | `0x0D` | Advance to next stored picture slot |
| `PK_DEL_PIC` | `0x0E` | Delete current displayed picture slot |
| `PK_GO_GIF` | `0x0F` | Switch to GIF animation view |

#### Switching Views:
- **Homepage (Clock)**: `Announce(0x0B, 0, 0)` $\to$ `Finish()`
- **Next Picture**: `Announce(0x0D, 0, 0)` $\to$ `Finish()`
- **GIF View**: `Announce(0x0F, 0, 0)` $\to$ `Finish()`

#### Inbound Hotkey Panel Signals (`0x4B`):
Unsolicited input reports sent from keyboard MCU on custom hotkey presses:
- `0x00`: Now Playing panel
- `0x01`: Weather panel
- `0x02`: Clock panel
- `0xF0`: Auto-cycle rotation toggle (pause/resume)
- `0xF1`: Advance to next panel

---

### 4.4 Image & Frame Chunking (RGB565)

#### Dimensions:
- **Picture Page (Still Image)**: 96 width $\times$ 160 height = 15,360 pixels = 30,720 bytes.
- **Main Page (Mode-2 GIF)**: 96 width $\times$ 64 height = 6,144 pixels = 12,288 bytes per frame (up to 42 frames).
- **Startup Animation (Mode-0)**: 96 width $\times$ 160 height = 30,720 bytes per frame (up to 64 frames).

#### Pixel Format:
- RGB565 Big-Endian, **Row-Major**:
  $$v = ((R \gg 3) \ll 11) \ | \ ((G \gg 2) \ll 5) \ | \ (B \gg 3)$$
  - `byte[0] = (v >> 8) & 0xFF`
  - `byte[1] = v & 0xFF`

#### Chunking Breakdown:
- Chunk payload capacity: 56 bytes (`0x38`) per packet.
- Header consumes 7 bytes, total packet = 64 bytes (`reqLen = 63`).
- For a 30,720-byte frame:
  $$\frac{30720}{56} = 548 \text{ blocks of 56 bytes} + 1 \text{ block of 32 bytes} = 549 \text{ data blocks}$$
- Packet destination offset in `bytes[1..2]` steps by 56 (`0x0000, 0x0038, 0x0070, ... 0x77E0`).

#### Transfer Sequence & Flow Control:
1. **Announce (0x40)**: `40 00 00 08 CF 02 00 A5 5A 10 00 01 C5 B1 01`
2. **Settle Pause**: Mandatory $\approx 300\text{ ms}$ delay.
3. **Setup Descriptor (0x41)**: `41 00 00 07 21 03 00 A5 5A 0C 78 00 C3 93`
4. **Settle Pause**: Mandatory $\approx 30-120\text{ ms}$ delay.
5. **Data Transfer (0x41)**: 549 blocks transmitted with **ACK-gating**:
   - Device echoes each data block on input report: `bytes[0..2]` match `[0x41, offLo, offHi]`, and `byte[6] = 0x55`.
   - Wait for echo before sending the next block to prevent USART overrun and parity slippage (banding).
6. **Finish (0x42)**: `42 00 00 38 7A ...`
7. **No Trailing View Switch**: `PK_ADD_PIC (0x0C)` already commits and displays the frame. Sending `0x0D` (`PK_TOGGLE_PIC`) advances past the new frame.
