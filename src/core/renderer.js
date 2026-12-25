// High-precision Canvas Renderer shared identically between live preview and all exports.
// Ensures 100% WYSIWYG parity between what the user sees on screen and what prints.

export function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

/**
 * Draw a single placed photo inside its exact rectangle (x, y, w, h) in canvas px.
 * Handles rotation (0/90/180/270) and all 3 fit modes:
 *   - 'fit'     : Contain / No Cut (entire image visible, zero cropping)
 *   - 'cut'     : Cover / Crop (fills exact box, crops overflow by cropX%/cropY%)
 *   - 'stretch' : Fill exact W x H (no cropping)
 */
function drawPlacementImage(ctx, img, placement, pxPerMm) {
  const x = placement.xMm * pxPerMm;
  const y = placement.yMm * pxPerMm;
  const w = placement.wMm * pxPerMm;
  const h = placement.hMm * pxPerMm;
  const item = placement.item;
  const rot = placement.rotation || 0;
  const fitMode = item.fitMode || 'fit';
  const cropX = (Number.isFinite(Number(item.cropX)) ? Number(item.cropX) : 50) / 100;
  const cropY = (Number.isFinite(Number(item.cropY)) ? Number(item.cropY) : 50) / 100;

  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;

  ctx.save();
  // Clip strictly to the exact target photo slot so Cut/Crop mode never bleeds outside
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Move origin to slot center and rotate
  ctx.translate(x + w / 2, y + h / 2);
  if (rot !== 0) {
    ctx.rotate((rot * Math.PI) / 180);
  }

  // After rotating coordinate system by 90/270, swap effective target dimensions
  const isSwapped = rot === 90 || rot === 270;
  const tw = isSwapped ? h : w;
  const th = isSwapped ? w : h;

  let dx = -tw / 2;
  let dy = -th / 2;
  let dw = tw;
  let dh = th;

  if (fitMode === 'stretch') {
    // Fill exact slot dimensions without cropping
    ctx.drawImage(img, 0, 0, iw, ih, dx, dy, dw, dh);
  } else if (fitMode === 'cut') {
    // Cover / Cut to fill entire box using focal anchor (cropX, cropY)
    const imgAspect = iw / ih;
    const boxAspect = tw / th;
    let sx = 0;
    let sy = 0;
    let sw = iw;
    let sh = ih;

    if (imgAspect > boxAspect) {
      // Image is wider than box -> trim left/right
      sw = ih * boxAspect;
      sx = (iw - sw) * cropX;
    } else if (imgAspect < boxAspect) {
      // Image is taller than box -> trim top/bottom
      sh = iw / boxAspect;
      sy = (ih - sh) * cropY;
    }

    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  } else {
    // 'fit' (Default — NO CUT! Preserves 100% of the uploaded photo proportionally)
    const scale = Math.min(tw / iw, th / ih);
    dw = iw * scale;
    dh = ih * scale;
    dx = -dw / 2;
    dy = -dh / 2;
    ctx.drawImage(img, 0, 0, iw, ih, dx, dy, dw, dh);
  }

  ctx.restore();
}

function drawCutBorder(ctx, x, y, w, h, pxPerMm, isPreview, isOversize) {
  ctx.save();
  const lw = Math.max(0.75, 0.22 * pxPerMm);
  ctx.lineWidth = lw;
  if (isPreview && isOversize) {
    ctx.strokeStyle = '#d97706';
    ctx.setLineDash([Math.max(4, 2 * pxPerMm), Math.max(3, 1.5 * pxPerMm)]);
  } else {
    ctx.strokeStyle = 'rgba(30, 41, 45, 0.45)';
    ctx.setLineDash([]);
  }
  ctx.strokeRect(x + lw / 2, y + lw / 2, Math.max(0, w - lw), Math.max(0, h - lw));
  ctx.restore();
}

function drawCropMarks(ctx, x, y, w, h, pxPerMm, gapXMm = 3, gapYMm = 3) {
  ctx.save();
  const maxMarkX = Math.max(1.2, Math.min(2.6, gapXMm > 0 ? gapXMm * 0.42 : 2.2));
  const maxMarkY = Math.max(1.2, Math.min(2.6, gapYMm > 0 ? gapYMm * 0.42 : 2.2));
  const offsetX = Math.min(0.6, maxMarkX * 0.35) * pxPerMm;
  const offsetY = Math.min(0.6, maxMarkY * 0.35) * pxPerMm;
  const markLenX = maxMarkX * pxPerMm;
  const markLenY = maxMarkY * pxPerMm;
  const lw = Math.max(0.75, 0.2 * pxPerMm);
  ctx.strokeStyle = 'rgba(20, 26, 28, 0.85)';
  ctx.lineWidth = lw;
  ctx.beginPath();

  // Top-left
  ctx.moveTo(x - offsetX - markLenX, y);
  ctx.lineTo(x - offsetX, y);
  ctx.moveTo(x, y - offsetY - markLenY);
  ctx.lineTo(x, y - offsetY);

  // Top-right
  ctx.moveTo(x + w + offsetX, y);
  ctx.lineTo(x + w + offsetX + markLenX, y);
  ctx.moveTo(x + w, y - offsetY - markLenY);
  ctx.lineTo(x + w, y - offsetY);

  // Bottom-left
  ctx.moveTo(x - offsetX - markLenX, y + h);
  ctx.lineTo(x - offsetX, y + h);
  ctx.moveTo(x, y + h + offsetY);
  ctx.lineTo(x, y + h + offsetY + markLenY);

  // Bottom-right
  ctx.moveTo(x + w + offsetX, y + h);
  ctx.lineTo(x + w + offsetX + markLenX, y + h);
  ctx.moveTo(x + w, y + h + offsetY);
  ctx.lineTo(x + w, y + h + offsetY + markLenY);

  ctx.stroke();
  ctx.restore();
}

export function renderPageToCanvas(canvas, page, area, paper, imageMap, options = {}) {
  const {
    pxPerMm,
    transparent = false,
    isPreview = false,
    selectedItemId = null,
    accentColor = 'rgba(142, 108, 239, 0.85)',
  } = options;

  const widthPx = Math.max(1, Math.round(area.pageW * pxPerMm));
  const heightPx = Math.max(1, Math.round(area.pageH * pxPerMm));

  if (canvas.width !== widthPx) canvas.width = widthPx;
  if (canvas.height !== heightPx) canvas.height = heightPx;

  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.clearRect(0, 0, widthPx, heightPx);

  if (!transparent) {
    ctx.fillStyle = paper.paperBgColor || '#ffffff';
    ctx.fillRect(0, 0, widthPx, heightPx);
  }

  for (const p of page.placements) {
    const img = imageMap.get(p.itemId);
    const x = p.xMm * pxPerMm;
    const y = p.yMm * pxPerMm;
    const w = p.wMm * pxPerMm;
    const h = p.hMm * pxPerMm;

    if (img) {
      drawPlacementImage(ctx, img, p, pxPerMm);
    } else {
      ctx.fillStyle = '#ececec';
      ctx.fillRect(x, y, w, h);
    }

    if (paper.showCutBorder || (isPreview && p.isOversize)) {
      drawCutBorder(ctx, x, y, w, h, pxPerMm, isPreview, p.isOversize);
    }

    if (paper.showCropMarks) {
      drawCropMarks(ctx, x, y, w, h, pxPerMm, Number(paper.gapXMm) || 0, Number(paper.gapYMm) || 0);
    }

    // Subtle selection indicator on preview only (never printed/exported)
    if (isPreview && selectedItemId && p.itemId === selectedItemId && !p.isOversize) {
      ctx.save();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = Math.max(1.5, 0.35 * pxPerMm);
      ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));
      ctx.restore();
    }

    // Oversize warning tint in preview so user immediately sees it won't fit
    if (isPreview && p.isOversize) {
      ctx.save();
      ctx.fillStyle = 'rgba(217, 119, 6, 0.14)';
      ctx.fillRect(x, y, w, h);
      const badgeH = Math.max(22, Math.min(34, h * 0.16));
      ctx.fillStyle = 'rgba(180, 83, 9, 0.92)';
      ctx.fillRect(x, y + h - badgeH, w, badgeH);
      ctx.fillStyle = '#fffbeb';
      ctx.font = `700 ${Math.max(10, badgeH * 0.44)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Oversize — click Fit inside page to avoid cutting', x + w / 2, y + h - badgeH / 2);
      ctx.restore();
    }
  }
}
