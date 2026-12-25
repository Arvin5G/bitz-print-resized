// Auto-Alignment & Auto-Copy Print Layout Engine
// Computes exact physical millimeter coordinates across 1 or more pages.
// Guarantees NO silent cutting: oversize items are explicitly flagged with fixes.

const EPS = 0.05; // 0.05 mm floating tolerance

export function normalizeCopies(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 1;
  return Math.min(500, Math.max(1, Math.floor(num)));
}

export function getPageSizeMm(paper) {
  const w = Math.max(20, Number(paper.widthMm) || 210);
  const h = Math.max(20, Number(paper.heightMm) || 297);
  if (paper.orientation === 'landscape') {
    return { pageW: Math.max(w, h), pageH: Math.min(w, h) };
  }
  return { pageW: Math.min(w, h), pageH: Math.max(w, h) };
}

export function getPrintableArea(paper) {
  const { pageW, pageH } = getPageSizeMm(paper);
  const mTop = Math.max(0, Number(paper.marginTopMm) || 0);
  const mRight = Math.max(0, Number(paper.marginRightMm) || 0);
  const mBottom = Math.max(0, Number(paper.marginBottomMm) || 0);
  const mLeft = Math.max(0, Number(paper.marginLeftMm) || 0);

  // Guard against margins exceeding page size
  const safeLeft = Math.min(mLeft, pageW * 0.4);
  const safeRight = Math.min(mRight, pageW * 0.4);
  const safeTop = Math.min(mTop, pageH * 0.4);
  const safeBottom = Math.min(mBottom, pageH * 0.4);

  return {
    pageW,
    pageH,
    left: safeLeft,
    top: safeTop,
    right: safeRight,
    bottom: safeBottom,
    printableW: Math.max(5, pageW - safeLeft - safeRight),
    printableH: Math.max(5, pageH - safeTop - safeBottom),
  };
}

export function getEffectiveItemBox(item) {
  const rot = ((Number(item.rotation) || 0) % 360 + 360) % 360;
  const w = Math.max(1, Number(item.widthMm) || 25.4);
  const h = Math.max(1, Number(item.heightMm) || 25.4);
  if (rot === 90 || rot === 270) {
    return { boxW: h, boxH: w, rotation: rot };
  }
  return { boxW: w, boxH: h, rotation: rot };
}

export function computeMaxPerPage(item, paper) {
  const area = getPrintableArea(paper);
  const { boxW, boxH } = getEffectiveItemBox(item);
  const gapX = Math.max(0, Number(paper.gapXMm) || 0);
  const gapY = Math.max(0, Number(paper.gapYMm) || 0);

  const cols = boxW <= area.printableW + EPS
    ? Math.max(1, Math.floor((area.printableW + gapX + EPS) / (boxW + gapX)))
    : 0;
  const rows = boxH <= area.printableH + EPS
    ? Math.max(1, Math.floor((area.printableH + gapY + EPS) / (boxH + gapY)))
    : 0;

  return { cols, rows, maxCopies: cols * rows };
}

export function computeLayout(items, paper) {
  const area = getPrintableArea(paper);
  const gapX = Math.max(0, Number(paper.gapXMm) || 0);
  const gapY = Math.max(0, Number(paper.gapYMm) || 0);
  const hAlign = paper.alignH || 'center';
  const vAlign = paper.alignV || 'top';

  const oversizeIds = new Set();
  const instances = [];

  for (const item of items) {
    const { boxW, boxH, rotation } = getEffectiveItemBox(item);
    const copies = normalizeCopies(item.copies);
    const isOversize = boxW > area.printableW + EPS || boxH > area.printableH + EPS;
    if (isOversize) {
      oversizeIds.add(item.id);
    }

    for (let i = 0; i < copies; i++) {
      instances.push({
        itemId: item.id,
        item,
        boxW,
        boxH,
        rotation,
        isOversize,
        copyIndex: i + 1,
      });
    }
  }

  if (instances.length === 0) {
    return {
      area,
      pages: [{ index: 0, placements: [] }],
      totalPlaced: 0,
      oversizeIds,
    };
  }

  // Row / shelf packing per page for clean cutting lines and accurate auto-alignment
  const rawPages = [];
  let currentRows = [];
  let curRow = [];
  let curRowW = 0;
  let curRowH = 0;
  let usedH = 0;

  const commitRowToPage = () => {
    if (curRow.length === 0) return;
    currentRows.push({
      items: curRow,
      width: curRowW,
      height: curRowH,
    });
    usedH += (currentRows.length > 1 ? gapY : 0) + curRowH;
    curRow = [];
    curRowW = 0;
    curRowH = 0;
  };

  const commitPage = () => {
    commitRowToPage();
    if (currentRows.length > 0) {
      rawPages.push({ rows: currentRows, contentH: usedH });
      currentRows = [];
      usedH = 0;
    }
  };

  for (const inst of instances) {
    // Oversize items go solo on their own page, centered & clamped strictly for preview warning
    // (never silently cropped — user sees warning banner and one-click fix!)
    const effectiveW = Math.min(inst.boxW, area.printableW);
    const effectiveH = Math.min(inst.boxH, area.printableH);

    if (inst.isOversize) {
      commitPage();
      rawPages.push({
        rows: [
          {
            items: [{ ...inst, drawW: effectiveW, drawH: effectiveH, clampedForPreview: true }],
            width: effectiveW,
            height: effectiveH,
          },
        ],
        contentH: effectiveH,
      });
      continue;
    }

    const nextRowW = curRow.length === 0 ? inst.boxW : curRowW + gapX + inst.boxW;
    const fitsCurrentRow = curRow.length === 0 || nextRowW <= area.printableW + EPS;

    if (!fitsCurrentRow) {
      commitRowToPage();
    }

    const nextRowH = Math.max(curRowH, inst.boxH);
    const additionalH = currentRows.length === 0 ? nextRowH : (usedH + gapY + nextRowH);
    if (currentRows.length > 0 && additionalH > area.printableH + EPS) {
      commitPage();
    }

    // Re-check row fit on fresh page
    if (curRow.length === 0) {
      curRow.push({ ...inst, drawW: inst.boxW, drawH: inst.boxH, clampedForPreview: false });
      curRowW = inst.boxW;
      curRowH = inst.boxH;
    } else {
      curRow.push({ ...inst, drawW: inst.boxW, drawH: inst.boxH, clampedForPreview: false });
      curRowW += gapX + inst.boxW;
      curRowH = Math.max(curRowH, inst.boxH);
    }

    // If adding this item pushed current single row height beyond printableH (rare mixed sizes), wrap it
    if (currentRows.length > 0 && usedH + gapY + curRowH > area.printableH + EPS) {
      const popped = curRow.pop();
      // Recalc previous row width/height
      if (curRow.length > 0) {
        curRowW = curRow.reduce((sum, x, idx) => sum + x.drawW + (idx > 0 ? gapX : 0), 0);
        curRowH = Math.max(...curRow.map((x) => x.drawH));
      } else {
        curRowW = 0;
        curRowH = 0;
      }
      commitPage();
      curRow = [popped];
      curRowW = popped.drawW;
      curRowH = popped.drawH;
    }
  }

  commitPage();

  // Translate rows into exact physical (xMm, yMm, wMm, hMm) coordinates using alignment
  const pages = rawPages.map((page, pageIndex) => {
    const totalContentH = page.rows.reduce(
      (sum, r, idx) => sum + r.height + (idx > 0 ? gapY : 0),
      0
    );

    let y = area.top;
    if (vAlign === 'center') {
      y = area.top + Math.max(0, (area.printableH - totalContentH) / 2);
    } else if (vAlign === 'bottom') {
      y = area.top + Math.max(0, area.printableH - totalContentH);
    }

    const placements = [];

    for (const row of page.rows) {
      let x = area.left;
      let extraGap = 0;

      if (hAlign === 'center') {
        x = area.left + Math.max(0, (area.printableW - row.width) / 2);
      } else if (hAlign === 'right') {
        x = area.left + Math.max(0, area.printableW - row.width);
      } else if (hAlign === 'between' && row.items.length > 1) {
        const leftover = Math.max(0, area.printableW - row.width);
        extraGap = leftover / (row.items.length - 1);
      } else if (hAlign === 'between' && row.items.length === 1) {
        x = area.left + Math.max(0, (area.printableW - row.width) / 2);
      }

      for (const entry of row.items) {
        const offsetY = (row.height - entry.drawH) / 2;
        placements.push({
          itemId: entry.itemId,
          item: entry.item,
          xMm: x,
          yMm: y + offsetY,
          wMm: entry.drawW,
          hMm: entry.drawH,
          rawBoxW: entry.boxW,
          rawBoxH: entry.boxH,
          rotation: entry.rotation,
          copyIndex: entry.copyIndex,
          isOversize: entry.isOversize,
          clampedForPreview: entry.clampedForPreview,
        });
        x += entry.drawW + gapX + extraGap;
      }

      y += row.height + gapY;
    }

    return { index: pageIndex, placements };
  });

  return {
    area,
    pages,
    totalPlaced: instances.length,
    oversizeIds,
  };
}
