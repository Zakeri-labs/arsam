// Run with tsc scripts/check-customer-cases.ts --outDir .next/check-cases --skipLibCheck --target es2020 --module commonjs
// then node .next/check-cases/scripts/check-customer-cases.js
import { strict as assert } from 'node:assert';
import { customerDirectory } from '../lib/customer-cases';

const chat = { chatKey: '91234567', phone: '96891234567', name: 'Ali', lastAt: '2026-12-10', count: 9 };
const web = { id: '1', serviceTitle: 'visa', name: 'علی', phone: '+۹۶۸ ۹۱۲۳۴۵۶۷', createdAt: '2026-12-01' };
const visit = { ...web, name: '91234567', phone: '91234567', id: '2', createdAt: '2026-12-03' };
const [only] = customerDirectory([], [chat]);
assert.equal(only.requests.length, 0);
assert.equal(only.name, 'Ali');
assert.equal(only.firstSeen, null);
const merged = customerDirectory([web, visit], [chat, { ...chat, count: 8, lastAt: '2026-12-09' }]);
assert.equal(merged.length, 1);
assert.equal(merged[0].name, web.name);
assert.equal(merged[0].chat?.count, 9);
assert.equal(merged[0].lastSeen, chat.lastAt);
assert.equal(merged[0].firstSeen, web.createdAt);
assert.deepEqual(merged[0].requests.map(r => r.id), ['2', '1']);
assert.equal(customerDirectory([visit], [chat])[0].name, 'Ali');
assert.equal(customerDirectory([web], [])[0].phone, web.phone);
assert.equal(customerDirectory([{ ...web, phone: '۰۹۱۲۳۴۵۶۷۸۹' }, { ...visit, phone: '00989123456789' }], []).length, 1);
assert.equal(customerDirectory([{ ...web, phone: '+97191234567' }], [chat]).length, 2);
assert.equal(customerDirectory([{ ...web, phone: '' }, { ...visit, phone: '-' }], []).length, 2);
assert.equal(customerDirectory([], [{ ...chat, chatKey: '123' }]).length, 0);
console.log('Customer directory checks passed');
