import {
  ALL_FIELDS,
  FIELD_BY_NAME,
  FORM_META,
  OPTIONS,
  formatAmount,
  normalizeDateString,
  parseAmount,
  parseDateString,
} from './form-spec.js';

const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}'’.\- ]*$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMPLOYEE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{2,14}[A-Za-z0-9]$/;

/** Trim strings, coerce checkboxes and drop anything that is not a known field. */
export function sanitizeFormData(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const clean = {};

  for (const field of ALL_FIELDS) {
    if (field.type === 'checkbox') {
      clean[field.name] = source[field.name] === true;
      continue;
    }

    const raw = source[field.name];
    let value = typeof raw === 'string' ? raw.replace(/\r\n?/g, '\n').trim() : '';
    if (field.name === 'employeeId') value = value.toUpperCase();
    if (field.type === 'date' && value) value = normalizeDateString(value) ?? value;
    clean[field.name] = value;
  }

  return clean;
}

function collapseSpaces(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function isFuture(date, today) {
  return date.getTime() > today.getTime();
}

function validateName(value, label) {
  if (value.length < 2) return `Enter your ${label} (at least 2 characters).`;
  if (value.length > 60) return `Keep your ${label} to 60 characters or fewer.`;
  if (!NAME_PATTERN.test(value)) return `Use letters, spaces, hyphens or apostrophes for your ${label}.`;
  return null;
}

function validateDate(field, value, today) {
  if (!value) return field.name === 'expenseDate' ? 'Enter the expense date.' : 'Enter the date signed.';
  const date = parseDateString(value);
  if (!date) return 'Enter a valid date in MM/DD/YYYY format.';
  if (isFuture(date, today)) {
    return field.name === 'expenseDate' ? 'Expense date can’t be in the future.' : 'Signing date can’t be in the future.';
  }
  return null;
}

/**
 * Validate one cleaned field. Returns an error message or null.
 * `data` is expected to have come from sanitizeFormData().
 */
export function validateField(name, data, options = {}) {
  const field = FIELD_BY_NAME[name];
  if (!field) return null;

  const today = options.today instanceof Date ? startOfDay(options.today) : startOfDay(new Date());
  const value = field.type === 'checkbox' ? data[name] === true : String(data[name] ?? '');

  switch (name) {
    case 'fullName':
      if (!value) return 'Enter your full name.';
      return validateName(value, 'full name');

    case 'email':
      if (!value) return 'Enter your work email.';
      if (value.length > 60) return 'Keep your email to 60 characters or fewer.';
      if (!EMAIL_PATTERN.test(value)) return 'Enter a valid email address, like jordan@marlow.studio.';
      return null;

    case 'employeeId':
      if (!value) return 'Enter your employee ID.';
      if (!EMPLOYEE_ID_PATTERN.test(value)) return 'Use 4–16 letters, numbers or hyphens.';
      return null;

    case 'department':
      if (!value) return 'Select your department.';
      if (!OPTIONS.departments.includes(value)) return 'Select a department from the list.';
      return null;

    case 'manager':
      if (!value) return 'Enter your manager’s name.';
      if (value.length > 32) return 'Keep your manager’s name to 32 characters or fewer.';
      return validateName(value, 'manager’s name');

    case 'category':
      if (!value) return 'Select an expense category.';
      if (!OPTIONS.categories.includes(value)) return 'Select a category from the list.';
      return null;

    case 'merchant':
      if (!value) return 'Enter the merchant or payee.';
      if (value.length < 2) return 'Enter at least 2 characters.';
      if (value.length > 60) return 'Keep the merchant or payee to 60 characters or fewer.';
      return null;

    case 'expenseDate':
      return validateDate(field, value, today);

    case 'amount': {
      if (!value) return 'Enter the expense amount.';
      const normalized = value.replace(/[$,\s]/g, '');
      if (!/^\d+(\.\d+)?$/.test(normalized)) return 'Enter a valid amount, like 24.50.';
      if (/\.\d{3,}$/.test(normalized)) return 'Use no more than two decimal places.';
      const amount = parseAmount(normalized);
      if (amount === null) return 'Enter a valid amount, like 24.50.';
      if (amount <= 0) return 'Amount must be greater than $0.';
      if (amount > FORM_META.maxAmount) return `Amount can’t exceed $${formatAmount(FORM_META.maxAmount)} per claim.`;
      return null;
    }

    case 'paidWith':
      if (!value) return 'Select how you paid.';
      if (!OPTIONS.paymentMethods.includes(value)) return 'Select a payment method from the list.';
      return null;

    case 'description': {
      if (!value) return 'Describe the business purpose.';
      if (value.length < 10) return 'Add a little more detail (at least 10 characters).';
      if (value.length > FORM_META.descriptionMax) return `Keep the description to ${FORM_META.descriptionMax} characters or fewer.`;
      return null;
    }

    case 'certify':
      if (value !== true) return 'Please confirm the declaration before continuing.';
      return null;

    case 'signature': {
      if (!value) return 'Add your signature by typing your full name.';
      const nameError = validateName(value, 'signature');
      if (nameError) return nameError;
      const fullName = collapseSpaces(data.fullName);
      if (fullName && collapseSpaces(value).toLocaleLowerCase() !== fullName.toLocaleLowerCase()) {
        return 'Your signature must match your full name above.';
      }
      return null;
    }

    case 'signatureDate':
      return validateDate(field, value, today);

    default:
      return null;
  }
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Validate a whole submission.
 * @returns {{ valid: boolean, errors: Record<string, string>, data: Record<string, string|boolean> }}
 */
export function validateForm(input, options = {}) {
  const data = sanitizeFormData(input);
  const errors = {};

  for (const field of ALL_FIELDS) {
    const message = validateField(field.name, data, options);
    if (message) errors[field.name] = message;
  }

  return { valid: Object.keys(errors).length === 0, errors, data };
}
