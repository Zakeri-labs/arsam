import { supabase } from './supabase';

const fields = 'voice_since,document_since,processing_revision';
type Row = { voice_since: string | null; document_since: string | null; processing_revision: number };

function settings(row: Row) {
  return {
    voice: row.voice_since ? new Date(row.voice_since).toISOString() : null,
    documents: row.document_since ? new Date(row.document_since).toISOString() : null,
    revision: row.processing_revision,
    configured: Boolean(process.env.OPENAI_API_KEY?.trim()),
  };
}

export async function readSettings() {
  const { data, error } = await supabase.from('whatsapp_sync').select(fields).eq('id', 1).single();
  if (error || !data) throw new Error('Cannot read WhatsApp processing settings');
  return settings(data);
}

export async function saveSettings(voice: string | null, documents: string | null, revision: number) {
  const { data, error } = await supabase.from('whatsapp_sync')
    .update({ activate_on_release: false, voice_since: voice, document_since: documents, processing_revision: revision + 1 })
    .eq('id', 1).eq('processing_revision', revision).select(fields).maybeSingle();
  if (error) throw new Error('Cannot save WhatsApp processing settings');
  return data ? settings(data) : null;
}

// A failed settings lookup must never authorize a new external submission.
export async function activeStarts() {
  if (!process.env.OPENAI_API_KEY?.trim()) return null;
  try {
    return await readSettings();
  } catch {
    console.error('WhatsApp processing settings unavailable');
    return null;
  }
}
