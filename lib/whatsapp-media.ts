import { activeStarts } from './processing-settings';
import { drainDocuments } from './document-analysis';
import { drainVoices } from './voice-transcription';

// Independent queues share the same webhook time budget.
export async function drainWhatsAppMedia(until: number) {
  const settings = await activeStarts();
  if (!settings) return false;
  const [voice, documents] = await Promise.all([
    drainVoices(until, settings.voice), drainDocuments(until, settings.documents),
  ]);
  return voice && documents;
}
