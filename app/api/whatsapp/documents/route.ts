import { after } from 'next/server';
import { requireAdmin } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
import { activeStarts } from '@/lib/processing-settings';
import { drainDocuments } from '@/lib/document-analysis';

export const maxDuration = 60;

export async function PUT(request: Request) {
  const denied = await requireAdmin(['requests', 'customers']);
  if (denied) return denied;
  const since = (await activeStarts())?.documents;
  if (!since) return new Response(null, { status: 503 });
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== 'string' || !body.id || body.id.length > 200) return new Response(null, { status: 400 });
  const { data, error } = await supabase.from('whatsapp_messages')
    .update({ document_attempts: 0, document_retry_at: null, document_claim: null })
    .eq('id', body.id).eq('from_me', false).in('kind', ['image', 'document'])
    .is('document_result', null).gte('sent_at', since).gte('document_attempts', 3)
    .lte('document_retry_at', new Date().toISOString()).select('id').maybeSingle();
  if (error || !data) return new Response(null, { status: error ? 503 : 409 });
  after(async () => { await drainDocuments(Date.now() + 50_000); });
  return new Response(null, { status: 204 });
}
