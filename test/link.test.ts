import { describe, expect, it } from 'vitest';
import {
  UpiError,
  buildUpiLink,
  encodeUpiValue,
  formatAmount,
  isValidUpiLink,
  isValidVpa,
  parseUpiLink,
  validateUpiPayment,
  type UpiPayment,
} from '../src';

const full: UpiPayment = {
  payeeVpa: 'acme.store@okbank',
  payeeName: 'Acme Store',
  amount: 499.5,
  note: 'Order #1042',
  transactionRef: 'ORD-1042',
  merchantCode: '5411',
  url: 'https://example.com/orders/1042',
};

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof UpiError) return e.code;
    throw e;
  }
  return undefined;
}

describe('buildUpiLink', () => {
  it('writes every parameter in a stable order with INR and a 2-decimal amount', () => {
    expect(buildUpiLink(full)).toBe(
      'upi://pay?pa=acme.store@okbank&pn=Acme%20Store&am=499.50&cu=INR&tn=Order%20%231042&tr=ORD-1042&mc=5411&url=https%3A%2F%2Fexample.com%2Forders%2F1042',
    );
  });

  it('needs only the payee address', () => {
    expect(buildUpiLink({ payeeVpa: '9876543210@upi' })).toBe('upi://pay?pa=9876543210@upi&cu=INR');
  });

  it('trims whitespace around values', () => {
    expect(buildUpiLink({ payeeVpa: '  a.b@bank ', payeeName: ' Shop ' })).toBe('upi://pay?pa=a.b@bank&pn=Shop&cu=INR');
  });

  it.each([
    [100, '100.00'],
    [0.5, '0.50'],
    [0.1 + 0.2, '0.30'],
    ['7', '7.00'],
    ['007.5', '7.50'],
    [' 12.34 ', '12.34'],
    [1999.99, '1999.99'],
  ])('formats amount %s as %s', (input, expected) => {
    expect(formatAmount(input)).toBe(expected);
    expect(buildUpiLink({ payeeVpa: 'a@b1', amount: input })).toContain(`am=${expected}&`);
  });
});

describe('validation errors', () => {
  it.each([
    ['no payee', { payeeVpa: '' }, 'MISSING_PAYEE'],
    ['no @', { payeeVpa: 'shopbank' }, 'INVALID_VPA'],
    ['two @', { payeeVpa: 'a@b@c' }, 'INVALID_VPA'],
    ['space in VPA', { payeeVpa: 'a b@bank' }, 'INVALID_VPA'],
    ['one-char handle', { payeeVpa: 'shop@b' }, 'INVALID_VPA'],
    ['3 decimals (number)', { payeeVpa: 'a@bank', amount: 10.001 }, 'AMOUNT_PRECISION'],
    ['rounds to zero', { payeeVpa: 'a@bank', amount: 1e-9 }, 'AMOUNT_PRECISION'],
    ['3 decimals (string)',{ payeeVpa: 'a@bank', amount: '10.001' }, 'AMOUNT_PRECISION'],
    ['zero amount', { payeeVpa: 'a@bank', amount: 0 }, 'AMOUNT_NOT_POSITIVE'],
    ['zero amount string', { payeeVpa: 'a@bank', amount: '0.00' }, 'AMOUNT_NOT_POSITIVE'],
    ['negative amount', { payeeVpa: 'a@bank', amount: -5 }, 'AMOUNT_NOT_POSITIVE'],
    ['negative amount string', { payeeVpa: 'a@bank', amount: '-5' }, 'AMOUNT_NOT_POSITIVE'],
    ['NaN', { payeeVpa: 'a@bank', amount: Number.NaN }, 'INVALID_AMOUNT'],
    ['Infinity', { payeeVpa: 'a@bank', amount: Infinity }, 'INVALID_AMOUNT'],
    ['exponent string', { payeeVpa: 'a@bank', amount: '1e3' }, 'INVALID_AMOUNT'],
    ['grouped string', { payeeVpa: 'a@bank', amount: '1,000' }, 'INVALID_AMOUNT'],
    ['too large', { payeeVpa: 'a@bank', amount: 1e15 }, 'AMOUNT_TOO_LARGE'],
    ['USD', { payeeVpa: 'a@bank', currency: 'USD' }, 'UNSUPPORTED_CURRENCY'],
    ['MCC too short', { payeeVpa: 'a@bank', merchantCode: '541' }, 'INVALID_MERCHANT_CODE'],
    ['MCC letters', { payeeVpa: 'a@bank', merchantCode: 'ABCD' }, 'INVALID_MERCHANT_CODE'],
    ['non-http url', { payeeVpa: 'a@bank', url: 'javascript:alert(1)' }, 'INVALID_URL'],
    ['relative url', { payeeVpa: 'a@bank', url: '/orders/1' }, 'INVALID_URL'],
    ['blank name', { payeeVpa: 'a@bank', payeeName: '   ' }, 'EMPTY_FIELD'],
    ['newline in note', { payeeVpa: 'a@bank', note: 'line1\nline2' }, 'INVALID_TEXT'],
  ] as [string, UpiPayment, string][])('%s -> %s', (_label, payment, code) => {
    expect(codeOf(() => buildUpiLink(payment))).toBe(code);
  });

  it('reports every problem at once, with the field names', () => {
    const r = validateUpiPayment({ payeeVpa: 'bad', amount: '1.234', merchantCode: '12' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues.map((i) => [i.field, i.code])).toEqual([
      ['payeeVpa', 'INVALID_VPA'],
      ['amount', 'AMOUNT_PRECISION'],
      ['merchantCode', 'INVALID_MERCHANT_CODE'],
    ]);
    try {
      buildUpiLink({ payeeVpa: 'bad', amount: '1.234', merchantCode: '12' });
    } catch (e) {
      expect(e).toBeInstanceOf(UpiError);
      expect((e as UpiError).issues).toHaveLength(3);
      expect((e as UpiError).message).toMatch(/and 2 more/);
    }
  });

  it('formatAmount throws RangeError on bad input', () => {
    expect(() => formatAmount('abc')).toThrow(RangeError);
  });

  it('isValidVpa', () => {
    expect(isValidVpa('name.surname-1_x@okbank')).toBe(true);
    expect(isValidVpa('9876543210@upi')).toBe(true);
    expect(isValidVpa('@bank')).toBe(false);
    expect(isValidVpa('name@')).toBe(false);
  });
});

describe('encoding of special characters', () => {
  it('percent-encodes reserved characters so they cannot inject parameters', () => {
    const link = buildUpiLink({ payeeVpa: 'a@bank', note: 'tea & cake=50%', payeeName: 'A+B Café' });
    expect(link).toBe('upi://pay?pa=a@bank&pn=A%2BB%20Caf%C3%A9&cu=INR&tn=tea%20%26%20cake%3D50%25');
    expect(link.split('&')).toHaveLength(4);
  });

  it('uses %20 for spaces and keeps @ literal', () => {
    expect(encodeUpiValue('a b@c')).toBe('a%20b@c');
  });

  it('encodes non-Latin scripts and emoji as UTF-8', () => {
    const p = { payeeVpa: 'a@bank', payeeName: 'चाय दुकान', note: 'thanks 🙏' };
    const link = buildUpiLink(p);
    expect(link).not.toMatch(/[^\x21-\x7e]/);
    expect(parseUpiLink(link)).toMatchObject({ payeeName: 'चाय दुकान', note: 'thanks 🙏' });
  });

  it.each(['?', '#', '/', ':', ';', ',', "'", '"', '<', '>', '\\', '[', ']'])('round-trips %s in a note', (ch) => {
    const note = `x${ch}y`;
    expect(parseUpiLink(buildUpiLink({ payeeVpa: 'a@bank', note })).note).toBe(note);
  });
});

describe('parseUpiLink', () => {
  it('round-trips a full payment', () => {
    const link = buildUpiLink(full);
    expect(parseUpiLink(link)).toEqual({
      payeeVpa: 'acme.store@okbank',
      payeeName: 'Acme Store',
      amount: '499.50',
      currency: 'INR',
      note: 'Order #1042',
      transactionRef: 'ORD-1042',
      merchantCode: '5411',
      url: 'https://example.com/orders/1042',
      extra: {},
    });
  });

  it('build(parse(link)) is stable', () => {
    const link = buildUpiLink(full);
    const { extra: _extra, ...parsed } = parseUpiLink(link);
    expect(buildUpiLink(parsed as UpiPayment)).toBe(link);
  });

  it('round-trips many generated payments', () => {
    const names = ['Shop', 'A & B', 'x=y', '100% pure', 'Ünïcödé', 'tab-free; text'];
    for (let i = 1; i < 300; i++) {
      const p: UpiPayment = {
        payeeVpa: `user${i}@bank${i % 7}x`,
        payeeName: names[i % names.length]!,
        amount: (i * 37) / 100,
        note: `${names[(i + 3) % names.length]} #${i}`,
        transactionRef: `T${i}`,
      };
      const parsed = parseUpiLink(buildUpiLink(p));
      expect(parsed.payeeName).toBe(p.payeeName);
      expect(parsed.note).toBe(p.note);
      expect(Number(parsed.amount)).toBeCloseTo(p.amount as number, 2);
    }
  });

  it('reads + as space and %2B as plus, and is case-insensitive on scheme and keys', () => {
    expect(parseUpiLink('UPI://PAY?PA=a@bank&PN=Big+Shop&tn=1%2B1')).toEqual({
      payeeVpa: 'a@bank',
      payeeName: 'Big Shop',
      note: '1+1',
      extra: {},
    });
  });

  it('accepts %40 in the payee address and normalizes amount and currency', () => {
    expect(parseUpiLink('upi://pay?pa=a%40bank&am=10&cu=inr')).toEqual({
      payeeVpa: 'a@bank',
      amount: '10.00',
      currency: 'INR',
      extra: {},
    });
  });

  it('keeps unknown parameters in extra', () => {
    expect(parseUpiLink('upi://pay?pa=a@bank&mam=5&mode=02').extra).toEqual({ mam: '5', mode: '02' });
  });

  it.each([
    ['https://pay.example.com?pa=a@bank', 'NOT_UPI_LINK'],
    ['upi://collect?pa=a@bank', 'NOT_UPI_LINK'],
    ['upi://pay', 'MISSING_PAYEE'],
    ['upi://pay?pn=Shop', 'MISSING_PAYEE'],
    ['upi://pay?pa=a@bank&tn=%E0%A4', 'MALFORMED_ENCODING'],
    ['upi://pay?pa=a@bank&am=1&am=2', 'DUPLICATE_PARAM'],
    ['upi://pay?pa=a@bank&am=1.999', 'AMOUNT_PRECISION'],
    ['upi://pay?pa=a@bank&cu=USD', 'UNSUPPORTED_CURRENCY'],
    ['upi://pay?pa=nope', 'INVALID_VPA'],
  ])('rejects %s with %s', (link, code) => {
    expect(codeOf(() => parseUpiLink(link))).toBe(code);
    expect(isValidUpiLink(link)).toBe(false);
  });

  it('lenient mode returns raw values and keeps the first duplicate', () => {
    expect(parseUpiLink('upi://pay?pa=nope&am=1.999&cu=USD&am=2', { strict: false })).toEqual({
      payeeVpa: 'nope',
      amount: '1.999',
      currency: 'USD',
      extra: {},
    });
    expect(codeOf(() => parseUpiLink('upi://pay?pn=x', { strict: false }))).toBe('MISSING_PAYEE');
  });

  it('rejects non-strings', () => {
    expect(codeOf(() => parseUpiLink(42 as unknown as string))).toBe('NOT_UPI_LINK');
  });
});
