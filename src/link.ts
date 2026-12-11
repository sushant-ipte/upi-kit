import { UpiError, type UpiField, type UpiIssue } from './errors';
import { validateUpiPayment, type NormalizedUpiPayment, type UpiPayment } from './validate';

/** Deep-link parameter name for each payment field, in the order they are written. */
export const UPI_PARAMS = {
  payeeVpa: 'pa',
  payeeName: 'pn',
  amount: 'am',
  currency: 'cu',
  note: 'tn',
  transactionRef: 'tr',
  merchantCode: 'mc',
  url: 'url',
} as const satisfies Record<Exclude<UpiField, 'link'>, string>;

type PaymentKey = keyof typeof UPI_PARAMS;
const FIELD_BY_PARAM = new Map<string, PaymentKey>(
  (Object.entries(UPI_PARAMS) as [PaymentKey, string][]).map(([field, param]) => [param, field]),
);

/**
 * Percent-encodes a parameter value. Spaces become `%20` (not `+`), and `@` is
 * left as-is because it is legal in a query and some payment apps do not
 * decode `%40` inside the payee address.
 */
export function encodeUpiValue(value: string): string {
  return encodeURIComponent(value).replace(/%40/g, '@');
}

/**
 * Builds a `upi://pay?...` deep link. Validates and normalizes the payment
 * first and throws a {@link UpiError} listing every problem if it is invalid.
 */
export function buildUpiLink(payment: UpiPayment): string {
  const r = validateUpiPayment(payment);
  if (!r.ok) throw new UpiError(r.issues);
  return linkFromNormalized(r.value);
}

function linkFromNormalized(p: NormalizedUpiPayment): string {
  const parts: string[] = [];
  for (const [field, param] of Object.entries(UPI_PARAMS) as [PaymentKey, string][]) {
    const v = p[field];
    if (v !== undefined) parts.push(`${param}=${encodeUpiValue(v)}`);
  }
  return `upi://pay?${parts.join('&')}`;
}

/** A parsed link. Fields use the same names as {@link UpiPayment}; unknown parameters land in `extra`. */
export interface ParsedUpiLink {
  payeeVpa: string;
  payeeName?: string;
  /** Always a 2-decimal string in strict mode, e.g. `"499.00"`. */
  amount?: string;
  currency?: string;
  note?: string;
  transactionRef?: string;
  merchantCode?: string;
  url?: string;
  /** Parameters this library does not model (e.g. `mam`, `tid`), decoded, keyed by their link name. */
  extra: Record<string, string>;
}

export interface ParseOptions {
  /**
   * When true (default) the link must use the `upi://pay` form, have no
   * repeated parameters, and pass the same validation as {@link buildUpiLink}.
   * When false the decoded values are returned as they are (still requires
   * `upi://pay` and a `pa` parameter).
   */
  strict?: boolean;
}

const LINK_RE = /^upi:\/\/pay\/?(?:\?(.*))?$/is;

/**
 * Parses a `upi://pay?...` link back into an object. `+` in a value is read
 * as a space (form encoding, as many QR generators emit), `%2B` as a literal
 * plus. Throws {@link UpiError} on anything that is not a usable UPI link.
 */
export function parseUpiLink(link: string, options: ParseOptions = {}): ParsedUpiLink {
  const strict = options.strict ?? true;
  const fail = (code: UpiIssue['code'], message: string, field: UpiField = 'link'): never => {
    throw new UpiError([{ code, field, message }]);
  };

  if (typeof link !== 'string') return fail('NOT_UPI_LINK', 'link must be a string');
  const m = LINK_RE.exec(link.trim());
  if (!m) return fail('NOT_UPI_LINK', 'link must start with upi://pay');

  const fields: Partial<Record<PaymentKey, string>> = {};
  const extra: Record<string, string> = {};
  const seen = new Set<string>();

  for (const pair of (m[1] ?? '').split('&')) {
    if (pair === '') continue;
    const eq = pair.indexOf('=');
    const rawKey = eq === -1 ? pair : pair.slice(0, eq);
    const rawValue = eq === -1 ? '' : pair.slice(eq + 1);
    const key = decode(rawKey, fail).toLowerCase();
    const value = decode(rawValue, fail);
    if (seen.has(key)) {
      if (strict) fail('DUPLICATE_PARAM', `parameter "${key}" appears more than once`);
      continue; // lenient: first one wins
    }
    seen.add(key);
    const field = FIELD_BY_PARAM.get(key);
    if (field) fields[field] = value;
    else extra[key] = value;
  }

  if (fields.payeeVpa === undefined || fields.payeeVpa.trim() === '') {
    return fail('MISSING_PAYEE', 'link has no pa (payee address) parameter', 'payeeVpa');
  }

  if (!strict) return { ...fields, payeeVpa: fields.payeeVpa, extra };

  const r = validateUpiPayment({
    ...fields,
    payeeVpa: fields.payeeVpa,
    currency: fields.currency as 'INR' | undefined,
  });
  if (!r.ok) throw new UpiError(r.issues);
  const { currency, ...rest } = r.value;
  // Only report a currency if the link actually carried one.
  return fields.currency === undefined ? { ...rest, extra } : { ...rest, currency, extra };
}

function decode(s: string, fail: (code: 'MALFORMED_ENCODING', message: string) => never): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return fail('MALFORMED_ENCODING', `"${s}" is not valid percent-encoding`);
  }
}

/** True if `link` is a valid UPI payment link under strict parsing. */
export function isValidUpiLink(link: string): boolean {
  try {
    parseUpiLink(link);
    return true;
  } catch {
    return false;
  }
}
