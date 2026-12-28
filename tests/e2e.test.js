import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { formatDate } from '../shared/form-spec.js';
import { validateForm } from '../shared/validation.js';
import { renderPdfHtml } from '../shared/document.js';
import { hasTool, runTool, sampleForm, startTestServer } from './helpers.js';

let server;
let browser;

before(async () => {
  server = await startTestServer();
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
});

after(async () => {
  await browser?.close();
  await server?.close();
});

async function openPage({ viewport = { width: 1440, height: 1000 }, ...contextOptions } = {}) {
  const context = await browser.newContext({
    viewport,
    acceptDownloads: true,
    locale: 'en-US',
    ...contextOptions,
  });
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('request', (request) => requests.push(request.url()));
  return { context, page, errors, requests };
}

async function fillForm(page, values) {
  for (const [name, value] of Object.entries(values)) {
    if (name === 'certify' || name === 'signatureDate') continue;
    const control = page.locator(`#${name}`);
    const tag = await control.evaluate((element) => element.tagName);
    if (tag === 'SELECT') await control.selectOption(String(value));
    else await control.fill(String(value));
  }
  await page.locator('#certify').check();
  await page.locator('#certify').blur();
}

test('blank page: self-hosted fonts, accurate starting summary and no external requests', async () => {
  const { context, page, errors, requests } = await openPage();
  await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });

  assert.equal(await page.title(), 'Expense reimbursement · form2pdf');
  assert.equal(await page.locator('h1').innerText(), 'Expense reimbursement');
  assert.equal(await page.locator('#claim-form [data-field]').count(), 14);
  assert.equal(await page.locator('#claim-form [required]').count(), 14);

  assert.equal(await page.locator('#summary-status').innerText(), 'In progress');
  assert.equal(await page.locator('#summary-status').getAttribute('data-state'), 'progress');
  assert.equal(await page.locator('#completion-label').innerText(), '1 of 14 complete');
  assert.equal(await page.locator('#completion-track').getAttribute('aria-valuenow'), '1');
  assert.equal(await page.locator('#completion-track').getAttribute('aria-valuemax'), '14');
  assert.equal(await page.locator('#summary-amount').innerText(), '0.00');
  assert.equal(await page.locator('#summary-caption').innerText(), 'No expense entered yet');
  assert.equal(await page.locator('#signatureDate').inputValue(), formatDate(new Date()));
  assert.equal(await page.locator('#save-state [data-save-label]').innerText(), 'Draft saved');

  const reference = await page.locator('[data-doc-reference]').innerText();
  assert.match(reference, /^ER-\d{4}-[A-Z0-9]{5}$/);

  // Validation messages stay hidden until a field is touched or the user submits.
  assert.equal(await page.locator('.field-error:not([hidden])').count(), 0);
  assert.equal(await page.locator('.field.has-error').count(), 0);
  assert.equal(await page.locator('#form-alert').isHidden(), true);
  assert.equal(await page.locator('.toast').count(), 0, 'a blank first visit should not show a restore toast');

  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      checked: {
        manrope: document.fonts.check('16px Manrope'),
        newsreader: document.fonts.check('16px Newsreader'),
      },
      loaded: [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.family.replace(/["']/g, '')),
      body: getComputedStyle(document.body).fontFamily,
      heading: getComputedStyle(document.querySelector('h1')).fontFamily,
    };
  });
  assert.equal(fonts.checked.manrope, true);
  assert.equal(fonts.checked.newsreader, true);
  assert.ok(fonts.loaded.includes('Manrope'));
  assert.ok(fonts.loaded.includes('Newsreader'));
  assert.match(fonts.body, /Manrope/);
  assert.match(fonts.heading, /Newsreader/);

  const fontRequests = requests.filter((url) => url.includes('/fonts/'));
  assert.ok(fontRequests.length >= 2, 'expected self-hosted font requests');
  assert.ok(requests.some((url) => url.endsWith('/shared/form-spec.js')));
  for (const url of requests) {
    assert.ok(url.startsWith(server.baseUrl) || url.startsWith('data:'), `unexpected external request: ${url}`);
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0, 'desktop layout should not scroll horizontally');
  assert.deepEqual(errors, []);
  await context.close();
});

test('generating an empty form is blocked, with an alert, inline errors and focus on the first issue', async () => {
  const { context, page, errors } = await openPage();
  await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });

  let pdfRequests = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/pdf')) pdfRequests += 1;
  });

  await page.locator('.appbar-generate').click();
  await page.locator('#form-alert').waitFor({ state: 'visible' });

  assert.equal(
    await page.locator('#form-alert-text').innerText(),
    '13 fields need your attention before you can generate the PDF.',
  );
  assert.equal(await page.locator('#claim-form .field.has-error').count(), 13);
  assert.equal(await page.locator('.field-error:not([hidden])').count(), 13);
  assert.equal(await page.locator('#summary-status').innerText(), 'Needs attention');
  assert.equal(await page.locator('#summary-status').getAttribute('data-state'), 'error');
  assert.equal(await page.locator('#summary-caption').innerText(), 'No expense entered yet');

  assert.equal(await page.locator('#fullName').getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#fullName').getAttribute('aria-describedby'), 'fullName-error');
  assert.equal(await page.locator('#fullName-error').innerText(), 'Enter your full name.');
  assert.equal(await page.locator('[data-field="certify"]').evaluate((el) => el.classList.contains('has-error')), true);
  assert.equal(await page.locator('#certify').getAttribute('aria-invalid'), 'true');

  await page.waitForFunction(() => document.activeElement?.id === 'fullName');
  assert.equal(pdfRequests, 0, 'no PDF request should be sent for an invalid form');

  // Errors update live while the submitted state remains active.
  await page.locator('#fullName').fill('Jordan Ellis');
  assert.match(await page.locator('#form-alert-text').innerText(), /^12 fields need your attention/);
  assert.equal(await page.locator('[data-field="fullName"]').evaluate((el) => el.classList.contains('has-error')), false);
  assert.equal(await page.locator('#fullName').getAttribute('aria-invalid'), null);
  assert.equal(await page.locator('#summary-status').innerText(), 'Needs attention');

  // The alert action jumps to the next invalid field.
  await page.locator('#form-alert-action').click();
  await page.waitForFunction(() => document.activeElement?.id === 'email');
  assert.equal(await page.locator('#email').getAttribute('aria-invalid'), 'true');

  assert.equal(pdfRequests, 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('field behavior: blur validation, uppercase IDs, currency formatting, dates and signature match', async () => {
  const { context, page, errors } = await openPage();
  await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });

  // Email is checked on blur, then clears as soon as it is fixed.
  const email = page.locator('#email');
  await email.fill('not-an-email');
  assert.equal(await page.locator('[data-field="email"]').evaluate((el) => el.classList.contains('has-error')), false);
  await page.locator('#fullName').focus();
  assert.equal(await page.locator('[data-field="email"]').evaluate((el) => el.classList.contains('has-error')), true);
  assert.match(await page.locator('#email-error').innerText(), /valid email address/);
  assert.equal(await email.getAttribute('aria-invalid'), 'true');
  await email.fill('jordan@marlow.studio');
  assert.equal(await page.locator('[data-field="email"]').evaluate((el) => el.classList.contains('has-error')), false);
  assert.equal(await email.getAttribute('aria-invalid'), null);

  // Employee IDs are forced to uppercase while typing and reject bad characters.
  const employeeId = page.locator('#employeeId');
  await employeeId.fill('ml-2048');
  assert.equal(await employeeId.inputValue(), 'ML-2048');
  await employeeId.fill('ML_2048');
  await page.locator('#manager').focus();
  assert.match(await page.locator('#employeeId-error').innerText(), /Use 4–16 letters, numbers or hyphens\./);
  await employeeId.fill('ML-2048');
  assert.equal(await page.locator('[data-field="employeeId"]').evaluate((el) => el.classList.contains('has-error')), false);

  // Amount: sanitized while typing, grouped on blur, stripped again on focus.
  const amount = page.locator('#amount');
  await amount.fill('1234.5');
  assert.equal(await amount.inputValue(), '1234.5');
  assert.equal(await page.locator('#summary-amount').innerText(), '1,234.50');
  await page.locator('#merchant').focus();
  assert.equal(await amount.inputValue(), '1,234.50');
  await amount.focus();
  assert.equal(await amount.inputValue(), '1234.50');
  await amount.press('End');
  await amount.press('Backspace');
  assert.equal(await amount.inputValue(), '1234.5');
  await page.locator('#merchant').focus();
  assert.equal(await amount.inputValue(), '1,234.50');
  await amount.fill('12.345');
  assert.equal(await amount.inputValue(), '12.34');
  await page.locator('#merchant').focus();
  assert.equal(await page.locator('#summary-amount').innerText(), '12.34');
  await amount.fill('0');
  await page.locator('#merchant').focus();
  assert.match(await page.locator('#amount-error').innerText(), /greater than \$0/);
  await amount.fill('248.50');
  assert.equal(await page.locator('#summary-amount').innerText(), '248.50');

  // Dates accept compact input and reformat to MM/DD/YYYY; impossible dates error.
  const expenseDate = page.locator('#expenseDate');
  await expenseDate.fill('11222026');
  await page.locator('#merchant').focus();
  assert.equal(await expenseDate.inputValue(), '11/22/2026');
  assert.equal(await page.locator('[data-field="expenseDate"]').evaluate((el) => el.classList.contains('has-error')), false);
  await expenseDate.fill('02/30/2026');
  await page.locator('#merchant').focus();
  assert.equal(await expenseDate.inputValue(), '02/30/2026');
  assert.equal(await page.locator('#expenseDate-error').innerText(), 'Enter a valid date in MM/DD/YYYY format.');
  await expenseDate.fill('11/22/2026');
  await page.locator('#merchant').focus();
  assert.equal(await page.locator('[data-field="expenseDate"]').evaluate((el) => el.classList.contains('has-error')), false);

  // Date picker buttons open the hidden native picker input without resizing the sheet.
  const beforeSheetHeight = await page.locator('#claim-form').evaluate((el) => el.getBoundingClientRect().height);
  await page.locator('[data-date-trigger="expenseDate"]').click();
  const nativeValue = await page.locator('[data-date-native="expenseDate"]').inputValue();
  assert.equal(nativeValue, '2026-11-22');
  await page.keyboard.press('Escape');
  const afterSheetHeight = await page.locator('#claim-form').evaluate((el) => el.getBoundingClientRect().height);
  assert.equal(afterSheetHeight, beforeSheetHeight);

  // Description counter tracks length and warns near the limit.
  const description = page.locator('#description');
  await description.fill('Ten chars!');
  assert.equal(await page.locator('[data-counter-for="description"]').innerText(), '10 / 240');
  await description.fill('x'.repeat(220));
  assert.equal(await page.locator('[data-counter-for="description"]').innerText(), '220 / 240');
  assert.equal(await page.locator('[data-counter-for="description"]').evaluate((el) => el.classList.contains('is-near-limit')), true);

  // Signature must match the full name, ignoring case.
  await page.locator('#fullName').fill('Jordan Ellis');
  const signature = page.locator('#signature');
  await signature.fill('Jordan Smith');
  await page.locator('#signatureDate').focus();
  assert.equal(await page.locator('#signature-error').innerText(), 'Your signature must match your full name above.');
  await signature.fill('jordan ellis');
  assert.equal(await page.locator('[data-field="signature"]').evaluate((el) => el.classList.contains('has-error')), false);

  // Checking the declaration resolves its error state.
  await page.locator('#certify').check();
  assert.equal(await page.locator('[data-field="certify"]').evaluate((el) => el.classList.contains('has-error')), false);
  assert.equal(await page.locator('#signatureDate').inputValue(), formatDate(new Date()));

  assert.deepEqual(errors, []);
  await context.close();
});

test('complete flow: live summary, generate button, PDF download and text content', async (t) => {
  const { context, page, errors } = await openPage();
  await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });

  const values = sampleForm({ expenseDate: '11/22/2026' });
  const reference = await page.locator('[data-doc-reference]').innerText();
  await fillForm(page, values);

  assert.equal(await page.locator('#completion-label').innerText(), '14 of 14 complete');
  assert.equal(await page.locator('#completion-track').getAttribute('aria-valuenow'), '14');
  assert.equal(await page.locator('#summary-status').innerText(), 'Ready to export');
  assert.equal(await page.locator('#summary-status').getAttribute('data-state'), 'ready');
  assert.equal(await page.locator('#summary-amount').innerText(), '248.50');
  assert.equal(await page.locator('#summary-caption').innerText(), 'Travel · Amtrak');
  assert.equal(await page.locator('.field-error:not([hidden])').count(), 0);
  assert.equal(await page.locator('.field.has-error').count(), 0);
  assert.equal(await page.locator('#form-alert').isHidden(), true);
  const sectionCounts = await page.locator('.section-count').allInnerTexts();
  assert.deepEqual(sectionCounts, ['5 / 5', '6 / 6', '3 / 3']);

  await page.waitForFunction(() => document.querySelector('#save-state')?.dataset.state === 'saved');
  assert.equal(await page.locator('[data-save-label]').innerText(), 'Draft saved');
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('form2pdf:expense-reimbursement:v1')));
  assert.equal(draft.version, 1);
  assert.equal(draft.values.fullName, 'Jordan Ellis');
  assert.equal(draft.reference, reference);

  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 });
  await page.locator('.sidebar [data-generate]').click();
  const download = await downloadPromise;
  const filename = `expense-reimbursement-${reference}.pdf`;
  assert.equal(download.suggestedFilename(), filename);

  const filePath = await download.path();
  const bytes = readFileSync(filePath);
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(bytes.length > 30_000, `PDF unexpectedly small (${bytes.length} bytes)`);

  await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('PDF downloaded'));
  assert.equal(await page.locator('.toast').innerText(), `PDF downloaded — ${filename}`);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-generate]')].every((button) => !button.disabled && button.getAttribute('aria-busy') === 'false'));
  assert.deepEqual(await page.locator('[data-generate] .btn-label').allInnerTexts(), ['Generate PDF', 'Generate PDF']);

  if (hasTool('pdfinfo') && hasTool('pdftotext')) {
    const info = runTool('pdfinfo', [filePath]);
    assert.equal(info.status, 0, info.stderr);
    assert.match(info.stdout, /^Pages:\s+1$/m);
    assert.match(info.stdout, /^Page size:\s+59[45]\.\d+ x 84[12]\.\d+ pts/m);

    const text = runTool('pdftotext', ['-layout', filePath, '-']);
    assert.equal(text.status, 0, text.stderr);
    const flat = text.stdout.replace(/\s+/g, ' ');
    for (const expected of [
      reference,
      'Marlow Studio',
      'Expense reimbursement',
      'Jordan Ellis',
      'jordan@marlow.studio',
      'ML-2048',
      'Design',
      'Alex Morgan',
      'Travel',
      'Amtrak',
      '11/22/2026',
      '248.50',
      'Personal card',
      values.description,
      formatDate(new Date()),
      'Page 1 of 1',
    ]) {
      assert.ok(flat.includes(expected.replace(/\s+/g, ' ')), `PDF text is missing "${expected}"`);
    }
  } else {
    t.diagnostic('Poppler tools are not installed; skipped PDF text assertions');
  }

  assert.deepEqual(errors, []);
  await context.close();
});

test('drafts persist across reloads, and reset asks for confirmation before clearing', async () => {
  const { context, page, errors } = await openPage();
  await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });

  const originalReference = await page.locator('[data-doc-reference]').innerText();
  await page.locator('#fullName').fill('Jordan Ellis');
  await page.locator('#employeeId').fill('ml-2048');
  await page.locator('#amount').fill('1234.5');
  await page.locator('#category').selectOption('Travel');
  await page.locator('#merchant').fill('Amtrak');
  await page.locator('#merchant').blur();

  assert.equal(await page.locator('#employeeId').inputValue(), 'ML-2048');
  assert.equal(await page.locator('#amount').inputValue(), '1,234.50');
  assert.equal(await page.locator('#summary-amount').innerText(), '1,234.50');
  assert.equal(await page.locator('#summary-caption').innerText(), 'Travel · Amtrak');

  await page.waitForFunction(() => document.querySelector('#save-state')?.dataset.state === 'saved');

  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('#fullName').inputValue(), 'Jordan Ellis');
  assert.equal(await page.locator('#employeeId').inputValue(), 'ML-2048');
  assert.equal(await page.locator('#amount').inputValue(), '1,234.50');
  assert.equal(await page.locator('#merchant').inputValue(), 'Amtrak');
  assert.equal(await page.locator('#category').inputValue(), 'Travel');
  assert.equal(await page.locator('#summary-amount').innerText(), '1,234.50');
  assert.equal(await page.locator('[data-doc-reference]').innerText(), originalReference);
  assert.match(await page.locator('.toast').innerText(), /Draft restored from this browser\./);
  assert.equal(await page.locator('#summary-status').innerText(), 'In progress');

  // Cancelling keeps the draft untouched.
  await page.locator('#reset-button').click();
  await page.waitForFunction(() => document.querySelector('#reset-dialog').open);
  assert.equal(await page.locator('#reset-dialog').getAttribute('aria-labelledby'), 'reset-title');
  assert.equal(await page.locator('#reset-title').innerText(), 'Start over?');
  await page.locator('#reset-dialog button[value="cancel"]').click();
  await page.waitForFunction(() => !document.querySelector('#reset-dialog').open);
  assert.equal(await page.locator('#fullName').inputValue(), 'Jordan Ellis');
  assert.equal(await page.locator('[data-doc-reference]').innerText(), originalReference);

  // Confirming clears everything, renews the reference and refreshes the draft.
  await page.locator('#reset-button').click();
  await page.waitForFunction(() => document.querySelector('#reset-dialog').open);
  await page.locator('#reset-dialog button[value="confirm"]').click();
  // The dialog's close event fires asynchronously and then runs the reset.
  await page.waitForFunction(
    () => !document.querySelector('#reset-dialog').open && document.querySelector('#fullName').value === '',
  );

  assert.equal(await page.locator('#fullName').inputValue(), '');
  assert.equal(await page.locator('#email').inputValue(), '');
  assert.equal(await page.locator('#employeeId').inputValue(), '');
  assert.equal(await page.locator('#amount').inputValue(), '');
  assert.equal(await page.locator('#category').inputValue(), '');
  assert.equal(await page.locator('#merchant').inputValue(), '');
  assert.equal(await page.locator('#certify').isChecked(), false);
  assert.equal(await page.locator('#signatureDate').inputValue(), formatDate(new Date()));
  const newReference = await page.locator('[data-doc-reference]').innerText();
  assert.notEqual(newReference, originalReference);
  assert.match(newReference, /^ER-\d{4}-[A-Z0-9]{5}$/);
  assert.equal(await page.locator('#completion-label').innerText(), '1 of 14 complete');
  assert.equal(await page.locator('#summary-status').innerText(), 'In progress');
  assert.equal(await page.locator('#summary-caption').innerText(), 'No expense entered yet');
  assert.equal(await page.locator('.field.has-error').count(), 0);
  assert.match(await page.locator('.toast').innerText(), /Form cleared\. Your draft starts fresh\./);

  const cleared = await page.evaluate(() => JSON.parse(localStorage.getItem('form2pdf:expense-reimbursement:v1')));
  assert.equal(cleared.values.fullName, '');
  assert.equal(cleared.reference, newReference);

  // A blank saved draft is not announced as restored on the next visit.
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await page.locator('#fullName').inputValue(), '');
  assert.equal(await page.locator('[data-doc-reference]').innerText(), newReference);
  assert.equal(await page.locator('.toast').count(), 0);
  assert.equal(await page.locator('#completion-label').innerText(), '1 of 14 complete');

  assert.deepEqual(errors, []);
  await context.close();
});

test('the live form and the PDF document share identical layout geometry', async () => {
  const { context, page, errors } = await openPage();
  await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });

  const values = sampleForm({
    fullName: 'Alexandria Catherine Montgomery-Wellington de la Cruz',
    email: 'alexandria.montgomery-wellington@marlow.studio',
    employeeId: 'ML-2048',
    department: 'People',
    manager: 'Maximiliano Wolfeschlegelstein',
    category: 'Software & subscriptions',
    merchant: 'The Neighborhood Artisanal Coffee & Provisions Co.',
    expenseDate: '11/22/2026',
    amount: '24999.99',
    paidWith: 'Personal bank transfer',
    description:
      'Annual team seats for the research library, shared across the product and brand teams so everyone can review customer interviews, market studies, and competitive notes without requesting extra access.',
    signature: 'Alexandria Catherine Montgomery-Wellington de la Cruz',
  });
  await fillForm(page, values);

  const collected = await page.evaluate(() => {
    const out = {};
    for (const element of document.querySelectorAll('#claim-form [name]')) {
      out[element.name] = element.type === 'checkbox' ? element.checked : element.value;
    }
    return out;
  });
  const validation = validateForm(collected);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
  const reference = await page.locator('[data-doc-reference]').innerText();

  const measure = (target, rootSelector) =>
    target.evaluate((selector) => {
      const root = document.querySelector(selector);
      const origin = root.getBoundingClientRect();
      const rows = [];
      const push = (key, element) => {
        if (!element) {
          rows.push({ key, missing: true });
          return;
        }
        const rect = element.getBoundingClientRect();
        rows.push({
          key,
          top: Number((rect.top - origin.top).toFixed(2)),
          height: Number(rect.height.toFixed(2)),
          left: Number((rect.left - origin.left).toFixed(2)),
          width: Number(rect.width.toFixed(2)),
        });
      };

      push('header', root.querySelector('.doc-header'));
      push('title', root.querySelector('.doc-title'));
      for (const section of root.querySelectorAll('.doc-section')) {
        push(`section:${section.dataset.section}`, section);
        for (const field of section.querySelectorAll('[data-field]')) {
          push(`field:${field.dataset.field}`, field);
          push(
            `control:${field.dataset.field}`,
            field.querySelector('.field-control, .field-value, .declaration'),
          );
        }
      }
      push('footer', root.querySelector('.doc-footer'));
      return {
        width: Number(root.getBoundingClientRect().width.toFixed(2)),
        height: Number(root.getBoundingClientRect().height.toFixed(2)),
        rows,
      };
    }, rootSelector);

  const formMetrics = await measure(page, '#claim-form');

  const pdfContext = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
  const pdfPage = await pdfContext.newPage();
  const pdfErrors = [];
  pdfPage.on('pageerror', (error) => pdfErrors.push(error.message));
  pdfPage.on('console', (message) => {
    if (message.type() === 'error') pdfErrors.push(message.text());
  });
  await pdfPage.setContent(
    renderPdfHtml({ data: validation.data, reference, baseUrl: server.baseUrl }),
    { waitUntil: 'networkidle' },
  );
  const loadedFonts = await pdfPage.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.family.replace(/["']/g, ''));
  });
  assert.ok(loadedFonts.includes('Manrope'));
  assert.ok(loadedFonts.includes('Newsreader'));

  const pdfMetrics = await measure(pdfPage, '.sheet');
  assert.equal(pdfMetrics.width, formMetrics.width);
  assert.equal(pdfMetrics.height, formMetrics.height);
  assert.equal(pdfMetrics.rows.length, formMetrics.rows.length);
  assert.deepEqual(pdfMetrics.rows.map((row) => row.key), formMetrics.rows.map((row) => row.key));

  for (let index = 0; index < formMetrics.rows.length; index += 1) {
    const formRow = formMetrics.rows[index];
    const pdfRow = pdfMetrics.rows[index];
    assert.equal('missing' in pdfRow, false, `PDF is missing ${formRow.key}`);
    for (const property of ['top', 'height', 'left', 'width']) {
      const delta = Math.abs(formRow[property] - pdfRow[property]);
      assert.ok(
        delta <= 1,
        `${formRow.key} ${property} differs by ${delta.toFixed(2)}px (form ${formRow[property]}, PDF ${pdfRow[property]})`,
      );
    }
  }

  assert.deepEqual(pdfErrors, []);
  assert.deepEqual(errors, []);
  await pdfContext.close();
  await context.close();
});

test('responsive layouts fit phones and tablets without horizontal scrolling', async () => {
  const sizes = [
    { label: 'small phone', width: 320, height: 700 },
    { label: 'phone', width: 390, height: 844 },
    { label: 'tablet', width: 768, height: 1024 },
  ];

  for (const { label, width, height } of sizes) {
    const mobile = width < 700;
    const { context, page, errors } = await openPage({
      viewport: { width, height },
      isMobile: mobile,
      hasTouch: mobile,
      deviceScaleFactor: 2,
    });
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });

    const metrics = await page.evaluate(() => {
      const generate = document.querySelector('.appbar-generate').getBoundingClientRect();
      const form = document.querySelector('#claim-form').getBoundingClientRect();
      const fullName = document.querySelector('#fullName').getBoundingClientRect();
      const sidebar = document.querySelector('.sidebar').getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        generate: { left: generate.left, right: generate.right },
        form: { left: form.left, right: form.right, width: form.width },
        fullName: { left: fullName.left, right: fullName.right },
        sidebar: { left: sidebar.left, right: sidebar.right },
      };
    });

    assert.equal(metrics.scrollWidth, metrics.clientWidth, `${label}: page scrolls horizontally`);
    assert.ok(metrics.generate.left >= 0 && metrics.generate.right <= width + 0.5, `${label}: generate button is clipped`);
    assert.ok(metrics.form.left >= 0 && metrics.form.right <= width + 0.5, `${label}: sheet is wider than the viewport`);
    assert.ok(metrics.fullName.left >= metrics.form.left && metrics.fullName.right <= metrics.form.right + 0.5, `${label}: field overflows the sheet`);
    assert.ok(metrics.sidebar.left >= 0 && metrics.sidebar.right <= width + 0.5, `${label}: sidebar overflows`);

    // The reset confirmation is centered and fits within narrow screens.
    await page.locator('#reset-button').click();
    await page.waitForFunction(() => document.querySelector('#reset-dialog').open);
    await page.waitForTimeout(260);
    const dialog = await page.evaluate(() => {
      const rect = document.querySelector('#reset-dialog').getBoundingClientRect();
      const card = document.querySelector('.dialog-card').getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        cardLeft: card.left,
        cardRight: card.right,
        viewport: document.documentElement.clientWidth,
      };
    });
    assert.ok(dialog.left >= 0 && dialog.right <= width + 0.5, `${label}: reset dialog is clipped`);
    assert.ok(dialog.cardLeft >= 0 && dialog.cardRight <= width + 0.5, `${label}: dialog card is clipped`);
    assert.ok(
      Math.abs((dialog.left + dialog.right) / 2 - dialog.viewport / 2) <= 1,
      `${label}: reset dialog is not centered (${dialog.left}..${dialog.right} in ${dialog.viewport})`,
    );
    await page.locator('#reset-dialog button[value="cancel"]').click();
    await page.waitForFunction(() => !document.querySelector('#reset-dialog').open);

    // The sheet can actually be used at this width.
    await page.locator('#fullName').fill('Jordan Ellis');
    assert.equal(await page.locator('#fullName').inputValue(), 'Jordan Ellis');

    assert.deepEqual(errors, [], `${label}: unexpected browser errors`);
    await context.close();
  }
});
