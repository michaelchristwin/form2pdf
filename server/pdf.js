import { chromium } from 'playwright';
import { renderPdfHtml } from '../shared/document.js';

let browserPromise = null;

/**
 * Launch Chromium lazily and reuse it across PDF requests.
 * Re-launches automatically if the browser disconnects.
 */
async function getBrowser() {
  if (!browserPromise) {
    browserPromise = chromium
      .launch({
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
      })
      .then((browser) => {
        browser.on('disconnected', () => {
          browserPromise = null;
        });
        return browser;
      })
      .catch((error) => {
        browserPromise = null;
        throw error;
      });
  }
  return browserPromise;
}

/**
 * Render the shared document HTML in Chromium and print it to an A4 PDF.
 * The inline CSS, fonts and layout are exactly the same as the live sheet.
 */
export async function renderPdf({ data, reference, baseUrl }) {
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1400 },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  const page = await context.newPage();

  try {
    const html = renderPdfHtml({ data, reference, baseUrl });
    await page.setContent(html, { waitUntil: 'networkidle', timeout: 30_000 });

    const loadedFamilies = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.family);
    });

    const families = loadedFamilies.map((family) => family.replace(/["']/g, ''));
    if (!families.includes('Manrope') || !families.includes('Newsreader')) {
      throw new Error(`Self-hosted fonts failed to load (loaded: ${families.join(', ') || 'none'}).`);
    }

    const pdf = await page.pdf({
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
      displayHeaderFooter: false,
    });

    return Buffer.from(pdf);
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

export async function closeBrowser() {
  const current = browserPromise;
  browserPromise = null;
  if (!current) return;
  try {
    const browser = await current;
    await browser.close();
  } catch {
    /* Nothing left to close. */
  }
}
