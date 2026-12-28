import {
  ALL_FIELDS,
  FIELD_BY_NAME,
  FORM_META,
  GROUPS,
  blankFormData,
  fitClassFor,
  formatAmount,
  fromIsoDate,
  generateReference,
  isValidReference,
  normalizeDateString,
  parseAmount,
  parseDateString,
  toIsoDate,
} from '/shared/form-spec.js';
import { validateForm } from '/shared/validation.js';
import { renderSheetContent } from '/shared/document.js';

const STORAGE_KEY = 'form2pdf:expense-reimbursement:v1';

const form = document.querySelector('#claim-form');
const saveStateEl = document.querySelector('#save-state');
const saveLabelEl = document.querySelector('[data-save-label]');
const resetButton = document.querySelector('#reset-button');
const resetDialog = document.querySelector('#reset-dialog');
const generateButtons = [...document.querySelectorAll('[data-generate]')];
const formAlert = document.querySelector('#form-alert');
const formAlertText = document.querySelector('#form-alert-text');
const formAlertAction = document.querySelector('#form-alert-action');
const toastRegion = document.querySelector('#toast-region');
const summaryStatus = document.querySelector('#summary-status');
const summaryAmount = document.querySelector('#summary-amount');
const summaryCaption = document.querySelector('#summary-caption');
const completionLabel = document.querySelector('#completion-label');
const completionBar = document.querySelector('#completion-bar');
const completionTrack = document.querySelector('#completion-track');

/* --------------------------------------------------------------------------
   State + draft persistence
   -------------------------------------------------------------------------- */
function readDraft() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== 1 || !parsed.values || typeof parsed.values !== 'object') return null;

    const values = blankFormData();
    for (const field of ALL_FIELDS) {
      const saved = parsed.values[field.name];
      if (field.type === 'checkbox') values[field.name] = saved === true;
      else if (typeof saved === 'string') values[field.name] = saved.slice(0, field.maxLength ?? 254);
    }

    const defaults = blankFormData();
    const hasContent = ALL_FIELDS.some((field) => values[field.name] !== defaults[field.name]);

    return {
      values,
      reference: isValidReference(parsed.reference) ? parsed.reference : generateReference(),
      hasContent,
    };
  } catch {
    return null;
  }
}

const restoredDraft = readDraft();

const state = {
  values: restoredDraft?.values ?? blankFormData(),
  reference: restoredDraft?.reference ?? generateReference(),
  errors: {},
  touched: new Set(),
  submitted: false,
  showAlert: false,
  generating: false,
  restored: Boolean(restoredDraft?.hasContent),
};

let saveLabelTimer = null;

function persistDraft() {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        reference: state.reference,
        values: state.values,
        savedAt: new Date().toISOString(),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

function setSaveState(mode) {
  saveStateEl.dataset.state = mode;
  if (mode === 'saving') saveLabelEl.textContent = 'Saving…';
  else if (mode === 'error') saveLabelEl.textContent = 'Not saved';
  else saveLabelEl.textContent = 'Draft saved';
}

function saveDraft({ instant = false } = {}) {
  window.clearTimeout(saveLabelTimer);
  if (!persistDraft()) {
    setSaveState('error');
    return;
  }
  if (instant) {
    setSaveState('saved');
    return;
  }
  setSaveState('saving');
  saveLabelTimer = window.setTimeout(() => setSaveState('saved'), 280);
}

/* --------------------------------------------------------------------------
   Rendering helpers
   -------------------------------------------------------------------------- */
function getControl(name) {
  return form.elements.namedItem(name);
}

function updateSelectStyle(control) {
  if (control instanceof HTMLSelectElement) {
    control.classList.toggle('is-placeholder', control.value === '');
  }
}

const FIT_CLASSES = ['fit-md', 'fit-sm', 'fit-xs'];

function applyFitClass(control, field, value) {
  if (!field.fit) return;
  control.classList.remove(...FIT_CLASSES);
  const fitClass = fitClassFor(field, value);
  if (fitClass) control.classList.add(fitClass);
}

function updateCounters() {
  const counter = form.querySelector('[data-counter-for="description"]');
  if (!counter) return;
  const length = String(state.values.description ?? '').length;
  counter.textContent = `${length} / ${FORM_META.descriptionMax}`;
  counter.classList.toggle('is-near-limit', length >= FORM_META.descriptionMax * 0.9);
}

function renderSheet() {
  form.innerHTML = renderSheetContent({ data: state.values, reference: state.reference, mode: 'form' });
  syncControlsFromState();
}

function syncControlsFromState() {
  for (const field of ALL_FIELDS) {
    const control = getControl(field.name);
    if (!control) continue;
    if (field.type === 'checkbox') control.checked = state.values[field.name] === true;
    else control.value = state.values[field.name] ?? '';
    updateSelectStyle(control);
    applyFitClass(control, field, state.values[field.name] ?? '');
  }
  updateCounters();
}

function getVisibleErrors() {
  if (state.submitted) return state.errors;
  const visible = {};
  for (const name of state.touched) {
    if (state.errors[name]) visible[name] = state.errors[name];
  }
  return visible;
}

function renderErrors() {
  const visible = getVisibleErrors();

  for (const wrapper of form.querySelectorAll('[data-field]')) {
    const name = wrapper.dataset.field;
    const message = visible[name] ?? '';
    const control = wrapper.querySelector(`[name="${name}"]`);
    const errorEl = wrapper.querySelector('[data-error-for]');

    wrapper.classList.toggle('has-error', Boolean(message));
    if (control) {
      if (message) {
        control.setAttribute('aria-invalid', 'true');
        control.setAttribute('aria-describedby', `${name}-error`);
      } else {
        control.removeAttribute('aria-invalid');
        control.removeAttribute('aria-describedby');
      }
    }
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = !message;
    }
  }
}

function renderSummary() {
  const errorCount = Object.keys(state.errors).length;
  const completed = ALL_FIELDS.length - errorCount;
  const percent = Math.round((completed / ALL_FIELDS.length) * 100);

  completionLabel.textContent = `${completed} of ${ALL_FIELDS.length} complete`;
  completionBar.style.width = `${percent}%`;
  completionTrack.setAttribute('aria-valuenow', String(completed));
  completionTrack.setAttribute('aria-valuemax', String(ALL_FIELDS.length));

  for (const group of GROUPS) {
    const total = group.fields.length;
    const done = group.fields.filter((field) => !state.errors[field.name]).length;
    const row = document.querySelector(`[data-summary-section="${group.id}"]`);
    if (!row) continue;
    row.dataset.state = done === total ? 'complete' : done === 0 ? 'empty' : 'partial';
    const count = row.querySelector('.section-count');
    if (count) count.textContent = `${done} / ${total}`;
  }

  if (state.submitted && errorCount > 0) {
    summaryStatus.dataset.state = 'error';
    summaryStatus.textContent = 'Needs attention';
  } else if (errorCount === 0) {
    summaryStatus.dataset.state = 'ready';
    summaryStatus.textContent = 'Ready to export';
  } else {
    summaryStatus.dataset.state = 'progress';
    summaryStatus.textContent = 'In progress';
  }

  const amount = parseAmount(state.values.amount);
  summaryAmount.textContent = amount !== null && amount > 0 ? formatAmount(amount) : '0.00';

  const category = String(state.values.category ?? '').trim();
  const merchant = String(state.values.merchant ?? '').trim();
  if (category && merchant) summaryCaption.textContent = `${category} · ${merchant}`;
  else if (category) summaryCaption.textContent = category;
  else if (merchant) summaryCaption.textContent = merchant;
  else summaryCaption.textContent = 'No expense entered yet';
}

function updateAlert() {
  const count = Object.keys(state.errors).length;
  if (count === 0) state.showAlert = false;

  const show = state.submitted && state.showAlert && count > 0;
  formAlert.hidden = !show;
  if (!show) return;

  formAlertText.textContent =
    count === 1
      ? '1 field needs your attention before you can generate the PDF.'
      : `${count} fields need your attention before you can generate the PDF.`;
}

function refresh() {
  state.errors = validateForm(state.values).errors;
  renderErrors();
  renderSummary();
  updateCounters();
  updateAlert();
}

/* --------------------------------------------------------------------------
   Input handling
   -------------------------------------------------------------------------- */
function setControlValue(control, nextValue) {
  if (control.value === nextValue) return;
  const start = typeof control.selectionStart === 'number' ? control.selectionStart : null;
  const previousLength = control.value.length;
  control.value = nextValue;
  if (start !== null) {
    const caret = Math.max(0, Math.min(nextValue.length, start + (nextValue.length - previousLength)));
    try {
      control.setSelectionRange(caret, caret);
    } catch {
      /* Input types without a text selection ignore this. */
    }
  }
}

function sanitizeMoneyTyping(raw) {
  let cleaned = String(raw ?? '').replace(/[^\d.]/g, '');
  const dotIndex = cleaned.indexOf('.');
  if (dotIndex !== -1) {
    cleaned = `${cleaned.slice(0, dotIndex + 1)}${cleaned.slice(dotIndex + 1).replace(/\./g, '')}`;
  }
  if (cleaned.startsWith('.')) cleaned = `0${cleaned}`;
  const hasDot = cleaned.includes('.');
  const [whole = '', decimals = ''] = cleaned.split('.');
  return `${whole.slice(0, 6)}${hasDot ? `.${decimals.slice(0, 2)}` : ''}`;
}

function sanitizeDateTyping(raw) {
  return String(raw ?? '').replace(/[^\d/]/g, '').slice(0, 10);
}

function normalizeMoneyOnBlur(control) {
  let raw = control.value.trim();
  if (!raw) {
    state.values.amount = '';
    return false;
  }
  if (raw.endsWith('.')) raw = raw.slice(0, -1);
  const amount = parseAmount(raw);
  if (amount === null) {
    state.values.amount = control.value;
    return false;
  }
  const formatted = formatAmount(amount);
  control.value = formatted;
  state.values.amount = formatted;
  return true;
}

form.addEventListener('focusin', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.name !== 'amount') return;
  if (!target.value.includes(',')) return;

  // Edit the formatted amount as plain digits (1,234.50 -> 1234.50) and put
  // the caret back where it was before the commas disappeared.
  const caret = target.selectionStart ?? target.value.length;
  const digitsBeforeCaret = target.value.slice(0, caret).replace(/,/g, '').length;
  target.value = target.value.replace(/,/g, '');
  try {
    target.setSelectionRange(digitsBeforeCaret, digitsBeforeCaret);
  } catch {
    /* Selection is not supported for this input type. */
  }
});

form.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || target.matches('[data-date-native]')) return;

  const name = target.getAttribute('name');
  const field = name ? FIELD_BY_NAME[name] : null;
  if (!field) return;

  if (field.type === 'checkbox') {
    state.values[name] = 'checked' in target ? target.checked : false;
    state.touched.add(name);
    refresh();
    saveDraft();
    return;
  }

  if (!('value' in target)) return;

  let value = String(target.value);
  if (field.type === 'money') value = sanitizeMoneyTyping(value);
  else if (field.type === 'date') value = sanitizeDateTyping(value);
  else if (field.uppercase) value = value.toUpperCase();

  if ('value' in target) setControlValue(target, value);
  state.values[name] = value;

  if (field.type === 'select') state.touched.add(name);
  updateSelectStyle(target);
  applyFitClass(target, field, value);
  refresh();
  saveDraft();
});

form.addEventListener('focusout', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  const name = target.getAttribute('name');
  const field = name ? FIELD_BY_NAME[name] : null;
  if (!field) return;

  let changed = false;

  if (field.type === 'money') {
    const before = state.values.amount;
    normalizeMoneyOnBlur(target);
    changed = state.values.amount !== before;
  } else if (field.type === 'date') {
    const normalized = normalizeDateString(target.value);
    if (normalized) {
      if (target.value !== normalized) {
        target.value = normalized;
        state.values[name] = normalized;
        changed = true;
      }
    } else {
      state.values[name] = target.value;
    }
  } else if (field.uppercase) {
    const upper = target.value.toUpperCase();
    if (upper !== target.value) {
      target.value = upper;
      state.values[name] = upper;
      changed = true;
    }
  }

  state.touched.add(name);
  refresh();
  if (changed) saveDraft();
});

/* --------------------------------------------------------------------------
   Calendar picker (native picker, our own formatted field)
   -------------------------------------------------------------------------- */
form.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const trigger = target?.closest('[data-date-trigger]');
  if (!trigger) return;

  const name = trigger.getAttribute('data-date-trigger');
  if (!name) return;

  const native = form.querySelector(`[data-date-native="${name}"]`);
  if (!(native instanceof HTMLInputElement)) return;

  const parsed = parseDateString(state.values[name]);
  native.value = parsed ? toIsoDate(parsed) : '';

  try {
    native.showPicker();
  } catch {
    native.focus();
    native.click();
  }
});

form.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !target.matches('[data-date-native]')) return;

  const name = target.getAttribute('data-date-native');
  const field = name ? FIELD_BY_NAME[name] : null;
  if (!field || !target.value) return;

  const normalized = normalizeDateString(fromIsoDate(target.value));
  if (!normalized) return;

  const control = getControl(name);
  if (control instanceof HTMLInputElement) control.value = normalized;
  state.values[name] = normalized;
  state.touched.add(name);
  refresh();
  saveDraft();
});

/* --------------------------------------------------------------------------
   Validation feedback + export
   -------------------------------------------------------------------------- */
function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function focusFirstInvalid() {
  for (const field of ALL_FIELDS) {
    if (!state.errors[field.name]) continue;
    const control = getControl(field.name);
    if (control instanceof HTMLElement) {
      control.focus({ preventScroll: true });
      control.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    }
    return;
  }
}

function showValidationFailure() {
  state.submitted = true;
  state.showAlert = true;
  refresh();
  focusFirstInvalid();
}

function setGenerating(isGenerating) {
  state.generating = isGenerating;
  for (const button of generateButtons) {
    button.disabled = isGenerating;
    button.classList.toggle('is-loading', isGenerating);
    button.setAttribute('aria-busy', String(isGenerating));
    const label = button.querySelector('.btn-label');
    if (label) label.textContent = isGenerating ? 'Generating PDF…' : 'Generate PDF';
  }
}

const TOAST_ICONS = {
  success: '<svg viewBox="0 0 12 12" fill="none"><path d="M2.2 6.3 4.8 8.8 9.8 3.4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  error: '<svg viewBox="0 0 12 12" fill="none"><path d="M3 3l6 6M9 3 3 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  info: '<svg viewBox="0 0 12 12" fill="none"><path d="M6 5.2v3.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="6" cy="3.2" r="1" fill="currentColor"/></svg>',
};

let toastTimer = null;
let toastRemoveTimer = null;

function showToast(message, type = 'success', duration = 4600) {
  window.clearTimeout(toastTimer);
  window.clearTimeout(toastRemoveTimer);
  toastRegion.replaceChildren();

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const icon = document.createElement('span');
  icon.className = 'toast-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = TOAST_ICONS[type] ?? TOAST_ICONS.info;

  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;

  toast.append(icon, text);
  toastRegion.append(toast);

  toastTimer = window.setTimeout(() => {
    toast.classList.add('is-leaving');
    toastRemoveTimer = window.setTimeout(() => toast.remove(), 250);
  }, duration);
}

function filenameFromDisposition(header) {
  if (!header) return '';
  const match = /filename="?([^";]+)"?/i.exec(header);
  return match ? match[1] : '';
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function generatePdf() {
  if (state.generating) return;

  const validation = validateForm(state.values);
  if (!validation.valid) {
    showValidationFailure();
    return;
  }

  state.errors = validation.errors;
  state.showAlert = false;
  refresh();
  setGenerating(true);

  let userMessage = 'We couldn’t generate the PDF. Please try again in a moment.';

  try {
    const response = await fetch('/api/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/pdf' },
      body: JSON.stringify({ data: validation.data, reference: state.reference }),
    });

    if (response.status === 422) {
      showValidationFailure();
      return;
    }

    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      if (payload && typeof payload.message === 'string' && payload.message) userMessage = payload.message;
      throw new Error(userMessage);
    }

    const blob = await response.blob();
    const filename =
      filenameFromDisposition(response.headers.get('Content-Disposition')) ||
      `expense-reimbursement-${state.reference}.pdf`;

    downloadBlob(blob, filename);
    state.submitted = false;
    state.showAlert = false;
    refresh();
    showToast(`PDF downloaded — ${filename}`, 'success');
  } catch (error) {
    console.error('[form2pdf] PDF generation failed:', error);
    showToast(userMessage, 'error', 6000);
  } finally {
    setGenerating(false);
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  generatePdf();
});

for (const button of generateButtons) {
  button.addEventListener('click', () => generatePdf());
}

formAlertAction.addEventListener('click', () => {
  if (state.submitted && Object.keys(state.errors).length > 0) focusFirstInvalid();
  else refresh();
});

/* --------------------------------------------------------------------------
   Reset
   -------------------------------------------------------------------------- */
function resetForm() {
  window.clearTimeout(saveLabelTimer);
  state.values = blankFormData();
  state.reference = generateReference();
  state.errors = {};
  state.touched = new Set();
  state.submitted = false;
  state.showAlert = false;

  renderSheet();
  refresh();
  saveDraft({ instant: true });
  showToast('Form cleared. Your draft starts fresh.', 'info', 3600);

  const firstControl = getControl('fullName');
  if (firstControl instanceof HTMLElement) firstControl.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

resetButton.addEventListener('click', () => {
  if (typeof resetDialog.showModal === 'function') {
    resetDialog.returnValue = 'cancel';
    resetDialog.showModal();
  } else if (window.confirm('Clear every answer and start over?')) {
    resetForm();
  }
});

resetDialog.addEventListener('click', (event) => {
  if (event.target === resetDialog) resetDialog.close('cancel');
});

resetDialog.addEventListener('close', () => {
  const shouldReset = resetDialog.returnValue === 'confirm';
  resetDialog.returnValue = '';
  if (shouldReset) resetForm();
});

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */
renderSheet();
refresh();
saveDraft({ instant: true });

if (state.restored) {
  showToast('Draft restored from this browser.', 'info', 3600);
}
