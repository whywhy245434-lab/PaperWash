'use strict';

const assert = require('assert');
const Processor = require('../processor.js');
const PDFExporter = require('../pdf_export.js');

function testProcessor() {
  const width = 160;
  const height = 160;
  const src = new Uint8ClampedArray(width * height * 4);

  // Fill with uneven diagonal shadow paper background (from light 235,230,220 to dark shadow 115,108,98)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = (x + y) / (width + height);
      const idx = (y * width + x) * 4;
      src[idx] = Math.round(235 - t * 120);
      src[idx + 1] = Math.round(230 - t * 122);
      src[idx + 2] = Math.round(220 - t * 122);
      src[idx + 3] = 255;
    }
  }

  function paintRect(x0, y0, w, h, r, g, b) {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const idx = (y * width + x) * 4;
        src[idx] = r;
        src[idx + 1] = g;
        src[idx + 2] = b;
      }
    }
  }

  // Printed black text block at (20, 20)
  paintRect(20, 20, 10, 10, 34, 36, 40);
  // Red teacher ink block at (60, 40)
  paintRect(60, 40, 10, 10, 215, 32, 38);
  // Blue student ink block at (100, 90) (inside shadow!)
  paintRect(100, 90, 10, 10, 22, 68, 175);

  function pixelAt(buf, x, y) {
    const idx = (y * width + x) * 4;
    return [buf[idx], buf[idx + 1], buf[idx + 2]];
  }

  // Case 1: Full wash (shadow removal + red + blue)
  const fullRes = Processor.processExamBuffer(src, width, height, {
    shadowRemoval: true,
    whitening: 62,
    contrast: 55,
    removeRed: true,
    redStrength: 68,
    removeBlue: true,
    blueStrength: 68
  });

  const bgShadowPixel = pixelAt(fullRes.washed, 145, 145);
  assert(
    bgShadowPixel[0] >= 245 && bgShadowPixel[1] >= 245 && bgShadowPixel[2] >= 245,
    `Expected shadowed paper to become pure white, got ${bgShadowPixel}`
  );

  const blackTextPixel = pixelAt(fullRes.washed, 25, 25);
  assert(
    blackTextPixel[0] <= 40 && blackTextPixel[1] <= 40 && blackTextPixel[2] <= 40,
    `Expected black printed text to stay dark, got ${blackTextPixel}`
  );

  const redInkWashed = pixelAt(fullRes.washed, 65, 45);
  assert(
    redInkWashed[0] >= 245 && redInkWashed[1] >= 245 && redInkWashed[2] >= 245,
    `Expected red ink to be erased to white, got ${redInkWashed}`
  );

  const blueInkWashed = pixelAt(fullRes.washed, 105, 95);
  assert(
    blueInkWashed[0] >= 245 && blueInkWashed[1] >= 245 && blueInkWashed[2] >= 245,
    `Expected blue ink to be erased to white, got ${blueInkWashed}`
  );

  // Verify `whitened` buffer preserves colored ink for Local Restore Brush
  const blueInkWhitened = pixelAt(fullRes.whitened, 105, 95);
  assert(
    blueInkWhitened[2] > blueInkWhitened[0] + 60,
    `Expected whitened buffer to preserve blue ink for Restore Brush, got ${blueInkWhitened}`
  );

  // Case 2: Red-only removal should keep blue ink intact
  const redOnlyRes = Processor.processExamBuffer(src, width, height, {
    shadowRemoval: true,
    whitening: 62,
    contrast: 55,
    removeRed: true,
    redStrength: 68,
    removeBlue: false,
    blueStrength: 68
  });

  const redErased = pixelAt(redOnlyRes.washed, 65, 45);
  const blueKept = pixelAt(redOnlyRes.washed, 105, 95);
  assert(redErased[0] >= 245 && redErased[1] >= 245, `Red should be erased in redOnly mode: ${redErased}`);
  assert(blueKept[2] > blueKept[0] + 60, `Blue should be preserved in redOnly mode: ${blueKept}`);

  console.log('[PASS] processor.js: shadow removal, red/blue independent erasure, black text preservation, restore buffer.');
}

function testPdfExporter() {
  // Minimal valid JPEG SOI..EOI dummy bytes for structural PDF verification
  const dummyJpeg1 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
  const dummyJpeg2 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);

  const pdfBytes = PDFExporter.buildA4Pdf([
    { jpegBytes: dummyJpeg1, width: 1240, height: 1754 },
    { jpegBytes: dummyJpeg2, width: 1754, height: 1240 }
  ]);

  const text = Buffer.from(pdfBytes).toString('latin1');
  assert(text.startsWith('%PDF-1.4\n'), 'PDF must start with %PDF-1.4');
  assert(text.trimEnd().endsWith('%%EOF'), 'PDF must end with %%EOF');
  assert(text.includes('/Type /Catalog /Pages 2 0 R'), 'PDF must contain Catalog');
  assert(text.includes('/Count 2'), 'PDF must declare 2 pages');
  assert(text.includes('/Filter /DCTDecode'), 'PDF must embed JPEG streams with /DCTDecode');
  assert(text.includes('/MediaBox [0 0 595.28 841.89]'), 'Page 1 must be portrait A4');
  assert(text.includes('/MediaBox [0 0 841.89 595.28]'), 'Page 2 must auto-orient to landscape A4');

  // Verify every xref offset actually points to "<objNum> 0 obj"
  const xrefIdx = text.indexOf('\nxref\n');
  assert(xrefIdx > 0, 'PDF must contain xref table');
  const xrefSection = text.slice(xrefIdx + 1);
  const lines = xrefSection.split('\n');
  // lines[0] = 'xref', lines[1] = '0 9', lines[2] = '0000000000 65535 f '
  const count = Number(lines[1].split(' ')[1]);
  assert.strictEqual(count, 9, 'Expected 9 xref entries (0 + 2 root + 2*3 page objs)');
  for (let objNum = 1; objNum < count; objNum++) {
    const offset = Number(lines[2 + objNum].slice(0, 10));
    const slice = text.slice(offset, offset + 12);
    assert(
      slice.startsWith(`${objNum} 0 obj`),
      `xref offset for object ${objNum} (${offset}) pointed to "${slice}" instead of "${objNum} 0 obj"`
    );
  }

  console.log(`[PASS] pdf_export.js: valid multi-page A4 %PDF-1.4 (${pdfBytes.length} bytes, ${count - 1} objects, exact xref offsets).`);
}

testProcessor();
testPdfExporter();
console.log('ALL UNIT TESTS PASSED.');
