import { KEY_TABLE } from "@streamtok/shared";
import type { KeyBackend, MouseButton } from "./keystrokes.js";

/**
 * Pulsaciones reales en Windows con `SendInput` (user32.dll), llamado desde Node con koffi.
 * Compatibilidad con juegos = scancodes (los juegos que leen el teclado a bajo nivel ignoran las teclas «normales»).
 * Solo se carga en Windows; en otros sistemas `createWindowsBackend` devuelve null.
 *
 * Límite de Windows (UIPI): si el juego corre como administrador y StreamTok no, las pulsaciones se ignoran.
 */

const INPUT_MOUSE = 0;
const INPUT_KEYBOARD = 1;
const KEYEVENTF_EXTENDEDKEY = 0x1;
const KEYEVENTF_KEYUP = 0x2;
const KEYEVENTF_UNICODE = 0x4;
const KEYEVENTF_SCANCODE = 0x8;
const MAPVK_VSC_TO_VK_EX = 3;
const WHEEL_DELTA = 120;

const MOUSE_FLAGS: Record<MouseButton, { down: number; up: number; data: number }> = {
  izquierdo: { down: 0x2, up: 0x4, data: 0 },
  derecho: { down: 0x8, up: 0x10, data: 0 },
  central: { down: 0x20, up: 0x40, data: 0 },
  atras: { down: 0x80, up: 0x100, data: 1 },
  adelante: { down: 0x80, up: 0x100, data: 2 },
};
const MOUSEEVENTF_WHEEL = 0x800;

export async function createWindowsBackend(): Promise<{ backend: KeyBackend | null; reason?: string }> {
  if (process.platform !== "win32") return { backend: null, reason: "Las teclas simuladas solo funcionan en Windows." };
  try {
    const koffi = (await import("koffi")).default;
    const user32 = koffi.load("user32.dll");

    const MOUSEINPUT = koffi.struct("MOUSEINPUT", {
      dx: "int32_t",
      dy: "int32_t",
      mouseData: "uint32_t",
      dwFlags: "uint32_t",
      time: "uint32_t",
      dwExtraInfo: "uintptr_t",
    });
    const KEYBDINPUT = koffi.struct("KEYBDINPUT", {
      wVk: "uint16_t",
      wScan: "uint16_t",
      dwFlags: "uint32_t",
      time: "uint32_t",
      dwExtraInfo: "uintptr_t",
    });
    const INPUT = koffi.struct("INPUT", {
      type: "uint32_t",
      u: koffi.union({ mi: MOUSEINPUT, ki: KEYBDINPUT }),
    });
    const inputSize = koffi.sizeof(INPUT);
    const SendInput = user32.func("unsigned int __stdcall SendInput(unsigned int cInputs, INPUT *pInputs, int cbSize)");
    const MapVirtualKeyW = user32.func("unsigned int __stdcall MapVirtualKeyW(unsigned int uCode, unsigned int uMapType)");
    const HWND = koffi.pointer("HWND", koffi.opaque());
    const GetForegroundWindow = user32.func("HWND __stdcall GetForegroundWindow()");
    const GetWindowTextW = user32.func("int __stdcall GetWindowTextW(HWND hWnd, _Out_ uint16_t *lpString, int nMaxCount)");

    const send = (input: unknown) => {
      const sent = SendInput(1, [input], inputSize) as number;
      if (sent !== 1) {
        throw new Error("Windows rechazó la pulsación (si el juego corre como administrador, abre StreamTok también como administrador).");
      }
    };

    const backend: KeyBackend = {
      foregroundTitle() {
        const hwnd = GetForegroundWindow();
        if (!hwnd) return "";
        const buf = new Uint16Array(256);
        const n = GetWindowTextW(hwnd, buf, buf.length) as number;
        return n > 0 ? String.fromCharCode(...buf.subarray(0, n)) : "";
      },
      key(code, down, compat) {
        const k = KEY_TABLE[code];
        if (!k) throw new Error(`tecla desconocida: ${code}`);
        let flags = (k.ext ? KEYEVENTF_EXTENDEDKEY : 0) | (down ? 0 : KEYEVENTF_KEYUP);
        let vk = 0;
        if (compat) flags |= KEYEVENTF_SCANCODE;
        else vk = MapVirtualKeyW((k.ext ? 0xe000 : 0) | k.sc, MAPVK_VSC_TO_VK_EX) as number;
        send({ type: INPUT_KEYBOARD, u: { ki: { wVk: vk, wScan: k.sc, dwFlags: flags, time: 0, dwExtraInfo: 0 } } });
      },
      mouseButton(button, down) {
        const f = MOUSE_FLAGS[button];
        send({ type: INPUT_MOUSE, u: { mi: { dx: 0, dy: 0, mouseData: f.data, dwFlags: down ? f.down : f.up, time: 0, dwExtraInfo: 0 } } });
      },
      wheel(direction) {
        send({ type: INPUT_MOUSE, u: { mi: { dx: 0, dy: 0, mouseData: (direction * WHEEL_DELTA) >>> 0, dwFlags: MOUSEEVENTF_WHEEL, time: 0, dwExtraInfo: 0 } } });
      },
      unicode(unit, down) {
        send({ type: INPUT_KEYBOARD, u: { ki: { wVk: 0, wScan: unit, dwFlags: KEYEVENTF_UNICODE | (down ? 0 : KEYEVENTF_KEYUP), time: 0, dwExtraInfo: 0 } } });
      },
    };
    return { backend };
  } catch (err) {
    return { backend: null, reason: `No se pudo preparar el envío de teclas: ${(err as Error).message}` };
  }
}
