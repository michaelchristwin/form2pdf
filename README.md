# form2pdf

A polished, responsive expense reimbursement form that turns into a matching A4 PDF. The page **is** the document: you fill in a live A4 sheet, and the backend prints that exact markup, CSS and self-hosted typography with headless Chromium.

One project, one deployable Node service, no bundler, no remote fonts, no client-side PDF library.

![form2pdf desktop preview](docs/preview-desktop.png)

## Highlights

- **True WYSIWYG layout** — the interactive form and the PDF are rendered by the same shared module with the same stylesheet and fonts. Field positions line up to the pixel.
- **Real-time validation** — 14 fields with friendly inline errors on blur, a form-level alert, focus on the first issue, and the same rules enforced again on the server.
- **Live claim summary** — completion by section, total amount, status pill, and a running claim reference (`ER-YYYY-XXXXX`).
- **Browser-only drafts** — answers autosave to `localStorage` and restore on reload. Nothing is persisted on the server.
- **Polished light UI** — editorial serif headings, calm green accent, native `<dialog>` reset confirmation, toast feedback, and responsive layouts down to 320px.
- **Self-hosted fonts embedded in the PDF** — Manrope for UI copy and Newsreader for headings and the typed signature. The renderer refuses to print unless both font families have loaded.
- **Zero external requests** — fonts, styles, icons and scripts are all served from this project.

| Phone preview | Generated PDF (A4, one page) |
| --- | --- |
| <img src="docs/preview-mobile.png" alt="form2pdf mobile preview" width="300"> | Rendered by Chromium from the same sheet, with matching margins, fields and footer — ready to print or email. |

## Quick start

Requires **Node.js 20.11 or newer**.

```bash
npm install      # installs dependencies and downloads Chromium via postinstall
npm start        # starts the app at http://localhost:3000
```

Open <http://localhost:3000>, fill in the form, and click **Generate PDF**. The browser downloads `expense-reimbursement-ER-YYYY-XXXXX.pdf`.

Useful scripts:

| Script | What it does |
| --- | --- |
| `npm start` | Run the production server (`node server/index.js`). |
| `npm run dev` | Run the server with Node's built-in watcher. Public assets are read from disk; shared/server code restarts automatically. |
| `npm test` | Run the unit, API and end-to-end browser tests sequentially. |

If Chromium was not downloaded during install (for example, install scripts were disabled), run:

```bash
npx playwright install chromium
```

On Debian/Ubuntu machines missing Chromium's system libraries:

```bash
npx playwright install --with-deps chromium
```

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port. |
| `HOST` | `0.0.0.0` | Interface to bind. Use `127.0.0.1` when running behind a local reverse proxy. |
| `PUBLIC_URL` | _auto_ | Origin the PDF renderer uses to fetch `/styles/document.css` and `/fonts/*`. By default it uses the server's own loopback listener, never the request's `Host` header. Set this if the app sits behind a path-prefix proxy or an unusual network setup. |

## How the form and PDF stay in sync

```
shared/form-spec.js ──► fields, options, formatting helpers
shared/validation.js ──► sanitize + validate (browser AND server)
shared/document.js ──► renderSheetContent({ data, reference, mode: 'form' | 'pdf' })
                              │                              │
                    public/js/app.js                 server/pdf.js
                  (interactive controls)          (Chromium page.pdf)
                              │                              │
                              └──── public/styles/document.css + public/fonts/*
```

- `public/index.html` hosts the live sheet directly on the page: `public/js/app.js` injects `renderSheetContent(..., mode: 'form')` into `#claim-form`, so the “live form” is a real A4 page, not a preview thumbnail.
- `POST /api/pdf` validates the data, renders `renderSheetContent(..., mode: 'pdf')` inside a standalone document that links the **same** `document.css` and font files, waits for `document.fonts.ready`, then calls `page.pdf({ printBackground: true, preferCSSPageSize: true })`.
- **Equal geometry:** `document.css` gives controls and read-only values identical metrics (line-height, borders, padding, fixed five-line description box). Long single-line values step down through shared `fit-md` / `fit-sm` / `fit-xs` classes in both modes. The test suite fills the form and compares header, title, every section, field, control/value box, and footer against the PDF DOM — the maximum allowed difference is 1px.
- **Fonts:** `public/fonts/` contains only the needed latin + latin-ext variable WOFF2 files, copied from `@fontsource-variable/manrope` and `@fontsource-variable/newsreader`. Their OFL licenses are included alongside them. Font files are served with `Access-Control-Allow-Origin: *` so the renderer can load them from its `about:blank` composition page.
- **Responsive only on screen:** below 850px the sheet fluidly stacks while the PDF stays fixed at 210mm × 297mm. Print rules are scoped to `@media print` / the PDF document class.

## Form rules

All validation lives in `shared/validation.js`; the browser imports it directly, and `/api/pdf` reruns it on every request (unknown keys are dropped, strings trimmed, and checkboxes coerced strictly to booleans).

| Section | Field | Rule |
| --- | --- | --- |
| Claimant | Full name | 2–60 characters; letters (incl. accents), spaces, hyphens, apostrophes or periods. |
| | Work email | Required, max 60 characters, must look like `name@example.com`. |
| | Employee ID | 4–16 letters, numbers or hyphens; starts and ends alphanumeric; auto-uppercased. |
| | Department | One of the listed departments. |
| | Manager | 2–32 characters; letters, spaces, hyphens, apostrophes or periods. |
| Expense details | Expense category | One of the listed categories. |
| | Merchant or payee | 2–60 characters. |
| | Expense date | Required `MM/DD/YYYY`; accepts `M/D/YYYY` or 8 bare digits and normalizes; real date, not in the future. |
| | Amount (USD) | Numeric, up to two decimals, greater than `$0` and at most `$25,000.00`. Grouped as `1,234.50` on blur. |
| | Paid with | One of the listed payment methods. |
| | Business purpose | 10–240 characters; live counter warns near the limit. |
| Declaration | Certify | Must be checked. |
| | Signature | 2–60 characters; must match the full name (case-insensitive, extra spaces ignored). Rendered in italic Newsreader. |
| | Date signed | Same date rules as above; pre-filled with today's date. |

Form behavior:

- Errors stay hidden until a field is blurred (or the Generate PDF button is pressed). After a failed submit, errors update live as fields are corrected.
- The summary tracks completion by section, formats the claim total, and switches status between **In progress**, **Needs attention** and **Ready to export**.
- A claim reference is generated in the browser, preserved with the draft, renewed on reset, and validated/replaced by the server if missing or malformed.
- **Reset** opens a native modal `<dialog>` (`Start over?`) and only clears the form after confirmation.
- Keyboard users get a skip link, visible focus rings, `aria-invalid` / `aria-describedby` on errored controls, a live alert region, and focus moved to the first invalid field.

## API

### `GET /healthz`

```json
{ "status": "ok" }
```

### `POST /api/pdf`

Request body:

```json
{
  "data": {
    "fullName": "Jordan Ellis",
    "email": "jordan@marlow.studio",
    "employeeId": "ML-2048",
    "department": "Design",
    "manager": "Alex Morgan",
    "category": "Travel",
    "merchant": "Amtrak",
    "expenseDate": "12/12/2026",
    "amount": "248.50",
    "paidWith": "Personal card",
    "description": "Round-trip rail fare to New York for the Q1 client kickoff with the Northwind team.",
    "certify": true,
    "signature": "Jordan Ellis",
    "signatureDate": "12/28/2026"
  },
  "reference": "ER-2026-K7M2Q"
}
```

Success — `200 OK`:

| Header | Value |
| --- | --- |
| `Content-Type` | `application/pdf` |
| `Content-Disposition` | `attachment; filename="expense-reimbursement-ER-2026-K7M2Q.pdf"` |
| `Cache-Control` | `no-store` |
| `Content-Length` | Exact byte length |

The PDF is one A4 page (595 × 842 pt) with the document title set from the claimant's name and reference.

Errors are JSON:

| Status | `error` | When |
| --- | --- | --- |
| `400` | `INVALID_REQUEST` | Body is not a JSON object with a `data` object. |
| `400` | `INVALID_JSON` | Body is not valid JSON. |
| `413` | `PAYLOAD_TOO_LARGE` | Body exceeds 32 kB. |
| `422` | `VALIDATION_ERROR` | Returns `{ error, message, errors }` where `errors` maps field names to messages. |
| `500` | `PDF_GENERATION_FAILED` | Chromium failed to render (for example, fonts could not be loaded). |

```json
{
  "error": "VALIDATION_ERROR",
  "message": "Some fields need your attention before the PDF can be generated.",
  "errors": {
    "email": "Enter a valid email address, like jordan@marlow.studio.",
    "amount": "Amount must be greater than $0."
  }
}
```

Other routes: `/` and public assets are served statically; `/shared/*` exposes the shared ESM modules to the browser; unknown `/api/*` routes return a JSON `404`; unknown pages return a plain-text `404`.

## Project structure

```
form2pdf/
├── public/
│   ├── index.html              App shell + live sheet container
│   ├── favicon.svg
│   ├── fonts/                  Vendored Manrope + Newsreader WOFF2 and licenses
│   ├── js/app.js               Form state, drafts, validation UI, download flow
│   └── styles/
│       ├── document.css        Shared A4 sheet, controls, PDF print styles
│       └── app.css             App bar, workspace, sidebar, dialog, toasts
├── shared/
│   ├── form-spec.js            Fields, choices, references, formatting helpers
│   ├── validation.js           Sanitization + validation for browser and server
│   └── document.js             Shared form/PDF renderer and standalone PDF HTML
├── server/
│   ├── index.js                HTTP server + graceful shutdown
│   ├── app.js                  Express app, static assets, /api/pdf, errors
│   └── pdf.js                  Reusable Chromium instance + page.pdf()
├── tests/
│   ├── form-spec.test.js       Parsing, formatting, references, fit classes
│   ├── validation.test.js      Every rule, boundary and coupled-field case
│   ├── document.test.js        Shared renderer, escaping, form vs. PDF modes
│   ├── api.test.js             Headers, PDF contents, errors, concurrency
│   ├── e2e.test.js             Browser flows, drafts, downloads, parity, responsive
│   └── helpers.js              Test server, fixtures, optional Poppler helpers
├── docs/                       README preview images
├── package.json
└── .gitignore
```

## Testing

```bash
npm test
```

The suite runs sequentially and covers:

1. **Spec helpers** — date/amount parsing and formatting, reference generation and format validation, fit thresholds, blank form defaults.
2. **Validation** — every invalid case, boundary values, signature coupling, sanitization, unknown-field stripping.
3. **Renderer** — real controls in form mode, read-only values in PDF mode, declaration checkbox state, HTML escaping, identical fit classes, standalone PDF HTML.
4. **API** — static assets and security headers, 200/400/413/422 responses, generated PDF headers, malformed request handling, concurrent renders, and spoofed `Host` resistance.
5. **End-to-end (Playwright)** — self-hosted font loading and zero external requests, empty-submit alert/focus/errors, blur validation, currency/date/ID/signature behaviors, full summary, real download and toast, draft restore, reset dialog cancel/confirm, **live-form vs. PDF geometry parity**, and responsive layouts including the confirmation dialog at 320px, 390px and 768px.

When Poppler utilities (`pdfinfo`, `pdffonts`, `pdftotext`) are installed, the API and browser tests also verify:

- exactly one A4 page;
- both Manrope and Newsreader are embedded in the PDF;
- extracted text contains the sanitized values, formatted amount, reference, declaration and footer.

Those assertions are skipped with a diagnostic if the tools are unavailable; the rest of the suite still runs.

## Deployment notes

- **One process, one port.** `npm ci --omit=dev` is enough for runtime: fonts are already vendored under `public/fonts`, and `@fontsource-variable/*` packages are only used when updating those copies. The postinstall step downloads Chromium (about 150 MB) into Playwright's cache.
- **Container images** should install Chromium's OS libraries (`npx playwright install --with-deps chromium` during build) and run as a non-root user if possible. `server/pdf.js` launches with `--no-sandbox` and `--disable-dev-shm-usage` for compatibility with containers; remove those flags if your environment allows Chromium's sandbox.
- **Reverse proxies / TLS** can terminate in front of the app. Keep the app bound to loopback and set `PUBLIC_URL` to the public origin if the renderer should fetch assets from there; otherwise it will use its own loopback address and serve the assets itself.
- **Renderer behavior** — Chromium is launched lazily and reused across requests, each PDF gets its own isolated browser context/page, and the process closes Chromium cleanly on `SIGINT` / `SIGTERM`.
- **Robustness** — request bodies are capped at 32 kB, unknown API routes return JSON, errors don't leak stack traces, and responses include `nosniff`, `same-origin` referrer policy and `SAMEORIGIN` framing headers.

## Notes

- Marlow Studio, its people, and the claim reference are fictional, created for this demo.
- No analytics, cookies or external requests. Drafts live only in the browser's `localStorage` under `form2pdf:expense-reimbursement:v1`.
- Fonts are licensed under the SIL Open Font License 1.1; see `public/fonts/LICENSE-Manrope.txt` and `public/fonts/LICENSE-Newsreader.txt`.
