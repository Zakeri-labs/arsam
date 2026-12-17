'use client';
import { useState, useEffect } from 'react';
import { toast } from 'sonner';
const url = '/api/office/push';
async function post(action: string, sub: PushSubscription) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...sub.toJSON(), action }),
  });
  if (!r.ok) throw Error();
  return r;
}
const button = 'rounded-lg border border-gold/50 text-gold px-3 py-2 disabled:opacity-50';
export default function OfficePush() {
  const [state, setState] = useState<'loading' | 'unsupported' | 'on' | 'off'>('loading');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      setState('unsupported');
      return;
    }
    void (async () => {
      const reg = await navigator.serviceWorker.getRegistration('/admin');
      const sub = await reg?.pushManager.getSubscription();
      setState(sub && (await (await post('status', sub)).json()).active ? 'on' : 'off');
    })().catch(() => setState('off'));
  }, []);
  async function change(action: 'subscribe' | 'unsubscribe' | 'test') {
    setBusy(true);
    try {
      if (action === 'subscribe' && (await Notification.requestPermission()) !== 'granted') {
        toast.error('دسترسی اعلان را در تنظیمات مرورگر فعال کنید.');
        return;
      }
      await navigator.serviceWorker.register('/office-sw.js', { scope: '/admin' });
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (action === 'subscribe') {
        const r = await fetch(url, { cache: 'no-store' });
        if (!r.ok) throw Error();
        const { publicKey } = await r.json();
        sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
      }
      if (!sub) {
        setState('off');
        return;
      }
      await post(action, sub);
      if (action === 'unsubscribe') await sub.unsubscribe();
      setState(action === 'unsubscribe' ? 'off' : 'on');
      toast.success(
        action === 'test'
          ? 'درخواست اعلان آزمایشی پذیرفته شد'
          : action === 'subscribe'
            ? 'اعلان فعال شد'
            : 'اعلان خاموش شد',
      );
    } catch {
      toast.error('اتصال اعلان انجام نشد. مجوز مرورگر و اتصال اینترنت را بررسی کنید.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 border-t border-white/10 pt-4">
      <h4 className="font-bold text-gold">اعلان روزانه روی همین دستگاه</h4>
      <p>
        در ساعت گزارش ذخیره‌شده، مستقل از واتساپ، یادآوری باز کردن پنل ارسال می‌شود. اعلان شامل مشخصات مشتری
        نیست.
      </p>
      {state === 'unsupported' ? (
        <p>
          اعلان در این مرورگر در دسترس نیست. در آیفون، پنل را به صفحه اصلی اضافه کنید و از همان‌جا باز کنید.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || state === 'loading'}
            className={button}
            onClick={() => change(state === 'on' ? 'unsubscribe' : 'subscribe')}
          >
            {state === 'on' ? 'غیرفعال کردن اعلان' : 'فعال کردن اعلان'}
          </button>
          {state === 'on' && (
            <button type="button" className={button} disabled={busy} onClick={() => change('test')}>
              تست اعلان این دستگاه
            </button>
          )}
        </div>
      )}
    </div>
  );
}
