import qrcode from 'qrcode-generator';

/** A QR code as one SVG path on a grid of modules, so the page can style it. */
const cache = new Map();
export function qrPath(text) {
  if (!cache.has(text)) {
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    const size = code.getModuleCount();
    let path = '';
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    cache.set(text, { size, path });
  }
  return cache.get(text);
}
