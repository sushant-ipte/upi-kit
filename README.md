# upi-kit

Build, validate and parse UPI payment deep links (`upi://pay?...`) and render them as SVG QR codes.

- **Build** a link from a readable object, with validation: VPA format, positive amount with at most 2 decimal places, INR only, 4-digit merchant code, http(s) URL, no control characters.
- **Parse** a link back to the same shape, strictly or leniently.
- **Encode safely.** Every value is percent-encoded, so `&`, `=`, `#`, `%`, `+` and non-Latin text in a name or note can't break the link or add parameters.
- **QR as SVG** through the [`qrcode`](https://www.npmjs.com/package/qrcode) package. It works in Node and in the browser.
- TypeScript types. Ships ESM and CommonJS. Node 18+.

This library only creates and reads the *request* link a payer's UPI app opens. It does not talk to banks or payment gateways, and it cannot tell you whether a payment happened. Confirm payments through your payment provider.

## Install

```sh
npm install upi-kit
```

## Usage

```ts
import { buildUpiLink, parseUpiLink, toQrSvg, UpiError } from 'upi-kit';

const link = buildUpiLink({
  payeeVpa: 'shop@bank',
  payeeName: 'Corner Shop',
  amount: 249.5,
  note: 'Order #42',
});
// upi://pay?pa=shop@bank&pn=Corner%20Shop&am=249.50&cu=INR&tn=Order%20%2342

parseUpiLink(link);
// { payeeVpa: 'shop@bank', payeeName: 'Corner Shop', amount: '249.50',
//   currency: 'INR', note: 'Order #42', extra: {} }

const svg = await toQrSvg(link, { width: 240 }); // '<svg ...>...</svg>'
```

### Fields

| Field            | Link param | Notes                                                                                     |
| ---------------- | ---------- | ----------------------------------------------------------------------------------------- |
| `payeeVpa`       | `pa`       | Required. `name@handle`; letters, digits, `.`, `_`, `-`. Surrounding spaces are trimmed.   |
| `payeeName`      | `pn`       | Optional display name.                                                                    |
| `amount`         | `am`       | Number or string, > 0, at most 2 decimals. Written as `"249.50"`. Omit to let the payer type it. |
| `currency`       | `cu`       | Only `INR`. Always written.                                                               |
| `note`           | `tn`       | Optional note shown to the payer.                                                         |
| `transactionRef` | `tr`       | Optional reference of your own, e.g. an order id.                                         |
| `merchantCode`   | `mc`       | Optional 4-digit merchant category code.                                                  |
| `url`            | `url`      | Optional absolute http(s) URL.                                                            |

Parameters are written in the order shown. Spaces are encoded as `%20`, and `@` is left literal because some apps don't decode `%40` in the payee address.

### Errors

`buildUpiLink`, `parseUpiLink` and `toQrSvg` throw a `UpiError`. Its `code` and `field` describe the first problem, and `issues` lists every problem:

```ts
try {
  buildUpiLink({ payeeVpa: 'shop', amount: 1.234 });
} catch (e) {
  if (e instanceof UpiError) {
    e.issues;
    // [{ field: 'payeeVpa', code: 'INVALID_VPA', message: ... },
    //  { field: 'amount', code: 'AMOUNT_PRECISION', message: ... }]
  }
}
```

If you'd rather not catch an exception (in form validation, for example), use `validateUpiPayment(payment)`. It returns `{ ok: true, value }` or `{ ok: false, issues }` and never throws.

Codes: `MISSING_PAYEE`, `INVALID_VPA`, `EMPTY_FIELD`, `INVALID_TEXT`, `INVALID_AMOUNT`, `AMOUNT_NOT_POSITIVE`, `AMOUNT_PRECISION`, `AMOUNT_TOO_LARGE`, `UNSUPPORTED_CURRENCY`, `INVALID_MERCHANT_CODE`, `INVALID_URL`, `NOT_UPI_LINK`, `MALFORMED_ENCODING`, `DUPLICATE_PARAM`.

### Parsing

```ts
parseUpiLink('UPI://PAY?pa=a%40bank&pn=Big+Shop&am=10&mam=5');
// { payeeVpa: 'a@bank', payeeName: 'Big Shop', amount: '10.00', extra: { mam: '5' } }
```

- The scheme and parameter names are case-insensitive.
- `+` is read as a space (many QR generators use form encoding). A literal plus is `%2B`, which is how `buildUpiLink` writes it.
- Parameters this library doesn't model go into `extra`.
- Strict mode (the default) applies the same validation as `buildUpiLink` and rejects repeated parameters.
- `parseUpiLink(link, { strict: false })` skips validation and returns the decoded values as they are. If a parameter repeats, the first value wins. The link must still be `upi://pay` and must still have `pa`.

### Other helpers

- `isValidVpa(vpa)` and `isValidUpiLink(link)` return a boolean.
- `formatAmount(249.5)` returns `'249.50'` and throws `RangeError` on invalid input.
- `encodeUpiValue(str)` applies the encoding rule described above.
- `UPI_PARAMS` maps each field name to its link parameter.

### QR options

`toQrSvg(paymentOrLink, options)` takes either a payment object or an existing link. A link is validated before rendering.

| Option                 | Default   |                                         |
| ---------------------- | --------- | --------------------------------------- |
| `errorCorrectionLevel` | `'M'`     | `'L' \| 'M' \| 'Q' \| 'H'`               |
| `margin`               | `4`       | Quiet zone, in modules                  |
| `width`                | natural   | Pixel width and height                  |
| `dark` / `light`       | `#000000` / `#ffffff` | `#rrggbb` or `#rrggbbaa`    |

Keep plenty of contrast and leave the quiet zone in place, so phone cameras can scan the code.

## React example

```tsx
import { useEffect, useState } from 'react';
import { buildUpiLink, toQrSvg, type UpiPayment } from 'upi-kit';

export function UpiPayQr({ payment }: { payment: UpiPayment }) {
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    toQrSvg(payment, { width: 240 }).then(
      (s) => {
        if (!cancelled) {
          setSvg(s);
          setError('');
        }
      },
      (e: Error) => {
        if (!cancelled) setError(e.message);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [payment]);

  if (error) return <p role="alert">{error}</p>;
  if (!svg) return null;

  return (
    <figure>
      {/* The SVG is generated locally by `qrcode` from validated, encoded input. */}
      <div role="img" aria-label="UPI payment QR code" dangerouslySetInnerHTML={{ __html: svg }} />
      {/* On a phone, the link opens the payer's UPI app directly. */}
      <a href={buildUpiLink(payment)}>Pay with a UPI app</a>
    </figure>
  );
}

// <UpiPayQr payment={{ payeeVpa: 'shop@bank', payeeName: 'Corner Shop', amount: 249.5 }} />
```

Memoize the `payment` object (for example with `useMemo`) so the effect doesn't re-run on every render.

## Node example

```js
// pay-qr.mjs: write a QR for an order to disk, or serve it over HTTP.
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { buildUpiLink, toQrSvg, UpiError } from 'upi-kit';

const payment = { payeeVpa: 'shop@bank', payeeName: 'Corner Shop', amount: '1299.00', transactionRef: 'ORD-1001' };

await writeFile('order-1001.svg', await toQrSvg(payment, { width: 320 }));
console.log(buildUpiLink(payment));

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    const svg = await toQrSvg({
      payeeVpa: 'shop@bank',
      payeeName: 'Corner Shop',
      amount: url.searchParams.get('amount') ?? undefined,
    });
    res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(svg);
  } catch (e) {
    const status = e instanceof UpiError ? 400 : 500;
    res.writeHead(status, { 'content-type': 'text/plain' }).end(String(e.message));
  }
}).listen(3000);
// GET http://localhost:3000/?amount=49.90
```

CommonJS works too: `const { buildUpiLink } = require('upi-kit');`.

## Development

```sh
npm install
npm run check   # lint, typecheck, tests, build, ESM+CJS smoke test
```

## License

MIT © Sushant Ipte
