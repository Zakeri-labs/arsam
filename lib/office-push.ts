import webpush from 'web-push';
import { supabase } from './supabase';
import { resolveSessionUser } from './admin-users';
import { day } from './office';
import { officeConfig } from './office-analysis';

export function validEndpoint(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      u.href === endpoint &&
      /^(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*push[.]apple[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com)$/.test(
        u.hostname,
      )
    );
  } catch {
    return false;
  }
}

export async function vapid() {
  const read = () => supabase.from('office_vapid').select('public_key,private_key').eq('id', 1).maybeSingle();
  const first = await read();
  if (first.error) throw Error('key unavailable');
  if (first.data) return first.data;
  const pair = webpush.generateVAPIDKeys();
  const { error } = await supabase
    .from('office_vapid')
    .insert({ id: 1, public_key: pair.publicKey, private_key: pair.privateKey });
  if (error && error.code !== '23505') throw Error('key unavailable');
  const { data } = await read();
  if (!data) throw Error('key unavailable');
  return data;
}
type Device = { endpoint: string; keys: { auth: string; p256dh: string }; owner_email: string };
export async function deliverPush(d: Device, test: boolean) {
  if (!validEndpoint(d.endpoint)) throw Error('endpoint');
  const keys = await vapid();
  try {
    await webpush.sendNotification({ endpoint: d.endpoint, keys: d.keys }, JSON.stringify({ test }), {
      TTL: 3600,
      timeout: 9000,
      vapidDetails: {
        subject: 'https://www.abuarsam.com',
        publicKey: keys.public_key,
        privateKey: keys.private_key,
      },
    });
  } catch (e) {
    if ([404, 410].includes((e as { statusCode?: number }).statusCode || 0)) {
      await supabase
        .from('office_devices')
        .delete()
        .eq('endpoint', d.endpoint)
        .eq('owner_email', d.owner_email);
    }
    throw Error('push failed');
  }
}

export async function dailyPush() {
  const { options } = await officeConfig();
  if (new Date(Date.now() + 14400000).getUTCHours() !== options.hour) return;
  const today = day();
  const { data, error } = await supabase
    .from('office_devices')
    .select('endpoint,keys,owner_email')
    .or('last_day.is.null,last_day.lt.' + today);
  if (error) throw error;
  const results = await Promise.allSettled(
    data.map(async (device) => {
      if ((await resolveSessionUser(device.owner_email, 0))?.role !== 'superadmin') return;
      const claim = await supabase
        .from('office_devices')
        .update({ last_day: today })
        .eq('endpoint', device.endpoint)
        .eq('owner_email', device.owner_email)
        .or('last_day.is.null,last_day.lt.' + today)
        .select('endpoint')
        .maybeSingle();
      if (claim.error) throw claim.error;
      if (claim.data) await deliverPush(device, false);
    }),
  );
  if (results.some((r) => r.status === 'rejected')) throw Error('daily push failed');
}
