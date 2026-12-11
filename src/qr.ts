import QRCode from 'qrcode';
import { buildUpiLink, parseUpiLink } from './link';
import type { UpiPayment } from './validate';

export interface QrSvgOptions {
  /** Error correction level. Default `M`, which most UPI apps scan reliably. */
  errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
  /** Quiet zone around the code, in modules. Default 4 (the QR spec minimum). */
  margin?: number;
  /** Rendered width/height in pixels. Default: the natural module size. */
  width?: number;
  /** Colour of the dark modules, `#rrggbb` or `#rrggbbaa`. Default `#000000`. */
  dark?: string;
  /** Background colour, `#rrggbb` or `#rrggbbaa`. Default `#ffffff`. */
  light?: string;
}

/**
 * Renders a UPI payment (or an existing `upi://pay` link) as an SVG string.
 * A payment object is built with {@link buildUpiLink}; a link string is
 * validated with strict {@link parseUpiLink} and encoded unchanged.
 */
export async function toQrSvg(input: UpiPayment | string, options: QrSvgOptions = {}): Promise<string> {
  let link: string;
  if (typeof input === 'string') {
    parseUpiLink(input);
    link = input.trim();
  } else {
    link = buildUpiLink(input);
  }
  return QRCode.toString(link, {
    type: 'svg',
    errorCorrectionLevel: options.errorCorrectionLevel ?? 'M',
    margin: options.margin ?? 4,
    ...(options.width !== undefined ? { width: options.width } : {}),
    color: { dark: options.dark ?? '#000000', light: options.light ?? '#ffffff' },
  });
}
