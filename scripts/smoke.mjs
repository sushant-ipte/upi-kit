// Checks the built package from both module systems, using the README examples.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esm = await import('upi-kit');
const cjs = require('upi-kit');

for (const [name, u] of [['esm', esm], ['cjs', cjs]]) {
  const link = u.buildUpiLink({ payeeVpa: 'shop@bank', payeeName: 'Corner Shop', amount: 249.5, note: 'Order #42' });
  assert.equal(link, 'upi://pay?pa=shop@bank&pn=Corner%20Shop&am=249.50&cu=INR&tn=Order%20%2342', name);
  assert.deepEqual(u.parseUpiLink(link), {
    payeeVpa: 'shop@bank', payeeName: 'Corner Shop', amount: '249.50', currency: 'INR', note: 'Order #42', extra: {},
  }, name);
  assert.throws(() => u.buildUpiLink({ payeeVpa: 'shop', amount: 1.234 }), (e) => e instanceof u.UpiError && e.issues.length === 2, name);
  const svg = await u.toQrSvg(link, { width: 240 });
  assert.ok(svg.startsWith('<svg') && svg.includes('width="240"'), name);
}
process.stdout.write('smoke: esm + cjs OK\n');
