// Multi-Format Export Engine (100% client-side & offline-ready)
// Supports: PDF, JPG, PNG, WebP, DOCX, ZIP, Direct Print

import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import {
  Document,
  Packer,
  Paragraph,
  ImageRun,
  AlignmentType,
} from 'docx';
import { MM_PER_IN, mmToPx, mmToTwips, mmToDocxPx } from './units.js';
import { renderPageToCanvas } from './renderer.js';

function isMobileBrowser() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

/**
 * Safely clamp export DPI so mobile browsers never run out of canvas memory.
 * Exact physical dimensions (mm/in) in PDF/DOCX metadata stay 100% accurate.
 */
export function computeSafeExportDpi(area, requestedDpi) {
  const maxPixels = isMobileBrowser() ? 16_000_000 : 60_000_000;
  const wPx = mmToPx(area.pageW, requestedDpi);
  const hPx = mmToPx(area.pageH, requestedDpi);
  const total = wPx * hPx;
  if (total <= maxPixels) {
    return { safeDpi: requestedDpi, clamped: false, widthPx: Math.round(wPx), heightPx: Math.round(hPx) };
  }
  const scale = Math.sqrt(maxPixels / total);
  const safeDpi = Math.max(96, Math.floor(requestedDpi * scale));
  return {
    safeDpi,
    clamped: true,
    widthPx: Math.round(mmToPx(area.pageW, safeDpi)),
    heightPx: Math.round(mmToPx(area.pageH, safeDpi)),
  };
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

function sanitizeFilename(name) {
  const cleaned = String(name || 'BITZ-PRINT-RESIZED')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'BITZ-PRINT-RESIZED';
}

function canvasToBlob(canvas, mime, quality = 0.95) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode canvas image.'));
      },
      mime,
      quality
    );
  });
}

function padPage(num, total) {
  const digits = Math.max(2, String(total).length);
  return String(num).padStart(digits, '0');
}

function renderSingleExportCanvas(page, area, paper, imageMap, dpi, transparent = false) {
  const canvas = document.createElement('canvas');
  const pxPerMm = dpi / MM_PER_IN;
  renderPageToCanvas(canvas, page, area, paper, imageMap, {
    pxPerMm,
    transparent,
    isPreview: false,
  });
  return canvas;
}

export async function exportPDF({ layout, paper, imageMap, dpi, baseName, onProgress }) {
  const { safeDpi, clamped } = computeSafeExportDpi(layout.area, dpi);
  const { pageW, pageH } = layout.area;
  const orientation = pageW > pageH ? 'landscape' : 'portrait';

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: [pageW, pageH],
    compress: true,
  });

  pdf.setProperties({
    title: sanitizeFilename(baseName),
    creator: 'BITZ PRINT RESIZED',
    subject: `Exact-size print layout (${pageW.toFixed(1)} x ${pageH.toFixed(1)} mm @ ${safeDpi} DPI)`,
  });

  const total = layout.pages.length;
  for (let i = 0; i < total; i++) {
    onProgress?.(`Rendering PDF page ${i + 1} of ${total} (${safeDpi} DPI)...`);
    const canvas = renderSingleExportCanvas(layout.pages[i], layout.area, paper, imageMap, safeDpi, false);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
    if (i > 0) pdf.addPage([pageW, pageH], orientation);
    pdf.addImage(dataUrl, 'JPEG', 0, 0, pageW, pageH, undefined, 'FAST');
    // Free memory promptly on mobile
    canvas.width = 0;
    canvas.height = 0;
    await new Promise((r) => setTimeout(r, 0));
  }

  const blob = pdf.output('blob');
  triggerDownload(blob, `${sanitizeFilename(baseName)}.pdf`);
  return { safeDpi, clamped, pages: total, format: 'PDF' };
}

export async function exportImages({
  layout,
  paper,
  imageMap,
  dpi,
  baseName,
  format = 'jpg', // 'jpg' | 'png' | 'webp'
  transparent = false,
  forceZip = false,
  onProgress,
}) {
  const { safeDpi, clamped } = computeSafeExportDpi(layout.area, dpi);
  const mimeMap = {
    jpg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
  };
  const ext = format === 'jpeg' ? 'jpg' : format;
  const mime = mimeMap[ext] || 'image/jpeg';
  const useTransparent = transparent && (ext === 'png' || ext === 'webp');
  const total = layout.pages.length;
  const safeBase = sanitizeFilename(baseName);

  if (total === 1 && !forceZip) {
    onProgress?.(`Rendering ${ext.toUpperCase()} (${safeDpi} DPI)...`);
    const canvas = renderSingleExportCanvas(layout.pages[0], layout.area, paper, imageMap, safeDpi, useTransparent);
    const blob = await canvasToBlob(canvas, mime, ext === 'png' ? 1 : 0.95);
    canvas.width = 0;
    canvas.height = 0;
    triggerDownload(blob, `${safeBase}.${ext}`);
    return { safeDpi, clamped, pages: 1, format: ext.toUpperCase() };
  }

  // Multi-page (or explicit ZIP): bundle all pages neatly into one ZIP archive
  const zip = new JSZip();
  for (let i = 0; i < total; i++) {
    onProgress?.(`Packing page ${i + 1} of ${total} (${ext.toUpperCase()})...`);
    const canvas = renderSingleExportCanvas(layout.pages[i], layout.area, paper, imageMap, safeDpi, useTransparent);
    const blob = await canvasToBlob(canvas, mime, ext === 'png' ? 1 : 0.95);
    canvas.width = 0;
    canvas.height = 0;
    zip.file(`${safeBase}-page-${padPage(i + 1, total)}.${ext}`, blob);
    await new Promise((r) => setTimeout(r, 0));
  }

  onProgress?.('Compressing ZIP archive...');
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(zipBlob, `${safeBase}-${ext.toUpperCase()}-${total}pages.zip`);
  return { safeDpi, clamped, pages: total, format: `ZIP (${ext.toUpperCase()})` };
}

export async function exportDOCX({ layout, paper, imageMap, dpi, baseName, onProgress }) {
  const { safeDpi, clamped } = computeSafeExportDpi(layout.area, Math.min(dpi, 300));
  const { pageW, pageH } = layout.area;
  const pageTwipsW = mmToTwips(pageW);
  const pageTwipsH = mmToTwips(pageH);
  const imgDocxW = mmToDocxPx(pageW);
  const imgDocxH = mmToDocxPx(pageH);
  const total = layout.pages.length;

  const sections = [];

  for (let i = 0; i < total; i++) {
    onProgress?.(`Building Word DOCX page ${i + 1} of ${total}...`);
    const canvas = renderSingleExportCanvas(layout.pages[i], layout.area, paper, imageMap, safeDpi, false);
    const blob = await canvasToBlob(canvas, 'image/png', 1);
    const buf = new Uint8Array(await blob.arrayBuffer());
    canvas.width = 0;
    canvas.height = 0;

    sections.push({
      properties: {
        page: {
          size: {
            width: pageTwipsW,
            height: pageTwipsH,
          },
          margin: {
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            header: 0,
            footer: 0,
            gutter: 0,
          },
        },
      },
      children: [
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { before: 0, after: 0, line: 240 },
          children: [
            new ImageRun({
              type: 'png',
              data: buf,
              transformation: {
                width: Math.max(1, imgDocxW),
                height: Math.max(1, imgDocxH),
              },
            }),
          ],
        }),
      ],
    });
    await new Promise((r) => setTimeout(r, 0));
  }

  onProgress?.('Saving DOCX file...');
  const doc = new Document({
    creator: 'BITZ PRINT RESIZED',
    title: sanitizeFilename(baseName),
    description: `Exact-size print layout (${pageW.toFixed(1)} x ${pageH.toFixed(1)} mm)`,
    sections,
  });

  const docxBlob = await Packer.toBlob(doc);
  triggerDownload(docxBlob, `${sanitizeFilename(baseName)}.docx`);
  return { safeDpi, clamped, pages: total, format: 'DOCX' };
}

export async function printDirectly({ layout, paper, imageMap, dpi, onProgress }) {
  const { safeDpi, clamped } = computeSafeExportDpi(layout.area, Math.min(dpi, 300));
  const { pageW, pageH } = layout.area;
  const printRoot = document.getElementById('print-root');
  if (!printRoot) throw new Error('Print container not found.');

  // Inject exact @page dimensions dynamically
  let styleEl = document.getElementById('bitz-dynamic-print-style');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'bitz-dynamic-print-style';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `@media print { @page { size: ${pageW}mm ${pageH}mm; margin: 0; } }`;

  printRoot.innerHTML = '';
  const total = layout.pages.length;

  for (let i = 0; i < total; i++) {
    onProgress?.(`Preparing page ${i + 1} of ${total} for printing...`);
    const canvas = renderSingleExportCanvas(layout.pages[i], layout.area, paper, imageMap, safeDpi, false);
    const dataUrl = canvas.toDataURL('image/png');
    canvas.width = 0;
    canvas.height = 0;

    const img = document.createElement('img');
    img.className = 'print-page-img';
    img.src = dataUrl;
    img.style.width = `${pageW}mm`;
    img.style.height = `${pageH}mm`;
    printRoot.appendChild(img);

    await new Promise((resolve) => {
      img.onload = resolve;
      img.onerror = resolve;
    });
  }

  onProgress?.('Opening print dialog...');
  setTimeout(() => {
    window.print();
  }, 120);

  return { safeDpi, clamped, pages: total, format: 'PRINT' };
}
