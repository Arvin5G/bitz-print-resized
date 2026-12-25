// Exact physical unit conversions with millimeters (mm) as single source of truth.
// 1 inch = 25.4 mm exact; 1 pt = 1/72 inch; 1 px = 1/dpi inch.

export const MM_PER_IN = 25.4;
export const PT_PER_IN = 72;
export const PX_96_PER_IN = 96;
export const TWIPS_PER_IN = 1440;

export const UNITS = [
  { id: 'in', label: 'in', name: 'Inches (in)' },
  { id: 'mm', label: 'mm', name: 'Millimeters (mm)' },
  { id: 'cm', label: 'cm', name: 'Centimeters (cm)' },
  { id: 'px', label: 'px', name: 'Pixels (px @ DPI)' },
  { id: 'pt', label: 'pt', name: 'Points (pt)' },
];

export function toMm(value, unit, dpi = 300) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  switch (unit) {
    case 'in':
      return num * MM_PER_IN;
    case 'cm':
      return num * 10;
    case 'mm':
      return num;
    case 'pt':
      return (num * MM_PER_IN) / PT_PER_IN;
    case 'px':
      return (num * MM_PER_IN) / Math.max(72, Number(dpi) || 300);
    default:
      return num;
  }
}

export function fromMm(mm, unit, dpi = 300) {
  const num = Number(mm);
  if (!Number.isFinite(num)) return 0;
  switch (unit) {
    case 'in':
      return num / MM_PER_IN;
    case 'cm':
      return num / 10;
    case 'mm':
      return num;
    case 'pt':
      return (num * PT_PER_IN) / MM_PER_IN;
    case 'px':
      return (num * (Math.max(72, Number(dpi) || 300))) / MM_PER_IN;
    default:
      return num;
  }
}

export function decimalsForUnit(unit) {
  switch (unit) {
    case 'in':
      return 3;
    case 'cm':
      return 2;
    case 'mm':
      return 1;
    case 'pt':
      return 1;
    case 'px':
      return 0;
    default:
      return 2;
  }
}

export function formatUnitValue(mm, unit, dpi = 300) {
  const v = fromMm(mm, unit, dpi);
  const dec = decimalsForUnit(unit);
  if (dec === 0) return String(Math.round(v));
  return Number(v.toFixed(dec)).toString();
}

export function formatDimPair(widthMm, heightMm, unit, dpi = 300) {
  return `${formatUnitValue(widthMm, unit, dpi)} × ${formatUnitValue(heightMm, unit, dpi)} ${unit}`;
}

export function mmToPx(mm, dpi = 300) {
  return (mm / MM_PER_IN) * dpi;
}

export function mmToTwips(mm) {
  return Math.round((mm / MM_PER_IN) * TWIPS_PER_IN);
}

export function mmToDocxPx(mm) {
  // docx ImageRun transformation uses CSS pixels at 96 DPI.
  return (mm / MM_PER_IN) * PX_96_PER_IN;
}

export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export function safePositiveNumber(raw, fallback, min = 0.1, max = 5000) {
  const n = parseFloat(String(raw).replace(',', '.'));
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
}
