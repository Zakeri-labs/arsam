import { after } from 'next/server';
import { requireSuperadmin } from '@/lib/auth-check';
import { readSettings, saveSettings } from '@/lib/processing-settings';
import { drainWhatsAppMedia } from '@/lib/whatsapp-media';

export const maxDuration = 60;
const failure = (status: number) => new Response(null, { status });
const send = (value: unknown) => Response.json(value, { headers: { 'Cache-Control': 'no-store' } });

export async function GET() {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  try {
    return send(await readSettings());
  } catch {
    return failure(503);
  }
}

function cutoff(input: unknown, now: string) {
  if (input === null) return null;
  if (input === 'now') return now;
  if (typeof input !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(input)) return undefined;
  if (!Number.isFinite(Date.parse(input)) || new Date(input).toISOString() !== input) return undefined;
  return input;
}

export async function PUT(request: Request) {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  if (!Number.isSafeInteger(body?.revision) || body.revision < 0) return failure(400);
  const now = new Date().toISOString();
  const voice = cutoff(body.voice, now);
  const documents = cutoff(body.documents, now);
  if (voice === undefined || documents === undefined) return failure(400);
  try {
    const saved = await saveSettings(voice, documents, body.revision);
    if (!saved) return failure(409);
    if (saved.configured && (voice || documents)) {
      after(async () => { await drainWhatsAppMedia(Date.now() + 50_000); });
    }
    return send(saved);
  } catch {
    return failure(503);
  }
}
