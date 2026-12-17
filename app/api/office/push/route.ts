import { requireSuperadmin } from '@/lib/auth-check';
import { deliverPush, vapid, validEndpoint } from '@/lib/office-push';
import { supabase } from '@/lib/supabase';
import { z } from 'zod';

const endpoint = z.string().max(2048).refine(validEndpoint);
const schema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('subscribe'),
    endpoint,
    keys: z.object({
      auth: z.string().regex(/^[a-zA-Z0-9_-]{22}$/),
      p256dh: z.string().regex(/^[a-zA-Z0-9_-]{87}$/),
    }),
  }),
  z.object({ action: z.literal('unsubscribe'), endpoint }),
  z.object({ action: z.literal('test'), endpoint }),
  z.object({ action: z.literal('status'), endpoint }),
]);
const empty = (status: number) => new Response(null, { status });
export async function GET() {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  return Response.json(
    { publicKey: (await vapid()).public_key },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
export async function POST(req: Request) {
  const { denied, user } = await requireSuperadmin();
  if (denied || !user) return denied || empty(403);
  if (!req.headers.get('content-type')?.startsWith('application/json')) return empty(415);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return empty(400);
  const body = parsed.data;
  const table = () => supabase.from('office_devices');
  if (body.action === 'subscribe') {
    const { error } = await table().upsert({
      owner_email: user.email,
      endpoint: body.endpoint,
      keys: body.keys,
      updated_at: new Date().toISOString(),
    });
    return empty(error ? 503 : 204);
  }
  if (body.action === 'unsubscribe') {
    const { error } = await table().delete().eq('endpoint', body.endpoint).eq('owner_email', user.email);
    return empty(error ? 503 : 204);
  }
  const { data, error } = await table()
    .select('endpoint,keys,owner_email')
    .eq('endpoint', body.endpoint)
    .eq('owner_email', user.email)
    .maybeSingle();
  if (error) return empty(503);
  if (body.action === 'status') return Response.json({ active: !!data });
  if (!data) return empty(404);
  try {
    await deliverPush(data, true);
    return empty(202);
  } catch {
    return empty(502);
  }
}
