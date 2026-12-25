import { MM_PER_IN } from './units.js';

// Document paper size presets stored in exact millimeters (Portrait base width <= height).
export const PAPER_PRESETS = [
  { id: 'a4', name: 'A4', group: 'Standard', widthMm: 210, heightMm: 297, note: '210 × 297 mm' },
  { id: 'letter', name: 'Letter (Short Bond)', group: 'Standard', widthMm: 8.5 * MM_PER_IN, heightMm: 11 * MM_PER_IN, note: '8.5 × 11 in' },
  { id: 'folio', name: 'Long Bond / Folio (PH)', group: 'Standard', widthMm: 8.5 * MM_PER_IN, heightMm: 13 * MM_PER_IN, note: '8.5 × 13 in' },
  { id: 'legal', name: 'Legal (US)', group: 'Standard', widthMm: 8.5 * MM_PER_IN, heightMm: 14 * MM_PER_IN, note: '8.5 × 14 in' },
  { id: 'a3', name: 'A3', group: 'ISO Paper', widthMm: 297, heightMm: 420, note: '297 × 420 mm' },
  { id: 'a5', name: 'A5', group: 'ISO Paper', widthMm: 148, heightMm: 210, note: '148 × 210 mm' },
  { id: 'a6', name: 'A6', group: 'ISO Paper', widthMm: 105, heightMm: 148, note: '105 × 148 mm' },
  { id: 'tabloid', name: 'Tabloid / Ledger', group: 'ISO Paper', widthMm: 11 * MM_PER_IN, heightMm: 17 * MM_PER_IN, note: '11 × 17 in' },
  { id: '3r', name: '3R Photo Paper', group: 'Photo Paper', widthMm: 3.5 * MM_PER_IN, heightMm: 5 * MM_PER_IN, note: '3.5 × 5 in' },
  { id: '4r', name: '4R Photo Paper', group: 'Photo Paper', widthMm: 4 * MM_PER_IN, heightMm: 6 * MM_PER_IN, note: '4 × 6 in' },
  { id: '5r', name: '5R Photo Paper', group: 'Photo Paper', widthMm: 5 * MM_PER_IN, heightMm: 7 * MM_PER_IN, note: '5 × 7 in' },
  { id: '6r', name: '6R Photo Paper', group: 'Photo Paper', widthMm: 6 * MM_PER_IN, heightMm: 8 * MM_PER_IN, note: '6 × 8 in' },
  { id: '8r', name: '8R Photo Paper', group: 'Photo Paper', widthMm: 8 * MM_PER_IN, heightMm: 10 * MM_PER_IN, note: '8 × 10 in' },
  { id: 's8r', name: 'S8R Photo Paper', group: 'Photo Paper', widthMm: 8 * MM_PER_IN, heightMm: 12 * MM_PER_IN, note: '8 × 12 in' },
  { id: 'custom', name: 'Custom Size…', group: 'Custom', widthMm: 210, heightMm: 297, note: 'Type exact W × H' },
];

// Quick photo print sizes (IDs, Wallet, Standard Photo prints)
export const PHOTO_PRESETS = [
  { id: 'custom', name: 'Custom size (type mode)' },
  { id: 'id-1x1', name: '1 × 1 in (ID)', widthMm: 1 * MM_PER_IN, heightMm: 1 * MM_PER_IN },
  { id: 'id-2x2', name: '2 × 2 in (PH ID / Visa)', widthMm: 2 * MM_PER_IN, heightMm: 2 * MM_PER_IN },
  { id: 'passport-ph', name: 'Passport PH (35 × 45 mm)', widthMm: 35, heightMm: 45 },
  { id: 'passport-id', name: 'ID 1.5 × 1.5 in', widthMm: 1.5 * MM_PER_IN, heightMm: 1.5 * MM_PER_IN },
  { id: 'cute-2r', name: 'Wallet / 2R (2.5 × 3.5 in)', widthMm: 2.5 * MM_PER_IN, heightMm: 3.5 * MM_PER_IN },
  { id: 'instax-mini', name: 'Instax Mini (54 × 86 mm)', widthMm: 54, heightMm: 86 },
  { id: 'calling-card', name: 'Calling Card (3.5 × 2 in)', widthMm: 3.5 * MM_PER_IN, heightMm: 2 * MM_PER_IN },
  { id: 'photo-3r', name: '3R (3.5 × 5 in)', widthMm: 3.5 * MM_PER_IN, heightMm: 5 * MM_PER_IN },
  { id: 'photo-4r', name: '4R (4 × 6 in)', widthMm: 4 * MM_PER_IN, heightMm: 6 * MM_PER_IN },
  { id: 'photo-5r', name: '5R (5 × 7 in)', widthMm: 5 * MM_PER_IN, heightMm: 7 * MM_PER_IN },
  { id: 'photo-8r', name: '8R (8 × 10 in)', widthMm: 8 * MM_PER_IN, heightMm: 10 * MM_PER_IN },
  { id: 'sticker-5cm', name: 'Square 5 × 5 cm', widthMm: 50, heightMm: 50 },
  { id: 'sticker-7cm', name: 'Square 7 × 7 cm', widthMm: 70, heightMm: 70 },
];

// Medusa-inspired switchable UI color palettes (each supports Light & Dark mode)
export const COLOR_PALETTES = [
  {
    id: 'default',
    name: 'Medusa',
    primary: '#8e6cef',
    lightBg: '#ffffff',
    lightBgSec: '#F0F3F8',
    darkBg: '#1A1A1D',
    darkBgSec: '#2B2B30',
  },
  {
    id: 'vintage',
    name: 'Vintage',
    primary: '#C96868',
    lightBg: '#FFF4EA',
    lightBgSec: '#FFFFFF',
    darkBg: '#131010',
    darkBgSec: '#2B2014',
  },
  {
    id: 'funky',
    name: 'Funky',
    primary: '#7EACB5',
    lightBg: '#FADFA1',
    lightBgSec: '#FFF4EA',
    darkBg: '#131010',
    darkBgSec: '#2B2014',
  },
  {
    id: 'eco',
    name: 'Eco',
    primary: '#77B254',
    lightBg: '#E1FFBB',
    lightBgSec: '#F5F5F5',
    darkBg: '#16423C',
    darkBgSec: '#235950',
  },
];

// Curated workspace background themes (paired seamlessly with Light & Dark mode)
export const BG_THEMES = [
  { id: 'studio', name: 'Theme', previewLight: 'linear-gradient(135deg,#F0F3F8,#e4e8f0)', previewDark: 'linear-gradient(135deg,#242428,#1A1A1D)' },
  { id: 'linen', name: 'Linen', previewLight: '#eceae3', previewDark: '#171614' },
  { id: 'alabaster', name: 'Clean', previewLight: '#f1f2f0', previewDark: '#121415' },
  { id: 'mist-violet', name: 'Iris', previewLight: 'linear-gradient(135deg,#ece7fb,#e2daf8)', previewDark: 'linear-gradient(135deg,#1d192b,#14111e)' },
  { id: 'cloud-blue', name: 'Cloud', previewLight: 'linear-gradient(135deg,#e1ecf5,#d9e5f0)', previewDark: 'linear-gradient(135deg,#101924,#0e141c)' },
  { id: 'blush-sand', name: 'Sand', previewLight: 'linear-gradient(135deg,#f3e6e1,#e9dbd4)', previewDark: 'linear-gradient(135deg,#211817,#171211)' },
  { id: 'matcha', name: 'Matcha', previewLight: 'linear-gradient(135deg,#e4ecdf,#dae5d3)', previewDark: 'linear-gradient(135deg,#141c13,#101510)' },
  { id: 'slate-dusk', name: 'Dusk', previewLight: 'linear-gradient(135deg,#263137,#151b1e)', previewDark: 'linear-gradient(135deg,#1c2429,#0b0f11)' },
];

// 9-point anchor points for Cut/Crop mode
export const CROP_ANCHORS = [
  { id: 'tl', x: 0, y: 0, label: 'Top Left' },
  { id: 'tc', x: 50, y: 0, label: 'Top Center' },
  { id: 'tr', x: 100, y: 0, label: 'Top Right' },
  { id: 'ml', x: 0, y: 50, label: 'Middle Left' },
  { id: 'mc', x: 50, y: 50, label: 'Center' },
  { id: 'mr', x: 100, y: 50, label: 'Middle Right' },
  { id: 'bl', x: 0, y: 100, label: 'Bottom Left' },
  { id: 'bc', x: 50, y: 100, label: 'Bottom Center' },
  { id: 'br', x: 100, y: 100, label: 'Bottom Right' },
];
