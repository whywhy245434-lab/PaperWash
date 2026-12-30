(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PaperWashPDF = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Standard ISO A4 dimensions in PDF points (1 pt = 1/72 inch)
  const A4_WIDTH_PT = 595.28;
  const A4_HEIGHT_PT = 841.89;
  const DEFAULT_MARGIN_PT = 18;

  function encodeAscii(str) {
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      bytes[i] = str.charCodeAt(i) & 0xff;
    }
    return bytes;
  }

  function concatUint8Arrays(chunks) {
    let total = 0;
    for (let i = 0; i < chunks.length; i++) total += chunks[i].length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], offset);
      offset += chunks[i].length;
    }
    return out;
  }

  function padOffset(num) {
    return String(num).padStart(10, '0');
  }

  function fmt(num) {
    return Number(num).toFixed(2);
  }

  /**
   * Build a valid PDF 1.4 binary Uint8Array from an array of JPEG pages.
   * @param {Array<{jpegBytes: Uint8Array, width: number, height: number}>} pages
   * @param {{marginPt?: number, title?: string}} [options]
   * @returns {Uint8Array}
   */
  function buildA4Pdf(pages, options) {
    if (!pages || pages.length === 0) {
      throw new Error('At least one page is required to build a PDF.');
    }

    const opts = options || {};
    const margin = typeof opts.marginPt === 'number' ? opts.marginPt : DEFAULT_MARGIN_PT;
    const maxDrawW = A4_WIDTH_PT - margin * 2;
    const maxDrawH = A4_HEIGHT_PT - margin * 2;

    const chunks = [];
    let byteOffset = 0;

    function pushBytes(arr) {
      chunks.push(arr);
      byteOffset += arr.length;
    }

    function pushStr(str) {
      pushBytes(encodeAscii(str));
    }

    // PDF 1.4 header + binary comment marker
    pushBytes(new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, // %PDF-1.4\n
      0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a                    // %âãÏÓ\n
    ]));

    // Object numbering:
    // 1: Catalog
    // 2: Pages
    // For page i (0..N-1):
    //   imgObj     = 3 + i * 3
    //   contentObj = 4 + i * 3
    //   pageObj    = 5 + i * 3
    const totalObjects = 2 + pages.length * 3;
    const offsets = new Array(totalObjects + 1).fill(0);

    // Object 1: Catalog
    offsets[1] = byteOffset;
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    // Object 2: Pages tree
    const kidRefs = [];
    for (let i = 0; i < pages.length; i++) {
      kidRefs.push(`${5 + i * 3} 0 R`);
    }
    offsets[2] = byteOffset;
    pushStr(
      `2 0 obj\n<< /Type /Pages /Kids [${kidRefs.join(' ')}] /Count ${pages.length} >>\nendobj\n`
    );

    // Emit each page's Image XObject, Content Stream, and Page Dictionary
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const jpeg = page.jpegBytes;
      const imgW = Math.max(1, Math.round(page.width));
      const imgH = Math.max(1, Math.round(page.height));

      const imgObj = 3 + i * 3;
      const contentObj = 4 + i * 3;
      const pageObj = 5 + i * 3;

      // Auto-orient A4 page (portrait vs landscape) if image is significantly wider than tall
      const isLandscape = imgW > imgH * 1.15;
      const pageW = isLandscape ? A4_HEIGHT_PT : A4_WIDTH_PT;
      const pageH = isLandscape ? A4_WIDTH_PT : A4_HEIGHT_PT;
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;

      const scale = Math.min(availW / imgW, availH / imgH);
      const drawW = imgW * scale;
      const drawH = imgH * scale;
      const offsetX = (pageW - drawW) / 2;
      const offsetY = (pageH - drawH) / 2;

      // Image XObject
      offsets[imgObj] = byteOffset;
      pushStr(
        `${imgObj} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\n` +
        `stream\n`
      );
      pushBytes(jpeg);
      pushStr('\nendstream\nendobj\n');

      // Content stream
      const streamBody =
        `q\n` +
        `${fmt(drawW)} 0 0 ${fmt(drawH)} ${fmt(offsetX)} ${fmt(offsetY)} cm\n` +
        `/Im1 Do\n` +
        `Q\n`;
      const streamBytes = encodeAscii(streamBody);

      offsets[contentObj] = byteOffset;
      pushStr(
        `${contentObj} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`
      );
      pushBytes(streamBytes);
      pushStr('endstream\nendobj\n');

      // Page object
      offsets[pageObj] = byteOffset;
      pushStr(
        `${pageObj} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageW)} ${fmt(pageH)}] ` +
        `/Resources << /XObject << /Im1 ${imgObj} 0 R >> >> ` +
        `/Contents ${contentObj} 0 R >>\n` +
        `endobj\n`
      );
    }

    // Cross-reference table
    const xrefOffset = byteOffset;
    pushStr(`xref\n0 ${totalObjects + 1}\n`);
    pushStr('0000000000 65535 f \n');
    for (let objNum = 1; objNum <= totalObjects; objNum++) {
      pushStr(`${padOffset(offsets[objNum])} 00000 n \n`);
    }

    // Trailer
    pushStr(
      `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefOffset}\n%%EOF\n`
    );

    return concatUint8Arrays(chunks);
  }

  /**
   * Convert a Canvas to raw JPEG Uint8Array (browser helper).
   */
  function canvasToJpegBytes(canvas, quality) {
    const q = typeof quality === 'number' ? quality : 0.92;
    return new Promise(function (resolve, reject) {
      if (canvas.toBlob) {
        canvas.toBlob(function (blob) {
          if (!blob) {
            reject(new Error('Failed to encode canvas to JPEG.'));
            return;
          }
          blob.arrayBuffer().then(function (buf) {
            resolve(new Uint8Array(buf));
          }, reject);
        }, 'image/jpeg', q);
      } else {
        try {
          const dataUrl = canvas.toDataURL('image/jpeg', q);
          const base64 = dataUrl.split(',')[1];
          const bin = atob(base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          resolve(bytes);
        } catch (err) {
          reject(err);
        }
      }
    });
  }

  /**
   * Export an array of HTMLCanvasElement pages into a downloadable A4 PDF Blob.
   */
  async function canvasesToA4PdfBlob(canvases, quality) {
    const pages = [];
    for (let i = 0; i < canvases.length; i++) {
      const c = canvases[i];
      const jpegBytes = await canvasToJpegBytes(c, quality);
      pages.push({ jpegBytes, width: c.width, height: c.height });
    }
    const pdfBytes = buildA4Pdf(pages);
    return new Blob([pdfBytes], { type: 'application/pdf' });
  }

  return {
    A4_WIDTH_PT,
    A4_HEIGHT_PT,
    buildA4Pdf,
    canvasToJpegBytes,
    canvasesToA4PdfBlob
  };
});
