// Stub mínimo do Electron para testes unitários. Cada teste ajusta o que precisa.
import { vi } from 'vitest';
import os from 'node:os';

export const app = {
  getPath: vi.fn((_name: string) => os.tmpdir()),
  configureHostResolver: vi.fn(),
  isPackaged: false,
};
export const net = { fetch: vi.fn() };
export const protocol = { registerSchemesAsPrivileged: vi.fn() };
export const session = { fromPartition: vi.fn() };
export class BrowserWindow {}
export class WebContentsView {}
export const nativeImage = { createFromBuffer: vi.fn(), createEmpty: vi.fn() };
export const clipboard = { writeText: vi.fn(async () => {}), write: vi.fn(async () => {}), readText: vi.fn(async () => '') };
export class ClipboardItem { constructor(readonly items: Record<string, unknown>) {} }
export const dialog = { showSaveDialog: vi.fn() };
export const shell = { showItemInFolder: vi.fn(), openExternal: vi.fn() };
