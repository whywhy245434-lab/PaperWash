'use strict';

const assert = require('assert');
const Processor = require('../processor.js');
const Deskew = require('../deskew.js');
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

function testUnsharpMask() {
  const width = 40;
  const height = 40;
  const buf = new Uint8ClampedArray(width * height * 4);
  // Spotless pure white paper background
  buf.fill(255);

  // Paint a soft/blurred dark text stroke along x = 18..22, y = 10..30
  for (let y = 10; y < 30; y++) {
    for (let x = 16; x <= 24; x++) {
      const dist = Math.abs(x - 20);
      // Soft Gaussian-like blurred dark stroke profile
      const v = Math.min(255, Math.round(65 + dist * 46));
      const idx = (y * width + x) * 4;
      buf[idx] = v;
      buf[idx + 1] = v;
      buf[idx + 2] = v;
      buf[idx + 3] = 255;
    }
  }

  const origCenter = buf[(20 * width + 20) * 4];
  const origBg = buf[(4 * width + 4) * 4];

  const sharpened = Processor.unsharpMask(buf, width, height, 65);
  const sharpCenter = sharpened[(20 * width + 20) * 4];
  const sharpBg = sharpened[(4 * width + 4) * 4];

  assert(
    sharpCenter < origCenter - 10,
    `Expected unsharpMask to darken/sharpen blurred dark text stroke (orig=${origCenter}, sharp=${sharpCenter})`
  );
  assert.strictEqual(
    sharpBg,
    255,
    `Expected pure white paper background to stay spotless 255 (orig=${origBg}, sharp=${sharpBg})`
  );

  // Also test ImageData-style call signature
  const imgDataOut = Processor.unsharpMask({ data: buf, width, height }, 65);
  assert.strictEqual(imgDataOut.width, width);
  assert.strictEqual(imgDataOut.data[(20 * width + 20) * 4], sharpCenter);

  console.log(`[PASS] processor.js unsharpMask: blurred stroke sharpened (${origCenter} -> ${sharpCenter}), white background preserved (255).`);
}

function testDeskew() {
  // 1. Verify 3x3 homography maps all 4 corners accurately (error < 1e-4)
  const srcQuad = [
    { x: 120, y: 80 },
    { x: 860, y: 110 },
    { x: 940, y: 1280 },
    { x: 50, y: 1220 }
  ];
  const dstQuad = [
    { x: 0, y: 0 },
    { x: 800, y: 0 },
    { x: 800, y: 1120 },
    { x: 0, y: 1120 }
  ];

  const H = Deskew.computeHomography(srcQuad, dstQuad);
  assert(H && H.length === 9, 'computeHomography must return 9-element matrix');
  for (let i = 0; i < 4; i++) {
    const mapped = Deskew.applyHomography(H, srcQuad[i].x, srcQuad[i].y);
    const err = Math.hypot(mapped.x - dstQuad[i].x, mapped.y - dstQuad[i].y);
    assert(
      err < 1e-4,
      `Corner ${i} homography error too large: ${err} (got ${mapped.x},${mapped.y}, expected ${dstQuad[i].x},${dstQuad[i].y})`
    );
  }

  // 2. Verify warpPerspectiveBuffer on a synthetic skewed paper on a dark desk
  const sw = 200;
  const sh = 240;
  const src = new Uint8ClampedArray(sw * sh * 4);
  // Dark wooden desk background (50, 40, 35)
  for (let i = 0; i < sw * sh; i++) {
    src[i * 4] = 50;
    src[i * 4 + 1] = 40;
    src[i * 4 + 2] = 35;
    src[i * 4 + 3] = 255;
  }

  // Draw a bright white sheet inside normalized trapezoid [0.15,0.12], [0.85,0.15], [0.90,0.88], [0.10,0.85]
  const paperQuad = [
    { x: 0.15, y: 0.12 },
    { x: 0.85, y: 0.15 },
    { x: 0.90, y: 0.88 },
    { x: 0.10, y: 0.85 }
  ];
  for (let y = 0; y < sh; y++) {
    const ny = y / (sh - 1);
    if (ny < 0.12 || ny > 0.88) continue;
    const t = (ny - 0.12) / (0.88 - 0.12);
    const leftX = (0.15 + (0.10 - 0.15) * t) * (sw - 1);
    const rightX = (0.85 + (0.90 - 0.85) * t) * (sw - 1);
    for (let x = Math.ceil(leftX); x <= Math.floor(rightX); x++) {
      const idx = (y * sw + x) * 4;
      src[idx] = 245;
      src[idx + 1] = 245;
      src[idx + 2] = 242;
      src[idx + 3] = 255;
    }
  }

  const warped = Deskew.warpPerspectiveBuffer(src, sw, sh, paperQuad);
  assert(warped.width >= 100 && warped.height >= 140, `Unexpected warped dimensions: ${warped.width}x${warped.height}`);
  assert.strictEqual(warped.data.length, warped.width * warped.height * 4);

  // Verify no NaN/corrupt alpha and center pixel is bright white paper
  const midIdx = (Math.floor(warped.height / 2) * warped.width + Math.floor(warped.width / 2)) * 4;
  assert(
    warped.data[midIdx] >= 240 && warped.data[midIdx + 1] >= 240 && warped.data[midIdx + 2] >= 238,
    `Expected warped center pixel to be bright paper, got [${warped.data[midIdx]},${warped.data[midIdx + 1]},${warped.data[midIdx + 2]}]`
  );
  assert.strictEqual(warped.data[midIdx + 3], 255, 'Expected opaque alpha 255');

  // 3. Verify detectPaperQuadFromBuffer finds valid quad on dark desk AND safe fallback on full-frame bright sheet
  const detRes = Deskew.detectPaperQuadFromBuffer(src, sw, sh);
  assert.strictEqual(detRes.detected, true, 'Expected detected=true for bright sheet on dark desk');
  assert.strictEqual(detRes.points8.length, 8, 'Expected 8-point result from detectPaperQuadFromBuffer');
  assert(Deskew.isValidQuad(detRes.points8.slice(0, 4), 0.15), 'Detected paper quad on dark desk must be valid');

  const fullWhite = new Uint8ClampedArray(100 * 100 * 4);
  fullWhite.fill(245);
  const fallbackRes = Deskew.detectPaperQuadFromBuffer(fullWhite, 100, 100);
  assert.strictEqual(fallbackRes.detected, false, 'Expected detected=false for full-frame bright sheet');
  assert(Deskew.isValidQuad(fallbackRes.points8.slice(0, 4), 0.5), 'Fallback quad on full-frame sheet must be valid');
  assert(Math.abs(fallbackRes.points8[0].x - 0.04) < 1e-6, 'Full-frame bright sheet should use safe 0.04 inset fallback');

  console.log(`[PASS] deskew.js: 3x3 homography (<1e-4 error), bilinear warp (${warped.width}x${warped.height}), auto quad detection + safe fallback.`);
}

function testRotatedShadowedPaperAndOutOfBoundsWarp() {
  // 1. Construct a rotated trapezoid paper sheet (with dark shadow & printed text) on a warm brown wooden desk
  const sw = 320;
  const sh = 400;
  const src = new Uint8ClampedArray(sw * sh * 4);

  // Fill warm brown wooden desk with realistic wood-grain bands
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const grain = Math.sin(y * 0.18 + Math.sin(x * 0.03) * 2.5) * 8;
      const idx = (y * sw + x) * 4;
      src[idx] = Math.round(138 + grain);
      src[idx + 1] = Math.round(92 + grain * 0.7);
      src[idx + 2] = Math.round(54 + grain * 0.45);
      src[idx + 3] = 255;
    }
  }

  // Rotated trapezoid paper corners (normalized)
  const trueCorners = [
    { x: 0.22, y: 0.14 }, // TL
    { x: 0.86, y: 0.24 }, // TR
    { x: 0.76, y: 0.88 }, // BR
    { x: 0.12, y: 0.76 }  // BL
  ];

  // Point-in-convex-polygon test (clockwise in y-down screen coords)
  function insideQuad(nx, ny, quad) {
    for (let i = 0; i < 4; i++) {
      const a = quad[i];
      const b = quad[(i + 1) % 4];
      const cross = (b.x - a.x) * (ny - a.y) - (b.y - a.y) * (nx - a.x);
      if (cross < 0) return false;
    }
    return true;
  }

  for (let y = 0; y < sh; y++) {
    const ny = y / (sh - 1);
    for (let x = 0; x < sw; x++) {
      const nx = x / (sw - 1);
      if (!insideQuad(nx, ny, trueCorners)) continue;

      // Cast a strong diagonal dark shadow across the bottom-right half of the paper
      const shadowDiag = (nx + ny - 0.85) * 1.4;
      const shadowFactor = Math.max(0, Math.min(1, shadowDiag));
      let r = Math.round(240 - shadowFactor * 128); // drops to ~112 in deep shadow!
      let g = Math.round(238 - shadowFactor * 128);
      let b = Math.round(233 - shadowFactor * 126);

      // Add dark printed text stripes inside the sheet to test morphological closing
      if (y % 22 >= 10 && y % 22 <= 12 && nx > 0.28 && nx < 0.72) {
        r = 35; g = 35; b = 38;
      }

      const idx = (y * sw + x) * 4;
      src[idx] = r;
      src[idx + 1] = g;
      src[idx + 2] = b;
      src[idx + 3] = 255;
    }
  }

  const result = Deskew.detectPaperQuadFromBuffer(src, sw, sh);
  assert.strictEqual(result.detected, true, 'Expected detectPaperQuadFromBuffer to detect rotated shadowed paper on wooden desk');
  assert.strictEqual(result.points8.length, 8, 'Expected 8-point output');

  let maxErr = 0;
  for (let i = 0; i < 4; i++) {
    const det = result.points8[i];
    const exp = trueCorners[i];
    const err = Math.hypot(det.x - exp.x, det.y - exp.y);
    if (err > maxErr) maxErr = err;
    assert(
      err <= 0.06,
      `Rotated corner ${i} error ${err.toFixed(4)} exceeds 0.06 (got ${det.x.toFixed(3)},${det.y.toFixed(3)}, expected ${exp.x},${exp.y})`
    );
  }

  // 2. Verify warpCurvedSurfaceBuffer & warpPerspectiveBuffer with out-of-bounds [-0.12, 1.12] corners
  //    produce clean pure white margins (255, 255, 255, 255), NOT stretched edge streaks!
  const bW = 120;
  const bH = 120;
  const coloredImg = new Uint8ClampedArray(bW * bH * 4);
  for (let i = 0; i < bW * bH; i++) {
    coloredImg[i * 4] = 40;
    coloredImg[i * 4 + 1] = 85;
    coloredImg[i * 4 + 2] = 160;
    coloredImg[i * 4 + 3] = 255;
  }

  const oobQuad4 = [
    { x: -0.12, y: -0.12 },
    { x: 1.12, y: -0.12 },
    { x: 1.12, y: 1.12 },
    { x: -0.12, y: 1.12 }
  ];
  const oobPoints8 = Deskew.makeDefaultPoints8(oobQuad4);

  const curvedOut = Deskew.warpCurvedSurfaceBuffer(coloredImg, bW, bH, oobPoints8, 160, 160);
  const perspOut = Deskew.warpPerspectiveBuffer(coloredImg, bW, bH, oobQuad4, 160, 160);

  const marginCoords = [
    [2, 2], [157, 2], [157, 157], [2, 157], [80, 2], [80, 157], [2, 80], [157, 80]
  ];
  for (let i = 0; i < marginCoords.length; i++) {
    const mx = marginCoords[i][0];
    const my = marginCoords[i][1];
    const idx = (my * 160 + mx) * 4;
    assert(
      curvedOut.data[idx] === 255 && curvedOut.data[idx + 1] === 255 && curvedOut.data[idx + 2] === 255 && curvedOut.data[idx + 3] === 255,
      `Expected pure white margin at (${mx},${my}) in warpCurvedSurfaceBuffer, got [${curvedOut.data[idx]},${curvedOut.data[idx + 1]},${curvedOut.data[idx + 2]},${curvedOut.data[idx + 3]}]`
    );
    assert(
      perspOut.data[idx] === 255 && perspOut.data[idx + 1] === 255 && perspOut.data[idx + 2] === 255 && perspOut.data[idx + 3] === 255,
      `Expected pure white margin at (${mx},${my}) in warpPerspectiveBuffer, got [${perspOut.data[idx]},${perspOut.data[idx + 1]},${perspOut.data[idx + 2]},${perspOut.data[idx + 3]}]`
    );
  }

  // Interior center pixel must still preserve the original source image color (40, 85, 160)
  const centerIdx = (80 * 160 + 80) * 4;
  assert(
    Math.abs(curvedOut.data[centerIdx] - 40) <= 2 && Math.abs(curvedOut.data[centerIdx + 2] - 160) <= 2,
    `Expected interior color preserved in warpCurvedSurfaceBuffer, got [${curvedOut.data[centerIdx]},${curvedOut.data[centerIdx + 1]},${curvedOut.data[centerIdx + 2]}]`
  );

  console.log(`[PASS] deskew.js v1.2.1: rotated+shadowed wood-desk auto-detect (max corner err ${(maxErr * 100).toFixed(2)}% <= 6%), out-of-bounds [-0.12, 1.12] warp yields spotless white margins.`);
}

function testCoonsPatchCurvedDewarp() {
  // 1. Verify evalCoonsPatch passes through all 4 corners AND all 4 curved midpoints with < 1e-6 error
  const curvedPts8 = [
    { x: 0.10, y: 0.14 }, // TL
    { x: 0.90, y: 0.16 }, // TR
    { x: 0.92, y: 0.88 }, // BR
    { x: 0.08, y: 0.86 }, // BL
    { x: 0.50, y: 0.06 }, // TM (arched upward!)
    { x: 0.96, y: 0.52 }, // RM (bowed outward right)
    { x: 0.50, y: 0.78 }, // BM (arched upward!)
    { x: 0.04, y: 0.50 }  // LM (bowed outward left)
  ];

  const checks = [
    { u: 0.0, v: 0.0, expected: curvedPts8[0], name: 'TL' },
    { u: 1.0, v: 0.0, expected: curvedPts8[1], name: 'TR' },
    { u: 1.0, v: 1.0, expected: curvedPts8[2], name: 'BR' },
    { u: 0.0, v: 1.0, expected: curvedPts8[3], name: 'BL' },
    { u: 0.5, v: 0.0, expected: curvedPts8[4], name: 'TM' },
    { u: 1.0, v: 0.5, expected: curvedPts8[5], name: 'RM' },
    { u: 0.5, v: 1.0, expected: curvedPts8[6], name: 'BM' },
    { u: 0.0, v: 0.5, expected: curvedPts8[7], name: 'LM' }
  ];

  for (let i = 0; i < checks.length; i++) {
    const c = checks[i];
    const p = Deskew.evalCoonsPatch(curvedPts8, c.u, c.v);
    const err = Math.hypot(p.x - c.expected.x, p.y - c.expected.y);
    assert(
      err < 1e-6,
      `evalCoonsPatch(${c.u}, ${c.v}) [${c.name}] error too large: ${err} (got ${p.x},${p.y}, expected ${c.expected.x},${c.expected.y})`
    );
  }

  // Verify makeDefaultPoints8 produces straight midpoints
  const def8 = Deskew.makeDefaultPoints8(curvedPts8.slice(0, 4));
  assert.strictEqual(def8.length, 8);
  assert(Math.abs(def8[4].x - 0.50) < 1e-6 && Math.abs(def8[4].y - 0.15) < 1e-6, 'makeDefaultPoints8 TM mismatch');

  // 2. Verify warpCurvedSurfaceBuffer flattens an arched curved line into a straight horizontal line
  const sw = 240;
  const sh = 240;
  const src = new Uint8ClampedArray(sw * sh * 4);
  // White paper background
  src.fill(255);

  // Paint a thick black ink line strictly along the Coons iso-curve v = 0.5 of `curvedPts8`
  for (let step = 0; step <= 400; step++) {
    const u = step / 400;
    const p = Deskew.evalCoonsPatch(curvedPts8, u, 0.5);
    const cx = Math.round(p.x * (sw - 1));
    const cy = Math.round(p.y * (sh - 1));
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < sw && y >= 0 && y < sh) {
          const idx = (y * sw + x) * 4;
          src[idx] = 15;
          src[idx + 1] = 15;
          src[idx + 2] = 15;
          src[idx + 3] = 255;
        }
      }
    }
  }

  const outW = 200;
  const outH = 200;
  const unwarped = Deskew.warpCurvedSurfaceBuffer(src, sw, sh, curvedPts8, outW, outH);
  assert.strictEqual(unwarped.width, outW);
  assert.strictEqual(unwarped.height, outH);

  // After Coons unwarping, the arched line (which curved upward by ~20px in the source)
  // MUST now lie straight across the middle row y = outH / 2 at left, center, and right!
  const midRow = Math.round((outH - 1) * 0.5);
  const sampleXs = [20, 60, 100, 140, 180];
  for (let i = 0; i < sampleXs.length; i++) {
    const x = sampleXs[i];
    const idx = (midRow * outW + x) * 4;
    assert(
      unwarped.data[idx] < 60,
      `Expected flattened black line at (${x}, ${midRow}), got luminance ${unwarped.data[idx]}`
    );
  }
  // And pixels far above/below the middle row should be pure white paper
  const cleanTopIdx = (30 * outW + 100) * 4;
  assert(
    unwarped.data[cleanTopIdx] >= 245,
    `Expected clean white paper at (100, 30), got ${unwarped.data[cleanTopIdx]}`
  );

  console.log(`[PASS] deskew.js Coons Patch: 8/8 corners & curved midpoints (<1e-6 error), arched curve flattened straight (${outW}x${outH}).`);
}

testProcessor();
testUnsharpMask();
testDeskew();
testRotatedShadowedPaperAndOutOfBoundsWarp();
testCoonsPatchCurvedDewarp();
testPdfExporter();
console.log('ALL UNIT TESTS PASSED.');
