import { z } from 'zod';

export const documentKinds = {
  passport: 'گذرنامه', residence: 'کارت اقامت', visa: 'ویزا', receipt: 'رسید پرداخت',
  invoice: 'فاکتور', contract: 'قرارداد', registration: 'ثبت شرکت', correspondence: 'مکاتبه یا اسکرین‌شات',
  other: 'سایر تصاویر و مدارک', unreadable: 'ناخوانا',
};

export const documentLabels = {
  holder: 'نام صاحب مدرک', number: 'شماره مدرک', company: 'نام شرکت',
  issued: 'تاریخ صدور', expires: 'تاریخ انقضا', amount: 'مبلغ', currency: 'ارز',
  paidOn: 'تاریخ پرداخت', reference: 'شماره پیگیری', notes: 'نیاز به بررسی',
};

const kinds = Object.keys(documentKinds) as [keyof typeof documentKinds, ...(keyof typeof documentKinds)[]];
const fields = Object.keys(documentLabels) as (keyof typeof documentLabels)[];
const nullable = z.string().trim().max(300).nullable().transform(value=>value||null);
export const documentSchema = z.object({
  kind: z.enum(kinds),
  summary: z.string().trim().min(1).max(800),
  ...Object.fromEntries(fields.map(key => [key, nullable])) as Record<keyof typeof documentLabels, typeof nullable>,
}).strict();
export type DocumentResult = z.infer<typeof documentSchema>;

export const documentFormat = {
  type: 'json_schema', name: 'office_document', strict: true,
  schema: {
    type: 'object', additionalProperties: false, required: ['kind', 'summary', ...fields],
    properties: {
      kind: { type: 'string', enum: kinds }, summary: { type: 'string' },
      ...Object.fromEntries(fields.map(key => [key, { type: ['string', 'null'] }])),
    },
  },
};
