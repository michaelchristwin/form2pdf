import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeFormData,
  validateField,
  validateForm,
} from '../shared/validation.js';
import { ALL_FIELDS, blankFormData } from '../shared/form-spec.js';
import { sampleForm } from './helpers.js';

const TODAY = new Date(2026, 11, 28);
const OPTIONS = { today: TODAY };

/** A valid fixed-date fixture, independent of the real clock. */
function validForm(overrides = {}) {
  return sampleForm({
    expenseDate: '12/12/2026',
    signatureDate: '12/28/2026',
    ...overrides,
  });
}

test('accepts a complete valid form and returns sanitized data', () => {
  const result = validateForm(
    {
      ...validForm({ employeeId: 'ml-2048', signature: 'jordan ellis' }),
      unknownField: 'should be dropped',
      valid: true,
    },
    OPTIONS,
  );

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, {});
  assert.equal(result.data.employeeId, 'ML-2048');
  assert.equal(result.data.signature, 'jordan ellis');
  assert.equal('unknownField' in result.data, false);
  assert.equal('valid' in result.data, false);
});

test('trims strings, normalizes dates and reflows description line endings', () => {
  const result = validateForm(
    {
      ...validForm(),
      fullName: '  Jordan Ellis  ',
      email: '  jordan@marlow.studio ',
      merchant: '  Amtrak  ',
      amount: ' 1,234.5 ',
      expenseDate: '12/1/2026',
      signatureDate: '12282026',
      description: 'Line one\r\nLine two with detail\rLine three.',
    },
    OPTIONS,
  );

  assert.equal(result.valid, true);
  assert.equal(result.data.fullName, 'Jordan Ellis');
  assert.equal(result.data.email, 'jordan@marlow.studio');
  assert.equal(result.data.merchant, 'Amtrak');
  assert.equal(result.data.amount, '1,234.5');
  assert.equal(result.data.expenseDate, '12/01/2026');
  assert.equal(result.data.signatureDate, '12/28/2026');
  assert.equal(result.data.description, 'Line one\nLine two with detail\nLine three.');
});

test('sanitizeFormData coerces checkboxes strictly and ignores non-object input', () => {
  assert.equal(sanitizeFormData({ certify: true }).certify, true);
  assert.equal(sanitizeFormData({ certify: 'true' }).certify, false);
  assert.equal(sanitizeFormData({ certify: 1 }).certify, false);
  assert.equal(sanitizeFormData({}).certify, false);
  assert.equal(sanitizeFormData(null).fullName, '');
  assert.equal(sanitizeFormData([]).email, '');
  assert.equal(sanitizeFormData('nope').amount, '');
});

test('an empty form reports every field as required (signing date is pre-filled)', () => {
  const result = validateForm(blankFormData(new Date(2026, 11, 28)), OPTIONS);
  assert.equal(result.valid, false);
  assert.equal(Object.keys(result.errors).length, 13);
  assert.equal('signatureDate' in result.errors, false);
  assert.equal(result.errors.fullName, 'Enter your full name.');
  assert.equal(result.errors.employeeId, 'Enter your employee ID.');
  assert.equal(result.errors.certify, 'Please confirm the declaration before continuing.');
  assert.equal(result.errors.signatureDate, undefined);

  const blankDate = validateForm({ ...blankFormData(new Date(2026, 11, 28)), signatureDate: '' }, OPTIONS);
  assert.equal(Object.keys(blankDate.errors).length, 14);
  assert.equal(blankDate.errors.signatureDate, 'Enter the date signed.');
});

test('validateField returns null for unknown field names', () => {
  assert.equal(validateField('notAField', {}), null);
});

const INVALID_CASES = [
  ['fullName missing', { fullName: '' }, 'fullName', /Enter your full name/],
  ['fullName too short', { fullName: 'J' }, 'fullName', /at least 2 characters/, ['signature']],
  ['fullName with digits', { fullName: 'Jordan 3' }, 'fullName', /letters, spaces, hyphens or apostrophes/, ['signature']],
  ['fullName too long', { fullName: `${'A'.repeat(30)} ${'B'.repeat(30)}` }, 'fullName', /60 characters/, ['signature']],
  ['email missing', { email: '' }, 'email', /Enter your work email/],
  ['email malformed', { email: 'jordan@marlow' }, 'email', /valid email address/],
  ['email with spaces', { email: 'jordan @marlow.studio' }, 'email', /valid email address/],
  ['email too long', { email: `${'a'.repeat(55)}@marlow.studio` }, 'email', /60 characters/],
  ['employeeId missing', { employeeId: '' }, 'employeeId', /Enter your employee ID/],
  ['employeeId too short', { employeeId: 'ML2' }, 'employeeId', /4–16 letters/],
  ['employeeId with underscore', { employeeId: 'ML_2048' }, 'employeeId', /4–16 letters/],
  ['employeeId too long', { employeeId: 'A'.repeat(17) }, 'employeeId', /4–16 letters/],
  ['employeeId trailing hyphen', { employeeId: 'ML-2048-' }, 'employeeId', /4–16 letters/],
  ['department missing', { department: '' }, 'department', /Select your department/],
  ['department not listed', { department: 'Legal' }, 'department', /Select a department from the list/],
  ['manager missing', { manager: '' }, 'manager', /Enter your manager’s name/],
  ['manager with digits', { manager: 'Alex 2' }, 'manager', /letters, spaces, hyphens or apostrophes/],
  ['manager too long', { manager: 'A'.repeat(33) }, 'manager', /32 characters/],
  ['category missing', { category: '' }, 'category', /Select an expense category/],
  ['category not listed', { category: 'Snacks' }, 'category', /Select a category from the list/],
  ['merchant missing', { merchant: '' }, 'merchant', /Enter the merchant or payee/],
  ['merchant too short', { merchant: 'A' }, 'merchant', /at least 2 characters/],
  ['merchant too long', { merchant: 'M'.repeat(61) }, 'merchant', /60 characters/],
  ['expenseDate missing', { expenseDate: '' }, 'expenseDate', /Enter the expense date/],
  ['expenseDate impossible', { expenseDate: '02/30/2026' }, 'expenseDate', /valid date in MM\/DD\/YYYY/],
  ['expenseDate future', { expenseDate: '12/29/2026' }, 'expenseDate', /Expense date can’t be in the future/],
  ['amount missing', { amount: '' }, 'amount', /Enter the expense amount/],
  ['amount negative', { amount: '-5' }, 'amount', /valid amount/],
  ['amount text', { amount: 'abc' }, 'amount', /valid amount/],
  ['amount zero', { amount: '0' }, 'amount', /greater than \$0/],
  ['amount three decimals', { amount: '12.345' }, 'amount', /two decimal places/],
  ['amount too large', { amount: '25000.01' }, 'amount', /can’t exceed \$25,000.00/],
  ['paidWith missing', { paidWith: '' }, 'paidWith', /Select how you paid/],
  ['paidWith not listed', { paidWith: 'Crypto' }, 'paidWith', /payment method from the list/],
  ['description missing', { description: '' }, 'description', /Describe the business purpose/],
  ['description too short', { description: 'Too short' }, 'description', /at least 10 characters/],
  ['description too long', { description: 'x'.repeat(241) }, 'description', /240 characters/],
  ['certify not checked', { certify: false }, 'certify', /confirm the declaration/],
  ['signature missing', { signature: '' }, 'signature', /Add your signature/],
  ['signature too short', { signature: 'J' }, 'signature', /at least 2 characters/],
  ['signature mismatch', { signature: 'Alex Morgan' }, 'signature', /must match your full name/],
  ['signatureDate missing', { signatureDate: '' }, 'signatureDate', /Enter the date signed/],
  ['signatureDate impossible', { signatureDate: '13/01/2026' }, 'signatureDate', /valid date in MM\/DD\/YYYY/],
  ['signatureDate future', { signatureDate: '12/29/2026' }, 'signatureDate', /Signing date can’t be in the future/],
];

for (const [label, override, field, pattern, relatedFields = []] of INVALID_CASES) {
  test(`rejects ${label}`, () => {
    const result = validateForm(validForm(override), OPTIONS);
    assert.equal(result.valid, false);
    // Some fields are coupled (e.g. signature vs. full name), so a bad full
    // name legitimately produces a related signature error too.
    assert.deepEqual(Object.keys(result.errors).sort(), [field, ...relatedFields].sort(), `errors: ${JSON.stringify(result.errors)}`);
    assert.match(result.errors[field], pattern);
  });
}

test('accepts valid values at every documented boundary', () => {
  const cases = [
    ['smallest amount', { amount: '0.01' }],
    ['exact maximum amount', { amount: '25000' }],
    ['comma-formatted maximum', { amount: '25,000.00' }],
    ['four-character employee ID', { employeeId: 'ML-2' }],
  ['four-character alphanumeric employee ID', { employeeId: 'AB12' }],
    ['hyphenated employee ID', { employeeId: 'ML-2048-X' }],
    ['sixteen-character employee ID', { employeeId: 'A'.repeat(16) }],
    ['thirty-two-character manager', { manager: 'M'.repeat(32) }],
    ['ten-character description', { description: 'Ten chars!' }],
    ['maximum description', { description: 'x'.repeat(240) }],
    ['expense date today', { expenseDate: '12/28/2026' }],
    ['signing date today', { signatureDate: '12/28/2026' }],
    ['signature case-insensitive', { signature: 'jordan ellis' }],
    ['name with apostrophe and hyphen', { fullName: "Anne-Marie O'Neil", signature: "anne-marie o'neil" }],
    ['name with period', { fullName: 'Jordan A. Ellis', signature: 'Jordan A. Ellis' }],
  ];

  for (const [label, override] of cases) {
    const result = validateForm(validForm(override), OPTIONS);
    assert.equal(result.valid, true, `${label}: ${JSON.stringify(result.errors)}`);
  }
});

test('signature matching ignores case and repeated spaces', () => {
  const result = validateForm(
    validForm({ fullName: 'Jordan  Ellis', signature: 'jordan   ellis' }),
    OPTIONS,
  );
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, {});

  const mismatch = validateForm(
    validForm({ fullName: 'Jordan Ellis', signature: 'Jordan Ellis-Smith' }),
    OPTIONS,
  );
  assert.equal(mismatch.errors.signature, 'Your signature must match your full name above.');
});

test('form field list and validation stay in sync', () => {
  for (const field of ALL_FIELDS) {
    const result = validateForm(validForm({ [field.name]: field.type === 'checkbox' ? false : '' }), OPTIONS);
    assert.ok(result.errors[field.name], `expected a validation error for ${field.name}`);
  }
});
