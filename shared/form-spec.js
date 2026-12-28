/**
 * Single source of truth for the expense reimbursement form.
 * Shared by the browser (interactive form + summary) and the server (PDF).
 */

export const COMPANY = {
  name: 'Marlow Studio',
  department: 'Finance & Operations',
  email: 'finance@marlow.studio',
};

export const FORM_META = {
  id: 'ER-01',
  title: 'Expense reimbursement',
  revision: 'Rev. 12/2026',
  maxAmount: 25000,
  descriptionMax: 240,
  datePlaceholder: 'MM/DD/YYYY',
};

export const OPTIONS = {
  departments: ['Design', 'Engineering', 'Finance', 'Marketing', 'Operations', 'People', 'Product', 'Sales'],
  categories: ['Travel', 'Meals & entertainment', 'Software & subscriptions', 'Equipment', 'Office supplies', 'Professional development', 'Other'],
  paymentMethods: ['Personal card', 'Personal bank transfer', 'Cash', 'Other'],
};

export const GROUPS = [
  {
    id: 'claimant',
    number: '01',
    title: 'Claimant',
    fields: [
      {
        name: 'fullName',
        label: 'Full name',
        type: 'text',
        span: 6,
        placeholder: 'Jordan Ellis',
        autocomplete: 'name',
        maxLength: 60,
        fit: 'wide',
      },
      {
        name: 'email',
        label: 'Work email',
        type: 'email',
        span: 6,
        placeholder: 'jordan@marlow.studio',
        autocomplete: 'email',
        maxLength: 60,
        fit: 'wide',
      },
      {
        name: 'employeeId',
        label: 'Employee ID',
        type: 'text',
        span: 4,
        placeholder: 'ML-2048',
        maxLength: 16,
        uppercase: true,
      },
      {
        name: 'department',
        label: 'Department',
        type: 'select',
        span: 4,
        placeholder: 'Select department',
        optionsKey: 'departments',
      },
      {
        name: 'manager',
        label: 'Manager',
        type: 'text',
        span: 4,
        placeholder: 'Alex Morgan',
        maxLength: 32,
        fit: 'compact',
      },
    ],
  },
  {
    id: 'expense',
    number: '02',
    title: 'Expense details',
    fields: [
      {
        name: 'category',
        label: 'Expense category',
        type: 'select',
        span: 6,
        placeholder: 'Select category',
        optionsKey: 'categories',
      },
      {
        name: 'merchant',
        label: 'Merchant or payee',
        type: 'text',
        span: 6,
        placeholder: 'e.g. Blue Bottle Coffee',
        maxLength: 60,
        fit: 'wide',
      },
      {
        name: 'expenseDate',
        label: 'Expense date',
        type: 'date',
        span: 4,
        placeholder: FORM_META.datePlaceholder,
      },
      {
        name: 'amount',
        label: 'Amount (USD)',
        type: 'money',
        span: 4,
        placeholder: '0.00',
        maxLength: 12,
      },
      {
        name: 'paidWith',
        label: 'Paid with',
        type: 'select',
        span: 4,
        placeholder: 'Select method',
        optionsKey: 'paymentMethods',
      },
      {
        name: 'description',
        label: 'Business purpose',
        type: 'textarea',
        span: 12,
        placeholder: 'What was this expense for, and who did it benefit?',
        maxLength: FORM_META.descriptionMax,
        rows: 5,
      },
    ],
  },
  {
    id: 'declaration',
    number: '03',
    title: 'Declaration',
    fields: [
      {
        name: 'certify',
        label: 'Declaration',
        type: 'checkbox',
        span: 12,
        text: 'I confirm these expenses were incurred for Marlow Studio business, are accurate, and that I have retained the original receipts.',
      },
      {
        name: 'signature',
        label: 'Signature',
        type: 'text',
        span: 7,
        placeholder: 'Type your full name',
        maxLength: 60,
        signature: true,
        fit: 'signature',
      },
      {
        name: 'signatureDate',
        label: 'Date signed',
        type: 'date',
        span: 5,
        placeholder: FORM_META.datePlaceholder,
      },
    ],
  },
];

export const ALL_FIELDS = GROUPS.flatMap((group) => group.fields);
export const FIELD_BY_NAME = Object.fromEntries(ALL_FIELDS.map((field) => [field.name, field]));
export const FIELD_GROUPS = Object.fromEntries(GROUPS.map((group) => [group.id, group]));

export const REFERENCE_PATTERN = /^ER-\d{4}-[A-Z0-9]{5}$/;

/**
 * Long single-line values shrink in steps so a field never wraps in the PDF
 * while its <input> stays on one line. Both renderers apply the same class.
 */
export function fitClassFor(fieldOrName, value) {
  const field = typeof fieldOrName === 'string' ? FIELD_BY_NAME[fieldOrName] : fieldOrName;
  if (!field || !field.fit) return '';

  const length = String(value ?? '').length;
  if (field.fit === 'wide') {
    if (length > 54) return 'fit-xs';
    if (length > 44) return 'fit-sm';
    if (length > 36) return 'fit-md';
  } else if (field.fit === 'compact') {
    if (length > 28) return 'fit-sm';
    if (length > 24) return 'fit-md';
  } else if (field.fit === 'signature') {
    if (length > 48) return 'fit-xs';
    if (length > 42) return 'fit-sm';
    if (length > 36) return 'fit-md';
  }
  return '';
}

const pad = (value) => String(value).padStart(2, '0');

/** Format a Date as MM/DD/YYYY using local calendar parts. */
export function formatDate(date = new Date()) {
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}/${date.getFullYear()}`;
}

/** Convert a Date to the YYYY-MM-DD value used by <input type="date">. */
export function toIsoDate(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Convert YYYY-MM-DD (from a native date picker) to MM/DD/YYYY. */
export function fromIsoDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  if (!match) return '';
  return `${match[2]}/${match[3]}/${match[1]}`;
}

/** Generate a human-friendly claim reference, e.g. ER-2026-8F3K2. */
export function generateReference(date = new Date(), random = Math.random) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let index = 0; index < 5; index += 1) {
    code += alphabet[Math.floor(random() * alphabet.length)];
  }
  return `ER-${date.getFullYear()}-${code}`;
}

export function isValidReference(value) {
  return typeof value === 'string' && REFERENCE_PATTERN.test(value);
}

/**
 * Normalize user-friendly date entries (M/D/YYYY, MM/DD/YYYY or 8 bare digits)
 * into MM/DD/YYYY. Returns null when the value is not a real calendar date.
 */
export function normalizeDateString(value) {
  let text = String(value ?? '').trim();
  if (/^\d{8}$/.test(text)) {
    text = `${text.slice(0, 2)}/${text.slice(2, 4)}/${text.slice(4)}`;
  }
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2200) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${pad(month)}/${pad(day)}/${year}`;
}

/** Parse a date string into a local Date, or null if invalid. */
export function parseDateString(value) {
  const normalized = normalizeDateString(value);
  if (!normalized) return null;
  const [month, day, year] = normalized.split('/').map(Number);
  return new Date(year, month - 1, day);
}

/** Return a number for a display/input amount, or null when it is not numeric. */
export function parseAmount(value) {
  const normalized = String(value ?? '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : null;
}

/** Format a numeric amount as 1,234.50 (no currency symbol). */
export function formatAmount(value) {
  const amount = typeof value === 'number' ? value : parseAmount(value);
  if (amount === null || !Number.isFinite(amount)) return '';
  return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** A fresh form with only the signing date pre-filled. */
export function blankFormData(today = new Date()) {
  const data = {};
  for (const field of ALL_FIELDS) {
    data[field.name] = field.type === 'checkbox' ? false : '';
  }
  data.signatureDate = formatDate(today);
  return data;
}
