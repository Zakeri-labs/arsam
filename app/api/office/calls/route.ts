import { createHash, timingSafeEqual } from 'node:crypto';
import { verifyAdminAuth } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
import { getBlacklistKeys, isBlacklisted } from '@/lib/blacklist';
import { phoneKey } from '@/lib/phone-key';
import { z } from 'zod';

const number = z
  .string()
  .trim()
  .regex(/^[+0-9٠-٩۰-۹ ()-]{7,30}$/);
const incoming = z
  .object({
    event: z.literal('missed'),
    phone: number,
    id: z.string().regex(/^[a-zA-Z0-9_.:-]{1,150}$/),
    occurredAt: z.string().datetime({ offset: true }),
  })
  .strict();
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('resolve'), id: z.string().uuid() }),
  z.object({ action: z.literal('missed'), phone: number, id: z.string().uuid() }),
]);
const empty = (status: number) => new Response(null, { status });
export async function POST(req: Request) {
  if (req.headers.has('authorization')) return receive(req);
  const auth = await verifyAdminAuth(['requests']);
  if (!auth.authorized || !auth.user) return empty(403);
  const input = schema.safeParse(await req.json().catch(() => null));
  if (!input.success) return empty(400);
  const body = input.data;
  if (body.action === 'resolve') {
    const { data, error } = await supabase
      .from('office_calls')
      .update({ resolved_at: new Date().toISOString(), actor: auth.user.email })
      .eq('id', body.id)
      .is('resolved_at', null)
      .select('id')
      .maybeSingle();
    return empty(error ? 503 : data ? 204 : 409);
  }
  return add(body.phone, { id: body.id, actor: auth.user.email });
}
async function add(
  raw: string,
  fields: { id?: string; actor: string; external_id?: string; occurred_at?: string },
) {
  const phone = raw.replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) % 16)).replace(/[^0-9]/g, '');
  const key = phoneKey(phone);
  if (
    phone.length > 17 ||
    key.length < 7 ||
    key.length > 15 ||
    isBlacklisted(await getBlacklistKeys({ strict: true }), phone)
  )
    return empty(400);
  const dial = raw.startsWith('+') ? '+' + phone : phone;
  const { error } = await supabase.from('office_calls').insert({ ...fields, phone: dial, chat_key: key });
  return empty(error?.code === '23505' ? 204 : error ? 503 : 201);
}

async function receive(req: Request) {
  const token = /^Bearer ([a-zA-Z0-9_-]{43})$/.exec(req.headers.get('authorization') || '')?.[1];
  if (!token) return empty(401);
  const { data, error } = await supabase
    .from('office_call_config')
    .select('token_hash,enabled_at')
    .eq('id', 1)
    .maybeSingle();
  if (error) return empty(503);
  if (
    !data ||
    !timingSafeEqual(createHash('sha256').update(token).digest(), Buffer.from(data.token_hash, 'hex'))
  )
    return empty(401);
  const parsed = incoming.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return empty(400);
  const { phone, id, occurredAt } = parsed.data;
  const time = Date.parse(occurredAt);
  if (time < Date.parse(data.enabled_at) || time > Date.now() + 60000) return empty(400);
  return add(phone, { actor: 'telephony', external_id: id, occurred_at: occurredAt });
}
