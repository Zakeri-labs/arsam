// Oman observes UTC+04:00 all year. datetime-local has no offset of its own.
export function muscatMinute(ms: number) {
  return new Date(ms + 4 * 3600000).toISOString().slice(0, 16);
}

export function timerInstant(value: string) {
  if (!/^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return null;
  const ms = Date.parse(value + ':00+04:00');
  return Number.isFinite(ms) && muscatMinute(ms) === value ? ms : null;
}

export function remaining(ms: number) {
  if (ms <= 0) return 'مهلت تایمر تمام شد';
  const seconds = Math.ceil(ms / 1000);
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
  return (days ? days.toLocaleString('fa-IR') + ' روز و ' : '') + clock;
}
