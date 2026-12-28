import { spawnSync } from 'node:child_process';
import { createApp } from '../server/app.js';
import { closeBrowser } from '../server/pdf.js';
import { formatDate } from '../shared/form-spec.js';

/** Start the Express app on an ephemeral loopback port. */
export async function startTestServer() {
  const app = createApp();
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    instance.once('error', reject);
  });

  const { port } = server.address();
  let closed = false;

  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      if (closed) return;
      closed = true;
      await closeBrowser();
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  };
}

export function daysAgo(days, from = new Date()) {
  return formatDate(new Date(from.getFullYear(), from.getMonth(), from.getDate() - days));
}

/** A complete, valid set of form values with dates relative to today. */
export function sampleForm(overrides = {}) {
  return {
    fullName: 'Jordan Ellis',
    email: 'jordan@marlow.studio',
    employeeId: 'ML-2048',
    department: 'Design',
    manager: 'Alex Morgan',
    category: 'Travel',
    merchant: 'Amtrak',
    expenseDate: daysAgo(10),
    amount: '248.50',
    paidWith: 'Personal card',
    description: 'Round-trip rail fare to New York for the Q1 client kickoff with the Northwind team.',
    certify: true,
    signature: 'Jordan Ellis',
    signatureDate: formatDate(),
    ...overrides,
  };
}

export function hasTool(name) {
  const result = spawnSync(name, ['-v'], { stdio: 'ignore' });
  return result.status === 0;
}

export function runTool(name, args) {
  const result = spawnSync(name, args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}
