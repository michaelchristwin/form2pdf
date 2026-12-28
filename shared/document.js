import {
  COMPANY,
  FORM_META,
  GROUPS,
  OPTIONS,
  fitClassFor,
  formatAmount,
  parseAmount,
} from './form-spec.js';

const ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ESCAPES[character]);
}

const ICONS = {
  logo: `<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M8.5 22.5V9.5L16 16l7.5-6.5v13" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  check: `<svg viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.2 6.3 4.8 8.8 9.8 3.4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  chevron: `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  calendar: `<svg viewBox="0 0 18 18" fill="none" aria-hidden="true"><rect x="2.75" y="4" width="12.5" height="11" rx="2.4" stroke="currentColor" stroke-width="1.4"/><path d="M2.75 7.5h12.5M6 2.5v3M12 2.5v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="6.2" cy="10.6" r=".85" fill="currentColor"/><circle cx="9" cy="10.6" r=".85" fill="currentColor"/><circle cx="11.8" cy="10.6" r=".85" fill="currentColor"/></svg>`,
};

function renderHeader(reference) {
  return `
    <header class="doc-header">
      <div class="doc-brand">
        <span class="doc-logo">${ICONS.logo}</span>
        <span class="doc-brand-text">
          <span class="doc-company">${escapeHtml(COMPANY.name)}</span>
          <span class="doc-department">${escapeHtml(COMPANY.department)}</span>
        </span>
      </div>
      <div class="doc-ref">
        <span class="doc-ref-label">Claim reference</span>
        <span class="doc-ref-value" data-doc-reference>${escapeHtml(reference)}</span>
      </div>
    </header>`;
}

function renderTitle() {
  return `
    <div class="doc-title">
      <div class="doc-title-main">
        <p class="doc-kicker">Expense claim <span class="doc-kicker-dot" aria-hidden="true"></span> Form ${escapeHtml(FORM_META.id)}</p>
        <h1>${escapeHtml(FORM_META.title)}</h1>
      </div>
      <p class="doc-intro">For business costs paid out of pocket. Complete every field, then send the signed copy and your receipts to <strong>${escapeHtml(COMPANY.email)}</strong>.</p>
    </div>`;
}

function renderLabel(field, mode) {
  const text = escapeHtml(field.label);
  return mode === 'form'
    ? `<label class="field-label" for="${field.name}">${text}</label>`
    : `<div class="field-label">${text}</div>`;
}

function renderSelect(field, value, mode) {
  if (mode !== 'form') {
    return renderValue(field, value);
  }

  const options = OPTIONS[field.optionsKey] ?? [];
  const optionMarkup = options
    .map((option) => `<option value="${escapeHtml(option)}"${option === value ? ' selected' : ''}>${escapeHtml(option)}</option>`)
    .join('');

  return `
    <div class="field-control-wrap field-control-wrap--select">
      <select class="field-control field-control--select${value ? '' : ' is-placeholder'}" id="${field.name}" name="${field.name}" required aria-required="true">
        <option value="">${escapeHtml(field.placeholder)}</option>
        ${optionMarkup}
      </select>
      <span class="select-chevron">${ICONS.chevron}</span>
    </div>`;
}

function renderDate(field, value, mode) {
  if (mode !== 'form') {
    return renderValue(field, value);
  }

  return `
    <div class="field-control-wrap field-control-wrap--date">
      <input class="field-control field-control--date" id="${field.name}" name="${field.name}" type="text" inputmode="numeric" value="${escapeHtml(value)}" placeholder="${escapeHtml(field.placeholder)}" maxlength="10" autocomplete="off" required aria-required="true">
      <button class="date-trigger" type="button" tabindex="-1" data-date-trigger="${field.name}" aria-label="Open calendar for ${escapeHtml(field.label.toLowerCase())}">${ICONS.calendar}</button>
      <input class="date-native" type="date" tabindex="-1" aria-hidden="true" data-date-native="${field.name}">
    </div>`;
}

function renderMoney(field, value, mode) {
  if (mode !== 'form') {
    return renderValue(field, value);
  }

  return `
    <div class="field-control-wrap field-control-wrap--money">
      <span class="money-symbol" aria-hidden="true">$</span>
      <input class="field-control field-control--money" id="${field.name}" name="${field.name}" type="text" inputmode="decimal" value="${escapeHtml(value)}" placeholder="${escapeHtml(field.placeholder)}" maxlength="${field.maxLength}" autocomplete="off" required aria-required="true">
    </div>`;
}

function renderTextarea(field, value, mode) {
  const label = escapeHtml(field.label);
  const length = String(value ?? '').length;

  if (mode !== 'form') {
    return `
    <div class="field-label-row">
      <div class="field-label">${label}</div>
    </div>
    ${renderValue(field, value)}`;
  }

  return `
    <div class="field-label-row">
      <label class="field-label" for="${field.name}">${label}</label>
      <span class="field-counter" data-counter-for="${field.name}" aria-hidden="true">${length} / ${field.maxLength}</span>
    </div>
    <textarea class="field-control field-control--textarea" id="${field.name}" name="${field.name}" rows="${field.rows}" maxlength="${field.maxLength}" placeholder="${escapeHtml(field.placeholder)}" spellcheck="true" required aria-required="true">${escapeHtml(value)}</textarea>`;
}

function renderText(field, value, mode) {
  if (mode !== 'form') {
    return renderValue(field, value);
  }

  const classes = ['field-control'];
  if (field.uppercase) classes.push('field-control--uppercase');
  if (field.signature) classes.push('field-control--signature');
  const fitClass = fitClassFor(field, value);
  if (fitClass) classes.push(fitClass);

  const autocomplete = field.autocomplete ? ` autocomplete="${field.autocomplete}"` : ' autocomplete="off"';
  const capitalize = field.autocomplete === 'name' ? ' autocapitalize="words"' : '';
  const spellcheck = field.autocomplete === 'name' ? '' : ' spellcheck="false"';
  const type = field.type === 'email' ? 'email' : 'text';

  return `<input class="${classes.join(' ')}" id="${field.name}" name="${field.name}" type="${type}" value="${escapeHtml(value)}" placeholder="${escapeHtml(field.placeholder)}" maxlength="${field.maxLength}"${autocomplete}${capitalize}${spellcheck} required aria-required="true">`;
}

function renderInteractiveField(field, value, mode) {
  if (field.type === 'checkbox') {
    const checked = value === true;
    const content = `<span class="declaration-text"><strong>Declaration.</strong> ${escapeHtml(field.text)}</span>`;

    if (mode === 'form') {
      return `
        <div class="field field--span-${field.span} field--${field.type} field--${field.name}" data-field="${field.name}">
          <label class="declaration" for="${field.name}">
            <input class="checkbox-input" id="${field.name}" name="${field.name}" type="checkbox"${checked ? ' checked' : ''} required aria-required="true">
            <span class="checkbox-box" aria-hidden="true">${ICONS.check}</span>
            ${content}
          </label>
          <p class="field-error" id="${field.name}-error" data-error-for="${field.name}" hidden></p>
        </div>`;
    }

    return `
      <div class="field field--span-${field.span} field--${field.type} field--${field.name}" data-field="${field.name}">
        <div class="declaration">
          <span class="checkbox-box${checked ? ' is-checked' : ''}" aria-hidden="true">${ICONS.check}</span>
          ${content}
        </div>
      </div>`;
  }

  let control = '';
  let label = renderLabel(field, mode);

  if (field.type === 'select') control = renderSelect(field, value, mode);
  else if (field.type === 'date') control = renderDate(field, value, mode);
  else if (field.type === 'money') control = renderMoney(field, value, mode);
  else if (field.type === 'textarea') {
    control = renderTextarea(field, value, mode);
    label = '';
  } else control = renderText(field, value, mode);

  const extraClass = field.signature ? ' field--signature' : '';
  const error = mode === 'form'
    ? `\n          <p class="field-error" id="${field.name}-error" data-error-for="${field.name}" hidden></p>`
    : '';

  return `
        <div class="field field--span-${field.span} field--${field.type} field--${field.name}${extraClass}" data-field="${field.name}">
          ${label}${control}${error}
        </div>`;
}

function renderValue(field, value) {
  const raw = field.type === 'checkbox' ? value === true : String(value ?? '').trim();

  if (field.type === 'checkbox') {
    return `<span class="checkbox-box is-checked" aria-hidden="true">${ICONS.check}</span>`;
  }

  if (field.type === 'money') {
    const amount = parseAmount(raw);
    if (amount === null) return `<div class="field-value"><span class="value-empty">—</span></div>`;
    return `<div class="field-value field-value--money"><span class="money-symbol">$</span><span>${escapeHtml(formatAmount(amount))}</span></div>`;
  }

  if (field.type === 'textarea') {
    const content = raw ? escapeHtml(raw) : '<span class="value-empty">—</span>';
    return `<div class="field-value field-value--textarea">${content}</div>`;
  }

  const fitClass = fitClassFor(field, raw);
  const valueClasses = ['field-value', fitClass].filter(Boolean).join(' ');

  if (field.signature) {
    const content = raw ? escapeHtml(raw) : '<span class="value-empty">—</span>';
    return `<div class="${valueClasses} field-value--signature">${content}</div>`;
  }

  const content = raw ? escapeHtml(raw) : '<span class="value-empty">—</span>';
  return `<div class="${valueClasses}">${content}</div>`;
}

function renderSection(group, data, mode) {
  const fields = group.fields
    .map((field) => renderInteractiveField(field, data[field.name], mode))
    .join('');

  return `
      <section class="doc-section" data-section="${group.id}" aria-labelledby="section-${group.id}">
        <div class="section-heading">
          <span class="section-number" aria-hidden="true">${group.number}</span>
          <h2 class="section-title" id="section-${group.id}">${escapeHtml(group.title)}</h2>
          <span class="section-rule" aria-hidden="true"></span>
        </div>
        <div class="field-grid">${fields}
        </div>
      </section>`;
}

function renderFooter() {
  return `
    <footer class="doc-footer">
      <span>${escapeHtml(COMPANY.name)} · ${escapeHtml(COMPANY.department)}</span>
      <span>Form ${escapeHtml(FORM_META.id)} · ${escapeHtml(FORM_META.revision)}</span>
      <span>Page 1 of 1</span>
    </footer>`;
}

/**
 * Render everything inside the sheet.
 * mode "form" produces real controls; mode "pdf" produces clean, read-only values.
 */
export function renderSheetContent({ data = {}, reference = '', mode = 'form' } = {}) {
  const sections = GROUPS.map((group) => renderSection(group, data, mode)).join('');
  return `${renderHeader(reference)}
    ${renderTitle()}
    <div class="doc-body">${sections}
    </div>
    ${renderFooter()}`;
}

/** Render the inner markup used for both the live sheet and the browser-rendered PDF. */
export function renderPdfSheet({ data, reference }) {
  return renderSheetContent({ data, reference, mode: 'pdf' });
}

/**
 * A complete standalone HTML document for the PDF renderer.
 * It links to the same /styles/document.css and /fonts files used by the live form.
 */
export function renderPdfHtml({ data, reference, baseUrl = '' }) {
  const origin = String(baseUrl).replace(/\/+$/, '');
  const name = typeof data?.fullName === 'string' ? data.fullName.trim() : '';
  const title = name
    ? `${FORM_META.title} — ${name} (${reference})`
    : `${FORM_META.title} — ${reference}`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="author" content="${escapeHtml(COMPANY.name)}">
  <meta name="description" content="Completed expense reimbursement request ${escapeHtml(reference)}.">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="${escapeHtml(origin)}/styles/document.css">
</head>
<body class="pdf-document">
  <main class="sheet sheet--pdf">${renderPdfSheet({ data, reference })}
  </main>
</body>
</html>`;
}
