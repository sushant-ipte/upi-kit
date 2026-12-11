import type { UpiErrorCode, UpiField, UpiIssue } from './errors';

/**
 * A UPI payment request, using readable names. The deep-link parameter each
 * field maps to is shown in brackets.
 */
export interface UpiPayment {
  /** Payee virtual payment address, e.g. `shop@bank` [pa]. Required. */
  payeeVpa: string;
  /** Payee display name [pn]. */
  payeeName?: string;
  /** Amount in rupees, at most 2 decimal places, e.g. `499`, `499.5` or `"499.50"` [am]. Omit to let the payer enter it. */
  amount?: number | string;
  /** Currency [cu]. Only `INR` is supported; it is always written to the link. */
  currency?: 'INR';
  /** Transaction note shown to the payer [tn]. */
  note?: string;
  /** Your reference for this payment, e.g. an order id [tr]. */
  transactionRef?: string;
  /** 4-digit merchant category code [mc]. */
  merchantCode?: string;
  /** An http(s) link with details about the payment [url]. */
  url?: string;
}

/** A payment after validation: trimmed strings and the amount as a fixed 2-decimal string. */
export interface NormalizedUpiPayment {
  payeeVpa: string;
  payeeName?: string;
  amount?: string;
  currency: 'INR';
  note?: string;
  transactionRef?: string;
  merchantCode?: string;
  url?: string;
}

export type UpiValidation =
  | { ok: true; value: NormalizedUpiPayment }
  | { ok: false; issues: UpiIssue[] };

/**
 * Local part: letters, digits, `.`, `_`, `-` (1-256 chars, starting with a letter or digit).
 * Handle: letters, digits, `.`, `-` (2-64 chars, starting with a letter or digit).
 */
const VPA_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,255}@[A-Za-z0-9][A-Za-z0-9.-]{1,63}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const AMOUNT_STRING_RE = /^(\d+)(?:\.(\d{1,2}))?$/;
const MCC_RE = /^\d{4}$/;
/** Largest rupee amount that still has exact paise in a JS number. */
const MAX_AMOUNT = Math.floor(Number.MAX_SAFE_INTEGER / 100);

/** True if `vpa` looks like a UPI virtual payment address (`name@handle`). */
export function isValidVpa(vpa: string): boolean {
  return typeof vpa === 'string' && VPA_RE.test(vpa.trim());
}

type AmountResult = { ok: true; value: string } | { ok: false; code: UpiErrorCode; message: string };

/**
 * Formats a rupee amount as the `am` value: a plain decimal string with exactly
 * 2 decimal places. Rejects non-numeric input, zero/negative amounts, and
 * more than 2 decimal places.
 */
export function formatAmount(amount: number | string): string {
  const r = checkAmount(amount);
  if (!r.ok) throw new RangeError(r.message);
  return r.value;
}

function checkAmount(amount: number | string): AmountResult {
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) return { ok: false, code: 'INVALID_AMOUNT', message: 'amount must be a finite number' };
    if (amount <= 0) return { ok: false, code: 'AMOUNT_NOT_POSITIVE', message: 'amount must be greater than 0' };
    if (amount > MAX_AMOUNT) return { ok: false, code: 'AMOUNT_TOO_LARGE', message: `amount must be at most ${MAX_AMOUNT}` };
    const paise = Math.round(amount * 100);
    // Tolerate binary float noise (0.1 + 0.2) but not a real third decimal (1.005 is ambiguous, 1.001 is wrong).
    if (paise === 0 || Math.abs(amount * 100 - paise) > 1e-6) {
      return { ok: false, code: 'AMOUNT_PRECISION', message: 'amount must have at most 2 decimal places' };
    }
    return { ok: true, value: paiseToString(paise) };
  }
  if (typeof amount !== 'string') return { ok: false, code: 'INVALID_AMOUNT', message: 'amount must be a number or a numeric string' };
  const s = amount.trim();
  const m = AMOUNT_STRING_RE.exec(s);
  if (!m) {
    if (/^\d+\.\d{3,}$/.test(s)) return { ok: false, code: 'AMOUNT_PRECISION', message: 'amount must have at most 2 decimal places' };
    if (/^-\d/.test(s)) return { ok: false, code: 'AMOUNT_NOT_POSITIVE', message: 'amount must be greater than 0' };
    return { ok: false, code: 'INVALID_AMOUNT', message: `amount "${amount}" is not a plain decimal number like 499 or 499.50` };
  }
  const rupees = m[1]!.replace(/^0+(?=\d)/, '');
  const fraction = (m[2] ?? '').padEnd(2, '0');
  if (rupees.length > String(MAX_AMOUNT).length || Number(rupees) > MAX_AMOUNT) {
    return { ok: false, code: 'AMOUNT_TOO_LARGE', message: `amount must be at most ${MAX_AMOUNT}` };
  }
  if (Number(rupees) === 0 && fraction === '00') return { ok: false, code: 'AMOUNT_NOT_POSITIVE', message: 'amount must be greater than 0' };
  return { ok: true, value: `${rupees}.${fraction}` };
}

function paiseToString(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  return `${rupees}.${String(rest).padStart(2, '0')}`;
}

/** Checks a payment and returns either its normalized form or every problem found. Never throws. */
export function validateUpiPayment(payment: UpiPayment): UpiValidation {
  const issues: UpiIssue[] = [];
  const add = (field: UpiField, code: UpiErrorCode, message: string) => issues.push({ field, code, message });

  if (payment === null || typeof payment !== 'object') {
    return { ok: false, issues: [{ field: 'payeeVpa', code: 'MISSING_PAYEE', message: 'payment must be an object' }] };
  }

  const value: NormalizedUpiPayment = { payeeVpa: '', currency: 'INR' };

  if (payment.payeeVpa === undefined || payment.payeeVpa === null || String(payment.payeeVpa).trim() === '') {
    add('payeeVpa', 'MISSING_PAYEE', 'payeeVpa (pa) is required');
  } else if (!isValidVpa(String(payment.payeeVpa))) {
    add('payeeVpa', 'INVALID_VPA', `payeeVpa "${payment.payeeVpa}" is not a valid UPI address like name@bank`);
  } else {
    value.payeeVpa = String(payment.payeeVpa).trim();
  }

  const text = (field: 'payeeName' | 'note' | 'transactionRef', raw: unknown) => {
    if (raw === undefined || raw === null) return;
    if (typeof raw !== 'string') return add(field, 'INVALID_TEXT', `${field} must be a string`);
    const s = raw.trim();
    if (s === '') return add(field, 'EMPTY_FIELD', `${field} must not be empty when given`);
    if (CONTROL_RE.test(s)) return add(field, 'INVALID_TEXT', `${field} must not contain control characters`);
    value[field] = s;
  };
  text('payeeName', payment.payeeName);
  text('note', payment.note);
  text('transactionRef', payment.transactionRef);

  if (payment.amount !== undefined && payment.amount !== null && payment.amount !== '') {
    const r = checkAmount(payment.amount);
    if (r.ok) value.amount = r.value;
    else add('amount', r.code, r.message);
  }

  if (payment.currency !== undefined && payment.currency !== null) {
    if (String(payment.currency).trim().toUpperCase() !== 'INR') {
      add('currency', 'UNSUPPORTED_CURRENCY', `currency "${payment.currency}" is not supported; UPI links are INR only`);
    }
  }

  if (payment.merchantCode !== undefined && payment.merchantCode !== null) {
    const mc = String(payment.merchantCode).trim();
    if (!MCC_RE.test(mc)) add('merchantCode', 'INVALID_MERCHANT_CODE', 'merchantCode (mc) must be a 4-digit category code');
    else value.merchantCode = mc;
  }

  if (payment.url !== undefined && payment.url !== null) {
    const u = String(payment.url).trim();
    if (!isHttpUrl(u)) add('url', 'INVALID_URL', 'url must be an absolute http or https URL');
    else value.url = u;
  }

  return issues.length ? { ok: false, issues } : { ok: true, value };
}

function isHttpUrl(s: string): boolean {
  if (CONTROL_RE.test(s) || /\s/.test(s)) return false;
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '';
  } catch {
    return false;
  }
}
