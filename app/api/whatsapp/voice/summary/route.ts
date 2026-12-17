import { requireAdmin } from '@/lib/auth-check';
import { summarizeVoice } from '@/lib/voice-summary';

export const maxDuration = 45;
const status = (code: number) => new Response(null, { status: code });

export async function POST(req: Request) {
  const denied = await requireAdmin(['requests', 'customers']);
  if (denied) return denied;
  if (!req.headers.get('content-type')?.startsWith('application/json')) return status(415);
  const body = await req.json().catch(() => null);
  if (typeof body?.id !== 'string' || !body.id || body.id.length > 200) return status(400);
  return summarizeVoice(body.id, body.manual === true, req);
}
