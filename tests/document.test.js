import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  renderPdfHtml,
  renderPdfSheet,
  renderSheetContent,
} from '../shared/document.js';
import { sampleForm } from './helpers.js';

const REFERENCE = 'ER-2026-K7M2Q';

function countMatches(text, pattern) {
  return [...text.matchAll(pattern)].length;
}

test('escapeHtml escapes every HTML-sensitive character', () => {
  assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(42), '42');
});

test('form mode renders all 14 fields as real, accessible controls', () => {
  const html = renderSheetContent({
    data: sampleForm({ fullName: 'Jordan Ellis', amount: '1234.5' }),
    reference: REFERENCE,
    mode: 'form',
  });

  assert.equal(countMatches(html, /data-field="/g), 14);
  assert.equal(countMatches(html, /class="field-error"/g), 14);
  assert.equal(countMatches(html, /<section class="doc-section"/g), 3);
  for (const heading of ['Claimant', 'Expense details', 'Declaration']) {
    assert.ok(html.includes(`>${heading}<`), `missing section heading ${heading}`);
  }
  for (const label of ['Full name', 'Work email', 'Employee ID', 'Department', 'Manager', 'Expense category', 'Merchant or payee', 'Expense date', 'Amount (USD)', 'Paid with', 'Business purpose', 'Signature', 'Date signed']) {
    assert.ok(html.includes(label), `missing label ${label}`);
  }

  assert.match(html, /<input[^>]+id="fullName"[^>]+value="Jordan Ellis"/);
  assert.match(html, /<input[^>]+id="amount"[^>]+value="1234\.5"/);
  assert.match(html, /<input[^>]+id="certify"[^>]+type="checkbox"[^>]+checked/);
  assert.match(html, /<input class="field-control field-control--uppercase" id="employeeId"/);
  assert.match(html, /<select[^>]+id="department"/);
  assert.match(html, /<textarea[^>]+id="description"/);
  assert.match(html, /data-counter-for="description"[^>]*>\d+ \/ 240</);
  assert.match(html, /data-date-trigger="expenseDate"/);
  assert.match(html, /data-date-native="signatureDate"/);
  assert.match(html, new RegExp(`data-doc-reference>${REFERENCE}<`));

  // No validation messages are shown until the app adds them.
  assert.equal(countMatches(html, /field-error"[^>]*hidden/g), 14);
  assert.equal(html.includes('aria-invalid'), false);
  assert.equal(html.includes('has-error'), false);
  assert.equal(html.includes('data-section="claimant"'), true);
});

test('PDF mode renders read-only values instead of form controls', () => {
  const values = sampleForm({ amount: '1234.5', signature: 'Jordan Ellis' });
  const html = renderSheetContent({ data: values, reference: REFERENCE, mode: 'pdf' });

  assert.equal(countMatches(html, /data-field="/g), 14);
  assert.equal(countMatches(html, /<section class="doc-section"/g), 3);
  assert.equal(/<(input|select|textarea)\b/.test(html), false);
  assert.equal(/data-error-for|field-error|aria-invalid/.test(html), false);
  assert.equal(/<label\b/.test(html), false);

  assert.match(html, /<div class="field-label">[^<]*Full name<\/div>/);
  assert.match(html, /<div class="field-label">Business purpose<\/div>/);
  assert.match(html, /<div class="field-value field-value--money"><span class="money-symbol">\$<\/span><span>1,234\.50<\/span><\/div>/);
  assert.match(html, /<div class="field-value field-value--signature">Jordan Ellis<\/div>/);
  assert.match(html, /<div class="field-value field-value--textarea">Round-trip rail fare/);
  assert.match(html, /<div class="field-value">Personal card<\/div>/);
  assert.ok(html.includes(REFERENCE));
  // No placeholder state for a filled description.
  assert.equal(html.includes('value-empty'), false);
});

test('PDF mode reflects the declaration checkbox state', () => {
  const checked = renderSheetContent({ data: sampleForm({ certify: true }), reference: REFERENCE, mode: 'pdf' });
  const unchecked = renderSheetContent({ data: sampleForm({ certify: false }), reference: REFERENCE, mode: 'pdf' });

  assert.match(checked, /class="checkbox-box is-checked"/);
  assert.equal(/class="checkbox-box"/.test(checked), false);
  assert.match(unchecked, /class="checkbox-box"/);
  assert.equal(/checkbox-box is-checked/.test(unchecked), false);
});

test('both modes escape untrusted values and reference text', () => {
  const evil = {
    ...sampleForm(),
    fullName: '<script>alert("name")</script>',
    email: 'a@b.co"><img src=x onerror=alert(1)>',
    merchant: 'Café & Co. <b>bold</b>',
    description: '</textarea><script>alert(2)</script>',
    category: 'Other',
    signature: '<script>alert("sig")</script>',
  };

  for (const mode of ['form', 'pdf']) {
    const html = renderSheetContent({ data: evil, reference: `ER-2026-<b>` , mode });
    assert.equal(html.includes('<script>'), false, `${mode} mode leaked a raw script tag`);
    assert.equal(html.includes('<img '), false, `${mode} mode leaked a raw img tag`);
    assert.equal(html.includes('<b>'), false, `${mode} mode leaked raw markup`);
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(html.includes('&lt;b&gt;'));
    assert.ok(html.includes('ER-2026-&lt;b&gt;'));
  }
});

test('empty PDF values render an em dash placeholder', () => {
  const blank = renderSheetContent({
    data: { ...sampleForm(), fullName: '', merchant: '', expenseDate: '' },
    reference: REFERENCE,
    mode: 'pdf',
  });
  assert.ok(blank.includes('<span class="value-empty">—</span>'));
});

test('fit classes for long values are applied identically in both modes', () => {
  const longSignature = 'Alexandria Montgomery-Wellington de la Cruz'; // 43 characters
  const values = sampleForm({
    fullName: longSignature,
    signature: longSignature,
    manager: 'Maximiliano Wolfeschlegelstein', // 32 characters
  });

  const form = renderSheetContent({ data: values, reference: REFERENCE, mode: 'form' });
  const pdf = renderSheetContent({ data: values, reference: REFERENCE, mode: 'pdf' });

  assert.match(form, /<input class="field-control field-control--signature fit-sm" id="signature"/);
  assert.match(pdf, /<div class="field-value fit-sm field-value--signature">Alexandria Montgomery-Wellington de la Cruz<\/div>/);
  assert.match(form, /<input class="field-control fit-sm" id="manager"/);
  assert.match(pdf, /<div class="field-value fit-sm">Maximiliano Wolfeschlegelstein<\/div>/);
});

test('renderPdfSheet matches PDF mode and renderPdfHtml builds a standalone document', () => {
  const values = sampleForm();
  assert.equal(renderPdfSheet({ data: values, reference: REFERENCE }), renderSheetContent({ data: values, reference: REFERENCE, mode: 'pdf' }));

  const html = renderPdfHtml({
    data: values,
    reference: REFERENCE,
    baseUrl: 'https://forms.example.test/',
  });

  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /<link rel="stylesheet" href="https:\/\/forms\.example\.test\/styles\/document\.css">/);
  assert.ok(html.includes('<body class="pdf-document">'));
  assert.ok(html.includes('<main class="sheet sheet--pdf">'));
  assert.ok(html.includes(`Expense reimbursement — Jordan Ellis (${REFERENCE})`));
  assert.ok(html.includes('name="author" content="Marlow Studio"'));
  assert.equal(/https?:\/\/(?!forms\.example\.test)/.test(html), false, 'unexpected external URL in PDF HTML');
});

test('renderPdfHtml without a base URL uses root-relative asset URLs', () => {
  const html = renderPdfHtml({ data: sampleForm({ fullName: '' }), reference: REFERENCE });
  assert.ok(html.includes('<link rel="stylesheet" href="/styles/document.css">'));
  assert.ok(html.includes(`Expense reimbursement — ${REFERENCE}`));
});
