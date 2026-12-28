import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { daysAgo, hasTool, runTool, sampleForm, startTestServer } from './helpers.js';

let server;

before(async () => {
  server = await startTestServer();
});

after(async () => {
  await server?.close();
});

async function postJson(path, body, extraHeaders = {}) {
  return fetch(`${server.baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, application/pdf', ...extraHeaders },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('GET /healthz and security headers', async () => {
  const response = await fetch(`${server.baseUrl}/healthz`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('referrer-policy'), 'same-origin');
  assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(response.headers.get('x-powered-by'), null);
});

test('serves the page, shared modules and self-hosted fonts', async () => {
  const page = await fetch(`${server.baseUrl}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const html = await page.text();
  assert.ok(html.includes('Expense reimbursement'));
  assert.ok(html.includes('src="/js/app.js"'));
  assert.ok(html.includes('href="/styles/document.css"'));
  assert.equal(html.includes('http://') && html.includes('https://'), false, 'page must not reference remote assets');

  const sharedJs = await fetch(`${server.baseUrl}/shared/document.js`);
  assert.equal(sharedJs.status, 200);
  assert.match(sharedJs.headers.get('content-type'), /javascript/);
  assert.ok((await sharedJs.text()).includes('export function renderPdfHtml'));

  const sharedValidation = await fetch(`${server.baseUrl}/shared/validation.js`);
  assert.equal(sharedValidation.status, 200);
  assert.match(sharedValidation.headers.get('content-type'), /javascript/);

  for (const font of [
    '/fonts/manrope-latin-wght-normal.woff2',
    '/fonts/newsreader-latin-wght-normal.woff2',
    '/fonts/newsreader-latin-wght-italic.woff2',
  ]) {
    const response = await fetch(`${server.baseUrl}${font}`);
    assert.equal(response.status, 200, font);
    assert.match(response.headers.get('content-type'), /font\/woff2/);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.ok(Number(response.headers.get('content-length')) > 5_000, `${font} unexpectedly small`);
  }

  const favicon = await fetch(`${server.baseUrl}/favicon.svg`);
  assert.equal(favicon.status, 200);
  assert.match(favicon.headers.get('content-type'), /image\/svg\+xml/);
});

test('returns JSON for unknown API routes and plain text for unknown pages', async () => {
  const api = await fetch(`${server.baseUrl}/api/nope`);
  assert.equal(api.status, 404);
  assert.deepEqual(await api.json(), { error: 'NOT_FOUND', message: 'That API route does not exist.' });

  const page = await fetch(`${server.baseUrl}/missing-page`);
  assert.equal(page.status, 404);
  assert.match(page.headers.get('content-type'), /text\/plain/);
  assert.equal(await page.text(), 'Not found');
});

test('POST /api/pdf validates, renders a matching A4 PDF and sets download headers', async () => {
  const reference = 'ER-2026-K7M2Q';
  const data = sampleForm({
    employeeId: 'ml-2048',
    amount: '248.5',
    expenseDate: daysAgo(10),
    signature: 'jordan ellis',
  });

  const response = await postJson('/api/pdf', { data, reference });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(
    response.headers.get('content-disposition'),
    `attachment; filename="expense-reimbursement-${reference}.pdf"`,
  );
  assert.equal(response.headers.get('cache-control'), 'no-store');

  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(response.headers.get('content-length'), String(bytes.length));
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(bytes.length > 30_000, `PDF unexpectedly small (${bytes.length} bytes)`);
  assert.ok(bytes.subarray(-32).toString('latin1').includes('%%EOF'));
});

test('generated PDF has one A4 page, embedded fonts and the sanitized values', async (t) => {
  if (!hasTool('pdfinfo') || !hasTool('pdftotext') || !hasTool('pdffonts')) {
    t.skip('Poppler tools (pdfinfo, pdffonts, pdftotext) are not installed');
    return;
  }

  const { writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'form2pdf-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const reference = 'ER-2026-PDF01';
  const data = sampleForm({
    employeeId: 'ml-2048',
    amount: '1248.5',
    expenseDate: daysAgo(10),
    signature: 'jordan ellis',
    description: 'Annual team seats for the research library, shared across product and brand.',
  });
  const response = await postJson('/api/pdf', { data, reference });
  assert.equal(response.status, 200);
  const pdfPath = join(dir, 'out.pdf');
  writeFileSync(pdfPath, Buffer.from(await response.arrayBuffer()));

  const info = runTool('pdfinfo', [pdfPath]);
  assert.equal(info.status, 0, info.stderr);
  assert.match(info.stdout, /^Pages:\s+1$/m);
  const size = /^Page size:\s+([\d.]+) x ([\d.]+) pts/m.exec(info.stdout);
  assert.ok(size, 'missing page size');
  assert.ok(Math.abs(Number(size[1]) - 595.28) < 2, `width ${size[1]} is not A4`);
  assert.ok(Math.abs(Number(size[2]) - 841.89) < 2, `height ${size[2]} is not A4`);
  assert.match(info.stdout, /^Title:\s+Expense reimbursement — Jordan Ellis \(ER-2026-PDF01\)$/m);

  const fonts = runTool('pdffonts', [pdfPath]);
  assert.equal(fonts.status, 0, fonts.stderr);
  assert.match(fonts.stdout, /Manrope\S*\s+Type \d+\s+\S+\s+yes\s+yes\s+yes/);
  assert.match(fonts.stdout, /Newsreader\S*\s+Type \d+\s+\S+\s+yes\s+yes\s+yes/);
  for (const line of fonts.stdout.trim().split('\n').slice(2).filter(Boolean)) {
    assert.match(line, /\byes\s+yes\s+yes\b/, `font is not embedded: ${line}`);
  }

  const text = runTool('pdftotext', ['-layout', pdfPath, '-']);
  assert.equal(text.status, 0, text.stderr);
  const extracted = text.stdout;
  for (const expected of [
    'Marlow Studio',
    reference,
    'Expense reimbursement',
    'Jordan Ellis',
    'jordan@marlow.studio',
    'ML-2048', // sanitized to uppercase server-side
    'Amtrak',
    '1,248.50', // formatted from 1248.5
    'Personal card',
    'Declaration.',
    'Page 1 of 1',
  ]) {
    assert.ok(extracted.includes(expected), `PDF text is missing "${expected}"`);
  }
  assert.ok(extracted.includes(data.expenseDate));
  assert.ok(extracted.includes(data.description.slice(0, 40)));
  assert.ok(extracted.includes('jordan ellis'), 'signature should appear as typed');
});

test('POST /api/pdf ignores a spoofed Host header when loading local assets', async () => {
  const data = sampleForm();
  const response = await postJson('/api/pdf', { data, reference: 'ER-2026-HOST1' }, { Host: 'attacker.invalid' });
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
});

test('POST /api/pdf replaces a missing or malformed reference', async () => {
  for (const reference of [undefined, 'not-a-reference', 'ER-26-ABCDE', '<script>']) {
    const response = await postJson('/api/pdf', { data: sampleForm(), reference });
    assert.equal(response.status, 200, `reference ${String(reference)}`);
    const disposition = response.headers.get('content-disposition');
    assert.match(
      disposition,
      /^attachment; filename="expense-reimbursement-ER-\d{4}-[A-Z0-9]{5}\.pdf"$/,
    );
    // Drain the body so the server can finish the connection cleanly.
    await response.arrayBuffer();
  }
});

test('POST /api/pdf returns 422 with field errors for invalid data', async () => {
  const response = await postJson('/api/pdf', {
    data: sampleForm({ email: 'not-an-email', amount: '0', certify: false, signature: 'Someone Else' }),
    reference: 'ER-2026-BAD01',
  });

  assert.equal(response.status, 422);
  assert.match(response.headers.get('content-type'), /application\/json/);
  const body = await response.json();
  assert.equal(body.error, 'VALIDATION_ERROR');
  assert.match(body.message, /need your attention/);
  assert.deepEqual(Object.keys(body.errors).sort(), ['amount', 'certify', 'email', 'signature']);
  assert.match(body.errors.email, /valid email address/);
  assert.match(body.errors.amount, /greater than \$0/);
  assert.match(body.errors.certify, /confirm the declaration/);
  assert.match(body.errors.signature, /must match your full name/);
});

test('POST /api/pdf rejects malformed and oversized request bodies', async () => {
  const empty = await fetch(`${server.baseUrl}/api/pdf`, { method: 'POST' });
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error, 'INVALID_REQUEST');

  const noData = await postJson('/api/pdf', { reference: 'ER-2026-ABCDE' });
  assert.equal(noData.status, 400);
  assert.equal((await noData.json()).error, 'INVALID_REQUEST');

  const arrayData = await postJson('/api/pdf', { data: [] });
  assert.equal(arrayData.status, 400);
  assert.equal((await arrayData.json()).error, 'INVALID_REQUEST');

  const arrayBody = await postJson('/api/pdf', []);
  assert.equal(arrayBody.status, 400);
  assert.equal((await arrayBody.json()).error, 'INVALID_REQUEST');

  const invalidJson = await postJson('/api/pdf', '{"data":');
  assert.equal(invalidJson.status, 400);
  assert.equal((await invalidJson.json()).error, 'INVALID_JSON');

  const oversized = await postJson('/api/pdf', { data: { description: 'x'.repeat(40_000) } });
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error, 'PAYLOAD_TOO_LARGE');
});

test('POST /api/pdf handles concurrent requests', async () => {
  const requests = ['ER-2026-CONC1', 'ER-2026-CONC2', 'ER-2026-CONC3'].map((reference) =>
    postJson('/api/pdf', { data: sampleForm(), reference }),
  );
  const responses = await Promise.all(requests);
  for (const [index, response] of responses.entries()) {
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get('content-disposition'),
      `attachment; filename="expense-reimbursement-${['ER-2026-CONC1', 'ER-2026-CONC2', 'ER-2026-CONC3'][index]}.pdf"`,
    );
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  }
});
