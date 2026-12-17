import { requireSuperadmin } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
import { optionsSchema } from '@/lib/office';
import { officeConfig } from '@/lib/office-analysis';

export async function GET() {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  return Response.json(await officeConfig(), { headers: { 'Cache-Control': 'no-store' } });
}
export async function PUT(req: Request) {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  const input = await req.json().catch(() => null);
  const options = optionsSchema.safeParse(input?.options);
  if (
    !options.success ||
    !Number.isSafeInteger(input.revision) ||
    !['keep', 'now', 'off'].includes(input.mode) ||
    (options.data.pendingAlerts && options.data.alerts) ||
    ((options.data.pendingAlerts || options.data.alerts) && (!options.data.manager || !options.data.template || options.data.hour > 20))
  )
    return new Response(null, { status: 400 });
  const { data, error } = await supabase
    .from('whatsapp_sync')
    .update({
      office_options: options.data,
      office_revision: input.revision + 1,
      activate_on_release: false,
      ...(input.mode === 'keep'
        ? {}
        : { analysis_since: input.mode === 'off' ? null : new Date().toISOString() }),
    })
    .eq('id', 1)
    .eq('office_revision', input.revision)
    .select('id')
    .maybeSingle();
  if (error || !data) return new Response(null, { status: error ? 503 : 409 });
  return Response.json(await officeConfig());
}
