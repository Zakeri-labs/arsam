import { analyzeNext } from './office-analysis';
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
  try {
    for (let i=0; i<3 && until-Date.now()>18_000; i++) {
      if (!await analyzeNext(until)) break;
    }
  } catch {
    console.error('WhatsApp case processing failed');
    return false;
  }
  return voice && documents;
}
