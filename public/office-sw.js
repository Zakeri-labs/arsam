self.addEventListener('push', event => {
  const test = event.data?.json()?.test === true;
  event.waitUntil(self.registration.showNotification('دفتر ابوآرسام', {
    body: test ? 'اعلان آزمایشی با موفقیت دریافت شد.' : 'برای بررسی اولویت تماس‌ها و مهلت‌های امروز، پنل دفتر را باز کنید.',
    icon: '/admin-icon-192.png', dir: 'rtl', lang: 'fa', tag: test ? 'office-test' : 'office-daily'
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/admin'));
});
