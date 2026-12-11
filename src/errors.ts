/** Machine-readable reason a UPI payment or link was rejected. */
export type UpiErrorCode =
  | 'MISSING_PAYEE'
  | 'INVALID_VPA'
  | 'EMPTY_FIELD'
  | 'INVALID_TEXT'
  | 'INVALID_AMOUNT'
  | 'AMOUNT_NOT_POSITIVE'
  | 'AMOUNT_PRECISION'
  | 'AMOUNT_TOO_LARGE'
  | 'UNSUPPORTED_CURRENCY'
  | 'INVALID_MERCHANT_CODE'
  | 'INVALID_URL'
  | 'NOT_UPI_LINK'
  | 'MALFORMED_ENCODING'
  | 'DUPLICATE_PARAM';

/** The field a problem refers to, using the friendly names of {@link UpiPayment}. */
export type UpiField =
  | 'payeeVpa'
  | 'payeeName'
  | 'amount'
  | 'currency'
  | 'note'
  | 'transactionRef'
  | 'merchantCode'
  | 'url'
  | 'link';

export interface UpiIssue {
  code: UpiErrorCode;
  field: UpiField;
  message: string;
}

/** Thrown by the building and parsing functions. `issues` lists every problem found, `code`/`field` the first. */
export class UpiError extends Error {
  readonly code: UpiErrorCode;
  readonly field: UpiField;
  readonly issues: readonly UpiIssue[];

  constructor(issues: readonly UpiIssue[]) {
    const first = issues[0];
    if (!first) throw new TypeError('UpiError needs at least one issue');
    super(issues.length === 1 ? first.message : `${first.message} (and ${issues.length - 1} more)`);
    this.name = 'UpiError';
    this.code = first.code;
    this.field = first.field;
    this.issues = issues;
  }
}
