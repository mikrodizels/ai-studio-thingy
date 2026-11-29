import { PersonaColorTheme } from './types';

export const DEFAULT_CUSTOM_COLORS: PersonaColorTheme = {
  nameColor: '#a8dab5',
  textColor: '#f0ebf5',
  bubbleColor: '#2a2438',
  bubbleOpacity: 0.9,
};

export const PRESET_COLORS_BY_ID: Record<string, PersonaColorTheme> = {
  'shy-girl': {
    // Sara Levi — Light beige/gray'ish theme (legible across bubble surfaces & dark studio inputs)
    nameColor: '#f5ecdc',
    textColor: '#e7e0d6',
    bubbleColor: '#6b645b',
    bubbleOpacity: 0.9,
  },
  'mean-girl': {
    // Britney Valentine — Royal lavender & warm sand theme
    nameColor: '#876dcf',
    textColor: '#731ccf',
    bubbleColor: '#d6af78',
    bubbleOpacity: 0.95,
  },
  'giselle-boutique': {
    // Giselle Laurier — Purple theme
    nameColor: '#d9a7ff',
    textColor: '#efe2ff',
    bubbleColor: '#432568',
    bubbleOpacity: 0.9,
  },
  'nova-cyber': {
    // Nova — Crimson theme
    nameColor: '#ff6e87',
    textColor: '#ffe3e8',
    bubbleColor: '#5c1727',
    bubbleOpacity: 0.9,
  },
};

export const USER_BUBBLE_COLORS: PersonaColorTheme = {
  nameColor: '#a8a8b0',
  textColor: '#d4d4dc',
  bubbleColor: '#36363d',
  bubbleOpacity: 0.85,
};

export interface ColorThemePresetItem {
  id: string;
  label: string;
  colors: PersonaColorTheme;
}

export const COLOR_THEME_PRESETS: ColorThemePresetItem[] = [
  { id: 'sara-beige', label: 'Light Beige', colors: PRESET_COLORS_BY_ID['shy-girl'] },
  { id: 'britney-pink', label: 'Pink', colors: PRESET_COLORS_BY_ID['mean-girl'] },
  { id: 'giselle-purple', label: 'Purple', colors: PRESET_COLORS_BY_ID['giselle-boutique'] },
  { id: 'nova-crimson', label: 'Crimson', colors: PRESET_COLORS_BY_ID['nova-cyber'] },
  {
    id: 'sage-emerald',
    label: 'Emerald',
    colors: {
      nameColor: '#7be4a7',
      textColor: '#e2f7eb',
      bubbleColor: '#1b4735',
      bubbleOpacity: 0.9,
    },
  },
  {
    id: 'midnight-blue',
    label: 'Ocean Blue',
    colors: {
      nameColor: '#7cc4ff',
      textColor: '#e2f1ff',
      bubbleColor: '#1d3659',
      bubbleOpacity: 0.9,
    },
  },
  {
    id: 'amber-gold',
    label: 'Warm Amber',
    colors: {
      nameColor: '#ffc86b',
      textColor: '#fff1d9',
      bubbleColor: '#4f3518',
      bubbleOpacity: 0.9,
    },
  },
  {
    id: 'studio-default',
    label: 'Studio Slate',
    colors: DEFAULT_CUSTOM_COLORS,
  },
  {
    id: 'synthwave',
    label: 'Synthwave',
    colors: {
      nameColor: '#64f5ff',
      textColor: '#f3e8ff',
      bubbleColor: '#261447',
      bubbleOpacity: 0.92,
    },
  },
  {
    id: 'matcha-cream',
    label: 'Matcha Cream',
    colors: {
      nameColor: '#2c5f3b',
      textColor: '#243628',
      bubbleColor: '#d8e8c8',
      bubbleOpacity: 0.94,
    },
  },
  {
    id: 'copper-ember',
    label: 'Copper Ember',
    colors: {
      nameColor: '#ff9e7d',
      textColor: '#ffece3',
      bubbleColor: '#3d1d26',
      bubbleOpacity: 0.92,
    },
  },
  {
    id: 'arctic-frost',
    label: 'Arctic Frost',
    colors: {
      nameColor: '#0f5a78',
      textColor: '#182b3a',
      bubbleColor: '#d6eef5',
      bubbleOpacity: 0.93,
    },
  },
];

export function normalizeHex(hex: string | undefined, fallback: string): string {
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((c) => c + c)
      .join('');
    return `#${expanded.toLowerCase()}`;
  }
  return fallback;
}

export function isValidHexInput(value: string): boolean {
  return /^#?[0-9a-fA-F]{6}$/.test(value.trim());
}

export function getDefaultColorsForPersonaId(personaId?: string): PersonaColorTheme {
  const preset = personaId ? PRESET_COLORS_BY_ID[personaId] : undefined;
  return preset ? { ...preset } : { ...DEFAULT_CUSTOM_COLORS };
}

export function resolvePersonaColors(
  colors?: Partial<PersonaColorTheme>,
  personaId?: string
): PersonaColorTheme {
  const base = getDefaultColorsForPersonaId(personaId);
  const rawOpacity =
    typeof colors?.bubbleOpacity === 'number' && Number.isFinite(colors.bubbleOpacity)
      ? colors.bubbleOpacity
      : base.bubbleOpacity;

  return {
    nameColor: normalizeHex(colors?.nameColor, base.nameColor),
    textColor: normalizeHex(colors?.textColor, base.textColor),
    bubbleColor: normalizeHex(colors?.bubbleColor, base.bubbleColor),
    bubbleOpacity: Math.min(1, Math.max(0.2, rawOpacity)),
  };
}

export function resolveUserColors(
  colors?: Partial<PersonaColorTheme>
): PersonaColorTheme {
  const rawOpacity =
    typeof colors?.bubbleOpacity === 'number' && Number.isFinite(colors.bubbleOpacity)
      ? colors.bubbleOpacity
      : USER_BUBBLE_COLORS.bubbleOpacity;

  return {
    nameColor: normalizeHex(colors?.nameColor, USER_BUBBLE_COLORS.nameColor),
    textColor: normalizeHex(colors?.textColor, USER_BUBBLE_COLORS.textColor),
    bubbleColor: normalizeHex(colors?.bubbleColor, USER_BUBBLE_COLORS.bubbleColor),
    bubbleOpacity: Math.min(1, Math.max(0.2, rawOpacity)),
  };
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const normalized = normalizeHex(hex, '#2a2438').slice(1);
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) =>
    Math.min(255, Math.max(0, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function hexToRgba(hex: string, alpha = 1): string {
  const { r, g, b } = hexToRgb(hex);
  const clamped = Math.min(1, Math.max(0, alpha));
  return `rgba(${r}, ${g}, ${b}, ${Number(clamped.toFixed(2))})`;
}

/**
 * Estimates perceived brightness of a hex color blended over dark studio canvas (#231e30)
 * so UI icons/secondary labels stay legible even when the user chooses a bright bubble color.
 */
export function isLightSurface(hex: string, opacity = 1): boolean {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.min(1, Math.max(0, opacity));
  // Blend over dark studio base (#231e30 -> 35, 30, 48)
  const br = r * a + 35 * (1 - a);
  const bg = g * a + 30 * (1 - a);
  const bb = b * a + 48 * (1 - a);
  const luminance = (0.299 * br + 0.587 * bg + 0.114 * bb) / 255;
  return luminance > 0.58;
}

export function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(1, Math.max(0, s));
  const val = Math.min(1, Math.max(0, v));

  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (hue < 60) {
    rPrime = c;
    gPrime = x;
  } else if (hue < 120) {
    rPrime = x;
    gPrime = c;
  } else if (hue < 180) {
    gPrime = c;
    bPrime = x;
  } else if (hue < 240) {
    gPrime = x;
    bPrime = c;
  } else if (hue < 300) {
    rPrime = x;
    bPrime = c;
  } else {
    rPrime = c;
    bPrime = x;
  }

  return {
    r: Math.round((rPrime + m) * 255),
    g: Math.round((gPrime + m) * 255),
    b: Math.round((bPrime + m) * 255),
  };
}

export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = ((gn - bn) / d) % 6;
    } else if (max === gn) {
      h = (bn - rn) / d + 2;
    } else {
      h = (rn - gn) / d + 4;
    }
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  const v = max;

  return { h, s, v };
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHsv(r, g, b);
}

export function hsvToHex(h: number, s: number, v: number): string {
  const { r, g, b } = hsvToRgb(h, s, v);
  return rgbToHex(r, g, b);
}
