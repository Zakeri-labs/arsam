import { supabase } from './supabase';

// Standard API rates in USD, stored per response so future changes do not reprice prior calls.
// https://developers.openai.com/api/docs/models/gpt-transcribe
// https://developers.openai.com/api/docs/models/gpt-4.1-mini
type Stage = 'voice' | 'document' | 'analysis';
type Usage = {
  seconds?: number;
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: { cached_tokens?: number };
};
export function price(stage: Stage, usage?: Usage) {
  const seconds = usage?.seconds;
  if (stage === 'voice')
    return {
      stage,
      model: 'gpt-transcribe',
      seconds: seconds ?? null,
      usd: seconds == null ? null : (seconds * 0.0045) / 60,
    };
  const input = usage?.input_tokens,
    output = usage?.output_tokens,
    cached = usage?.input_tokens_details?.cached_tokens ?? 0;
  return {
    stage,
    model: 'gpt-4.1-mini',
    input_tokens: input ?? null,
    cached_tokens: cached,
    output_tokens: output ?? null,
    usd:
      input == null || output == null ? null : ((input - cached) * 0.4 + cached * 0.1 + output * 1.6) / 1e6,
  };
}
export async function trackUsage(stage: Stage, usage?: Usage) {
  try {
    const row: Record<string, string | number | null | undefined> = price(stage, usage);
    const { error } = await supabase.from('office_usage').insert(row).abortSignal(AbortSignal.timeout(2500));
    if (error) throw error;
  } catch {
    console.warn('Usage metric unavailable', stage);
  }
}
