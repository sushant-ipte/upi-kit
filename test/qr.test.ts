import { describe, expect, it } from 'vitest';
import { UpiError, toQrSvg } from '../src';

describe('toQrSvg', () => {
  it('renders a payment object as an SVG string', async () => {
    const svg = await toQrSvg({ payeeVpa: 'shop@bank', payeeName: 'Shop', amount: 10 });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('</svg>');
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain('stroke="#000000"');
  });

  it('accepts an existing link and applies options', async () => {
    const svg = await toQrSvg('upi://pay?pa=shop@bank&cu=INR', { width: 256, dark: '#112233', light: '#00000000', margin: 2 });
    expect(svg).toContain('width="256"');
    expect(svg).toContain('#112233');
  });

  it('is deterministic for the same input', async () => {
    const a = await toQrSvg({ payeeVpa: 'shop@bank' });
    const b = await toQrSvg('upi://pay?pa=shop@bank&cu=INR');
    expect(a).toBe(b);
  });

  it('rejects invalid payments and links before rendering', async () => {
    await expect(toQrSvg({ payeeVpa: 'not-a-vpa' })).rejects.toBeInstanceOf(UpiError);
    await expect(toQrSvg('https://example.com')).rejects.toBeInstanceOf(UpiError);
  });
});
