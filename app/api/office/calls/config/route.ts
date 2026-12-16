import { createHash, randomBytes } from 'node:crypto';
import { requireSuperadmin } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
const headers = { 'Cache-Control': 'no-store' };
export async function GET() {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  const { data, error } = await supabase
    .from('office_call_config')
    .select('enabled_at')
    .eq('id', 1)
    .maybeSingle();
  return error ? new Response(null, { status: 503 }) : Response.json({ active: !!data }, { headers });
}
export async function POST(req: Request) {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  if (!req.headers.get('content-type')?.startsWith('application/json'))
    return new Response(null, { status: 415 });
  const body = await req.json().catch(() => null);
  if (body?.action !== 'disable' && body?.action !== 'rotate') return new Response(null, { status: 400 });
  const token = randomBytes(32).toString('base64url');
  const disable = body.action === 'disable';
  const table = supabase.from('office_call_config');
  const { error } = disable
    ? await table.delete().eq('id', 1)
    : await table.upsert({
        id: 1,
        token_hash: createHash('sha256').update(token).digest('hex'),
        enabled_at: new Date().toISOString(),
      });
  if (error) return new Response(null, { status: 503 });
  return Response.json({ active: !disable, token: disable ? null : token }, { headers });
}
