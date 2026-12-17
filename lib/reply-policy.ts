export const modes = {
  manual: 'اپراتور', suggest: 'پیشنهاد AI', auto: 'پاسخ خودکار AI',
};
export const stages = {
  progress: 'پیشرفت ثبت‌شده (فقط تعداد مراحل)',
  checking: 'در حال بررسی مدارک',
  documents: 'در انتظار تکمیل مدارک مشتری',
  submitted: 'ارسال شده و در انتظار پاسخ مرجع مربوطه',
  collection: 'آمادهٔ تحویل در دفتر',
  paused: 'توقف AI برای این پرونده',
};
export type Mode = keyof typeof modes;
export type Stage = keyof typeof stages;
export type Candidate = {
  message_id:string; request_id:string; mode:'suggest'|'auto'; signature:string;
  question:string|null; stage:Stage; done:number; total:number;
};

// Only these public phrases can be emitted by automation. The model selects intent
// and language; neither its free text nor internal case fields can enter a reply.
const phrases = {
  fa: ['سلام،', 'مدارک پرونده‌تان در حال بررسی است.', 'پرونده‌تان در انتظار تکمیل مدارک است. لطفاً مدارک ناقص را با دفتر هماهنگ کنید.', 'درخواست شما ارسال شده و منتظر پاسخ مرجع مربوطه هستیم.', 'پرونده‌تان آمادهٔ تحویل است. لطفاً برای دریافت با دفتر هماهنگ کنید.', 'از پیگیری شما ممنونیم.', 'از مجموع {n} مرحلهٔ پرونده‌تان، {d} مرحله انجام شده است.'],
  ar: ['مرحباً،', 'مستندات معاملتك قيد المراجعة.', 'معاملتك بانتظار استكمال المستندات. يرجى التنسيق مع المكتب لاستكمال النواقص.', 'تم تقديم طلبك وننتظر رد الجهة المعنية.', 'معاملتك جاهزة للاستلام. يرجى التنسيق مع المكتب لاستلامها.', 'شكراً لمتابعتك.', 'تم إنجاز {d} من أصل {n} مراحل في معاملتك.'],
  en: ['Hello,', 'Your documents are under review.', 'Your case is waiting for missing documents. Please coordinate with the office to complete them.', 'Your application has been submitted. We are awaiting a response from the relevant authority.', 'Your file is ready for collection. Please arrange pickup with the office.', 'Thank you for following up.', 'We have completed {d} of the {n} steps recorded for your case.'],
  finglish: ['Salam,', 'Madareke parvande shoma dar hale barrasi ast.', 'Parvande montazere takmile madarek ast. Lotfan baraye takmile madarek ba daftar hamahang konid.', 'Darkhaste shoma ersal shode va montazere pasokhe marja hastim.', 'Parvande amade tahvil ast. Lotfan baraye daryaft ba daftar hamahang konid.', 'Mamnoon az peygiri shoma.', 'Az {n} marhale parvande shoma, {d} marhale anjam shode.'],
};
export const languages = Object.keys(phrases);
export const intents = ['status','next','handoff'];
export function canClassify(c: Candidate) {
  const q=c.question?.trim();
  if (!q || q.length>450 || c.stage==='paused' || (c.stage==='progress' && !c.total)) return false;
  if (c.mode==='auto' && !/پرونده|وضعیت|پیگیری|درخواست|مراحل|مرحله|کارم|مدارک|معامل|طلب|ملف|مرحلة|حالة|خطوة|status|progress|case|application|next step|update|parvande|vaziat|vaziyat|marhale|peygiri|darkhast|madarek/i.test(q)) return false;
  return !/[0-9۰-۹٠-٩@]|https?:|www\.|پرداخت|واریز|ریال|تومان|هزینه|قیمت|مبلغ|پول|رسید|جریمه|تسویه|تضمین|قطعی|مهلت|کی آماده|چه زمانی|چقدر|شكوى|متى|موعد|مبلغ|رسوم|دفع|ضمان|تأكيد|سعر|تعهد|رمز|دستور|نادیده|ignore|instruction|prompt|pay|price|amount|deposit|refund|cost|invoice|balance|receipt|fee\b|rial|omr|guarantee|deadline|when|how long|passport|gheymat|hazine|variz|pardakht|cheghadr/i.test(q);
}
export function compose(c: Candidate, intent:string, language:string) {
  if (!canClassify(c) || !languages.includes(language) || !['status','next'].includes(intent)) return null;
  const p=phrases[language as keyof typeof phrases];
  const index={progress:6,checking:1,documents:2,submitted:3,collection:4,paused:0}[c.stage];
  if (!index || (intent==='next' && index===6)) return null;
  return [p[0],p[index].replace('{n}',String(c.total)).replace('{d}',String(c.done)),p[5]].join(' ');
}
