import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_FIELDS,
  FIELD_BY_NAME,
  FORM_META,
  REFERENCE_PATTERN,
  blankFormData,
  fitClassFor,
  formatAmount,
  formatDate,
  fromIsoDate,
  generateReference,
  isValidReference,
  normalizeDateString,
  parseAmount,
  parseDateString,
  toIsoDate,
} from '../shared/form-spec.js';

test('form spec describes 14 fields across three groups', () => {
  assert.equal(ALL_FIELDS.length, 14);
  assert.deepEqual(
    ALL_FIELDS.map((field) => field.name),
    [
      'fullName',
      'email',
      'employeeId',
      'department',
      'manager',
      'category',
      'merchant',
      'expenseDate',
      'amount',
      'paidWith',
      'description',
      'certify',
      'signature',
      'signatureDate',
    ],
  );
  assert.equal(FIELD_BY_NAME.description.maxLength, FORM_META.descriptionMax);
  assert.equal(new Set(ALL_FIELDS.map((field) => field.name)).size, 14);
});

test('formatDate, toIsoDate and fromIsoDate convert local dates', () => {
  const date = new Date(2026, 0, 5);
  assert.equal(formatDate(date), '01/05/2026');
  assert.equal(toIsoDate(date), '2026-01-05');
  assert.equal(fromIsoDate('2026-01-05'), '01/05/2026');
  assert.equal(fromIsoDate('not-a-date'), '');
  assert.equal(fromIsoDate(''), '');
});

test('normalizeDateString accepts friendly entries and rejects impossible dates', () => {
  assert.equal(normalizeDateString('12/12/2026'), '12/12/2026');
  assert.equal(normalizeDateString('1/2/2026'), '01/02/2026');
  assert.equal(normalizeDateString('  8/9/2026  '), '08/09/2026');
  assert.equal(normalizeDateString('12012026'), '12/01/2026');
  assert.equal(normalizeDateString('02292024'), '02/29/2024');
  assert.equal(normalizeDateString('02/29/2025'), null);
  assert.equal(normalizeDateString('02/30/2026'), null);
  assert.equal(normalizeDateString('13/01/2026'), null);
  assert.equal(normalizeDateString('00/10/2026'), null);
  assert.equal(normalizeDateString('12/12/26'), null);
  assert.equal(normalizeDateString('2026-12-12'), null);
  assert.equal(normalizeDateString(''), null);
  assert.equal(normalizeDateString(null), null);
});

test('parseDateString returns local dates for valid values only', () => {
  const date = parseDateString('1/2/2026');
  assert.ok(date instanceof Date);
  assert.equal(date.getFullYear(), 2026);
  assert.equal(date.getMonth(), 0);
  assert.equal(date.getDate(), 2);
  assert.equal(parseDateString('02/30/2026'), null);
  assert.equal(parseDateString(''), null);
});

test('parseAmount and formatAmount handle currency strings', () => {
  assert.equal(parseAmount('248.5'), 248.5);
  assert.equal(parseAmount('1,234.50'), 1234.5);
  assert.equal(parseAmount('$24'), 24);
  assert.equal(parseAmount('  18.9  '), 18.9);
  assert.equal(parseAmount('0'), 0);
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('abc'), null);
  assert.equal(parseAmount('1.2.3'), null);
  assert.equal(parseAmount('-5'), null);
  assert.equal(parseAmount(null), null);

  assert.equal(formatAmount(1234.5), '1,234.50');
  assert.equal(formatAmount('1234.5'), '1,234.50');
  assert.equal(formatAmount(0), '0.00');
  assert.equal(formatAmount(24999.99), '24,999.99');
  assert.equal(formatAmount('abc'), '');
  assert.equal(formatAmount(null), '');
});

test('generateReference produces valid, predictable references', () => {
  const date = new Date(2026, 5, 1);
  assert.equal(generateReference(date, () => 0), 'ER-2026-AAAAA');
  assert.equal(generateReference(date, () => 0.999999), 'ER-2026-99999');

  const reference = generateReference(date);
  assert.match(reference, REFERENCE_PATTERN);
  assert.equal(isValidReference(reference), true);
});

test('isValidReference enforces the ER-YYYY-XXXXX format', () => {
  assert.equal(isValidReference('ER-2026-AB12C'), true);
  assert.equal(isValidReference('er-2026-AB12C'), false);
  assert.equal(isValidReference('ER-26-AB12C'), false);
  assert.equal(isValidReference('ER-2026-AB12'), false);
  assert.equal(isValidReference('ER-2026-ab12c'), false);
  assert.equal(isValidReference('ER-2026-AB12!'), false);
  assert.equal(isValidReference(null), false);
  assert.equal(isValidReference(123), false);
});

test('fitClassFor steps long single-line values down by length', () => {
  assert.equal(fitClassFor('fullName', 'x'.repeat(36)), '');
  assert.equal(fitClassFor('fullName', 'x'.repeat(37)), 'fit-md');
  assert.equal(fitClassFor('fullName', 'x'.repeat(44)), 'fit-md');
  assert.equal(fitClassFor('fullName', 'x'.repeat(45)), 'fit-sm');
  assert.equal(fitClassFor('fullName', 'x'.repeat(54)), 'fit-sm');
  assert.equal(fitClassFor('fullName', 'x'.repeat(55)), 'fit-xs');

  assert.equal(fitClassFor('manager', 'x'.repeat(24)), '');
  assert.equal(fitClassFor('manager', 'x'.repeat(25)), 'fit-md');
  assert.equal(fitClassFor('manager', 'x'.repeat(28)), 'fit-md');
  assert.equal(fitClassFor('manager', 'x'.repeat(29)), 'fit-sm');

  assert.equal(fitClassFor('signature', 'x'.repeat(36)), '');
  assert.equal(fitClassFor('signature', 'x'.repeat(37)), 'fit-md');
  assert.equal(fitClassFor('signature', 'x'.repeat(42)), 'fit-md');
  assert.equal(fitClassFor('signature', 'x'.repeat(43)), 'fit-sm');
  assert.equal(fitClassFor('signature', 'x'.repeat(48)), 'fit-sm');
  assert.equal(fitClassFor('signature', 'x'.repeat(49)), 'fit-xs');

  assert.equal(fitClassFor('email', 'x'.repeat(60)), 'fit-xs');
  assert.equal(fitClassFor('employeeId', 'x'.repeat(16)), '');
  assert.equal(fitClassFor('unknown', 'x'.repeat(60)), '');
});

test('blankFormData pre-fills only the signing date with today', () => {
  const data = blankFormData(new Date(2026, 11, 28));
  assert.deepEqual(Object.keys(data).sort(), ALL_FIELDS.map((field) => field.name).sort());
  assert.equal(data.signatureDate, '12/28/2026');
  assert.equal(data.certify, false);
  for (const field of ALL_FIELDS) {
    if (field.name === 'signatureDate' || field.type === 'checkbox') continue;
    assert.equal(data[field.name], '');
  }
});
