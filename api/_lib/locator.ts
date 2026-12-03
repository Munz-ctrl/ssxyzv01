import { z } from 'zod';
import { playerInput, runAgent } from './llm.js';

// The locator (brief 03b): a place name, or GPS without a known city, to { lat, lng, city }.
// No paid map API: the model's best guess. GPS coordinates always win over a guess.
// Prompt: agent/locator-prompt.md.

const Located = z.object({
  city: z.string().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
  confident: z.boolean(),
});

export interface Gps {
  lat: number;
  lng: number;
}

export interface Location {
  lat: number | null;
  lng: number | null;
  city: string | null;
  source: 'text' | 'gps';
  at: string;
}

const NEAR_KM = 30;
const FAR_KM = 100;

export function readGps(value: unknown): Gps | null {
  if (!value || typeof value !== 'object') return null;
  const { lat, lng } = value as Record<string, unknown>;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 };
}

export function readLocation(value: unknown): Location | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<Location>;
  return {
    lat: typeof v.lat === 'number' ? v.lat : null,
    lng: typeof v.lng === 'number' ? v.lng : null,
    city: typeof v.city === 'string' ? v.city : null,
    source: v.source === 'gps' ? 'gps' : 'text',
    at: typeof v.at === 'string' ? v.at : '',
  };
}

export function km(a: Gps, b: Gps): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// GPS near the last known location keeps its city, so the model is only asked when the player moved.
export function cityNear(prev: Location | null, gps: Gps): string | null {
  if (!prev?.city || prev.lat === null || prev.lng === null) return null;
  return km(prev as Gps, gps) <= NEAR_KM ? prev.city : null;
}

export async function locate(input: { place: string | null; gps: Gps | null }) {
  const what = input.place ? playerInput('place', input.place) : `GPS coordinates: ${JSON.stringify(input.gps)}`;
  const out = await runAgent('locator', Located, `${what}\n\nReturn JSON only.`, 500);
  const ok = (n: number | null, max: number) => (n !== null && Number.isFinite(n) && Math.abs(n) <= max ? Math.round(n * 1e4) / 1e4 : null);
  return { city: out.city?.trim().toLowerCase().slice(0, 60) || null, lat: ok(out.lat, 90), lng: ok(out.lng, 180), confident: out.confident };
}

// The location to store. GPS wins over text for coordinates; the city comes from the locator,
// or from the last location when the GPS is close to it.
export function nextLocation(o: {
  prev: Location | null;
  gps: Gps | null;
  located: { city: string | null; lat: number | null; lng: number | null } | null;
  now: Date;
}): Location | null {
  const at = o.now.toISOString();
  if (o.gps) {
    const l = o.located;
    // a named place far from the GPS fix is somewhere else; its city does not apply
    const far = l?.lat != null && l.lng != null && km({ lat: l.lat, lng: l.lng }, o.gps) > FAR_KM;
    const city = (!far && l?.city) || cityNear(o.prev, o.gps);
    return { lat: o.gps.lat, lng: o.gps.lng, city, source: 'gps', at };
  }
  if (o.located?.city) return { lat: o.located.lat, lng: o.located.lng, city: o.located.city, source: 'text', at };
  return null;
}
