import type { TypingSoundSlot } from './audio';

export interface SoundPackEntry {
  id: string;
  displayName: string;
  path: string;
  slotCount?: number;
}

export interface SoundManifest {
  version: number;
  packs: SoundPackEntry[];
}

export interface SoundPackSlot {
  url: string;
  gain?: number;
  rate?: number;
}

export type SoundPackSlots = Partial<Record<TypingSoundSlot, SoundPackSlot>>;

interface RawPackSlot {
  file?: string;
  gain?: number;
  rate?: number;
}

const MANIFEST_URL = 'sounds/manifest.json';
const VALID_SLOTS = new Set<string>([
  'k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7',
  'up0', 'up1', 'up2', 'up3',
  'space0', 'space1', 'space_up',
  'enter', 'enter_up', 'backspace',
  'mouse_down0', 'mouse_down1', 'mouse_up0',
]);

let manifestCache: SoundPackEntry[] | null = null;
const packCache = new Map<string, SoundPackSlots>();

export async function loadSoundManifest(): Promise<SoundPackEntry[]> {
  if (manifestCache) return manifestCache;
  try {
    const res = await fetch(MANIFEST_URL, { cache: 'no-store' });
    if (!res.ok) {
      manifestCache = [];
      return manifestCache;
    }
    const parsed = (await res.json()) as SoundManifest;
    manifestCache = Array.isArray(parsed?.packs) ? parsed.packs : [];
  } catch {
    manifestCache = [];
  }
  return manifestCache;
}

export function clearSoundPackCache(): void {
  manifestCache = null;
  packCache.clear();
}

function toRawSlot(value: unknown): RawPackSlot | null {
  if (typeof value === 'string') return { file: value };
  if (value && typeof value === 'object') {
    const raw = value as Record<string, unknown>;
    const out: RawPackSlot = {};
    if (typeof raw.file === 'string') out.file = raw.file;
    if (typeof raw.gain === 'number' && Number.isFinite(raw.gain)) out.gain = raw.gain;
    if (typeof raw.rate === 'number' && Number.isFinite(raw.rate)) out.rate = raw.rate;
    return out;
  }
  return null;
}

export async function loadSoundPack(packId: string): Promise<SoundPackSlots | null> {
  const id = String(packId || '').trim();
  if (!id || !/^[a-z0-9_-]+$/i.test(id)) return null;
  const cached = packCache.get(id);
  if (cached) return cached;
  const basePath = 'sounds/' + id + '/';
  try {
    const res = await fetch(basePath + 'pack.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const parsed = (await res.json()) as { slots?: Record<string, unknown>; gain?: number; rate?: number };
    const slots: SoundPackSlots = {};
    const declared = parsed?.slots && typeof parsed.slots === 'object' ? parsed.slots : {};
    for (const [slot, value] of Object.entries(declared)) {
      if (!VALID_SLOTS.has(slot)) continue;
      const raw = toRawSlot(value);
      if (!raw || typeof raw.file !== 'string') continue;
      const file = raw.file;
      if (!file || file.includes('/') || file.includes('\\') || file.includes('..')) continue;
      const resolved: SoundPackSlot = { url: basePath + file };
      if (typeof raw.gain === 'number') resolved.gain = raw.gain;
      if (typeof raw.rate === 'number') resolved.rate = raw.rate;
      slots[slot as TypingSoundSlot] = resolved;
    }
    const globalGain = typeof parsed?.gain === 'number' && Number.isFinite(parsed.gain) ? parsed.gain : 1;
    const globalRate = typeof parsed?.rate === 'number' && Number.isFinite(parsed.rate) ? parsed.rate : 1;
    if (globalGain !== 1 || globalRate !== 1) {
      for (const slot of Object.keys(slots) as TypingSoundSlot[]) {
        const value = slots[slot];
        if (!value) continue;
        value.gain = (value.gain ?? 1) * globalGain;
        value.rate = (value.rate ?? 1) * globalRate;
      }
    }
    packCache.set(id, slots);
    return slots;
  } catch {
    return null;
  }
}
