/**
 * SVG QR codes (vendored qrcode-generator), shared by every surface that
 * shows a scannable link. Type 0 (auto size) + error correction M, with a
 * cellSize/margin that render at natural size so modules stay crisp without
 * scaling.
 */
import qrcode from '../vendor/qrcode.js';

export function qrSvg(text, { cellSize = 5, margin = 20, alt = 'QR code — scan to open this link' } = {}) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize, margin, alt });
}
