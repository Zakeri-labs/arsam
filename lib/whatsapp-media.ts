import { drainDocuments } from './document-analysis';
import { drainVoices } from './voice-transcription';

// Independent queues share the same webhook time budget.
export async function drainWhatsAppMedia(until: number) {
  const [voice, documents] = await Promise.all([drainVoices(until), drainDocuments(until)]);
  return voice && documents;
}
