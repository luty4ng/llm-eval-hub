export type ThemeMode = 'dark' | 'light';

export type AccentPresetId = 'amber' | 'cobalt' | 'pine' | 'rust' | 'mono' | 'custom';

export interface ThemeConfig {
  mode: ThemeMode;
  accent: AccentPresetId;
  customHex: string;
}

export interface AccentTokens {
  accent: string;
  accentHover: string;
  accentInk: string;
  accentSoft: string;
  accentSoftInk: string;
  t1Bg: string;
  t1Ink: string;
}

export interface AccentPreset {
  id: Exclude<AccentPresetId, 'custom'>;
  name: string;
  desc: string;
  dark: AccentTokens;
  light: AccentTokens;
}

export const STORAGE_KEY = 'eval_hub_theme_v1';

export const DEFAULT_THEME: ThemeConfig = {
  mode: 'dark',
  accent: 'amber',
  customHex: '#D49B42',
};

export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: 'amber',
    name: '哑光琥珀',
    desc: '方案 C 默认主题色，暖金低饱和',
    dark: {
      accent: '#D49B42',
      accentHover: '#C38A30',
      accentInk: '#131416',
      accentSoft: '#272219',
      accentSoftInk: '#EBC075',
      t1Bg: '#2B2418',
      t1Ink: '#EBC075',
    },
    light: {
      accent: '#9A6310',
      accentHover: '#82520B',
      accentInk: '#FFFFFF',
      accentSoft: '#FBF3E4',
      accentSoftInk: '#7A4B08',
      t1Bg: '#9A6310',
      t1Ink: '#FFFFFF',
    },
  },
  {
    id: 'cobalt',
    name: '克制钴蓝',
    desc: '理性冷静，偏技术评测风格',
    dark: {
      accent: '#6EA0E8',
      accentHover: '#588CD8',
      accentInk: '#11151D',
      accentSoft: '#1A2333',
      accentSoftInk: '#A9C7F5',
      t1Bg: '#1B2536',
      t1Ink: '#A9C7F5',
    },
    light: {
      accent: '#245299',
      accentHover: '#1C427D',
      accentInk: '#FFFFFF',
      accentSoft: '#E8F0FC',
      accentSoftInk: '#1A3F7A',
      t1Bg: '#245299',
      t1Ink: '#FFFFFF',
    },
  },
  {
    id: 'pine',
    name: '松石青',
    desc: '温润低饱和青绿，久看不累',
    dark: {
      accent: '#5BB393',
      accentHover: '#499E80',
      accentInk: '#101915',
      accentSoft: '#172721',
      accentSoftInk: '#97D8BE',
      t1Bg: '#182923',
      t1Ink: '#97D8BE',
    },
    light: {
      accent: '#22664F',
      accentHover: '#1A523F',
      accentInk: '#FFFFFF',
      accentSoft: '#E5F0EB',
      accentSoftInk: '#1A523F',
      t1Bg: '#22664F',
      t1Ink: '#FFFFFF',
    },
  },
  {
    id: 'rust',
    name: '哑光赭红',
    desc: '沉稳暖砖红，强化头名辨识度',
    dark: {
      accent: '#DF816D',
      accentHover: '#CE6E59',
      accentInk: '#181312',
      accentSoft: '#2C1E1B',
      accentSoftInk: '#F2AEA0',
      t1Bg: '#2E1F1C',
      t1Ink: '#F2AEA0',
    },
    light: {
      accent: '#9E3B28',
      accentHover: '#852F1F',
      accentInk: '#FFFFFF',
      accentSoft: '#F9EAE6',
      accentSoftInk: '#802D1D',
      t1Bg: '#9E3B28',
      t1Ink: '#FFFFFF',
    },
  },
  {
    id: 'mono',
    name: '纯灰墨',
    desc: '彻底去彩色，仅以黑白灰明度分级',
    dark: {
      accent: '#ECEDF0',
      accentHover: '#D4D6DC',
      accentInk: '#131416',
      accentSoft: '#26282E',
      accentSoftInk: '#ECEDF0',
      t1Bg: '#2C2F36',
      t1Ink: '#FFFFFF',
    },
    light: {
      accent: '#18181B',
      accentHover: '#2E2E34',
      accentInk: '#FFFFFF',
      accentSoft: '#EFEFF2',
      accentSoftInk: '#18181B',
      t1Bg: '#18181B',
      t1Ink: '#FFFFFF',
    },
  },
];

function parseHex(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  weightB: number,
): [number, number, number] {
  const w = Math.max(0, Math.min(1, weightB));
  return [
    a[0] * (1 - w) + b[0] * w,
    a[1] * (1 - w) + b[1] * w,
    a[2] * (1 - w) + b[2] * w,
  ];
}

function relLuminance([r, g, b]: [number, number, number]): number {
  const lin = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const la = relLuminance(a);
  const lb = relLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

export function normalizeHex(input: string, fallback = DEFAULT_THEME.customHex): string {
  const parsed = parseHex(input);
  return parsed ? toHex(...parsed) : fallback;
}

export function deriveCustomAccentTokens(rawHex: string, mode: ThemeMode): AccentTokens {
  const base = parseHex(rawHex) ?? [212, 155, 66];
  const darkSurface: [number, number, number] = [27, 28, 31];
  const lightSurface: [number, number, number] = [255, 255, 255];
  const darkInk: [number, number, number] = [19, 20, 22];
  const white: [number, number, number] = [255, 255, 255];

  if (mode === 'dark') {
    let accentRgb = base;
    for (let step = 0; step < 12 && contrastRatio(accentRgb, darkSurface) < 4.5; step++) {
      accentRgb = mixRgb(accentRgb, white, 0.14);
    }
    const hoverRgb = mixRgb(accentRgb, darkInk, 0.14);
    const accentInk =
      contrastRatio(accentRgb, darkInk) >= contrastRatio(accentRgb, white)
        ? '#131416'
        : '#FFFFFF';
    const softRgb = mixRgb(darkSurface, accentRgb, 0.14);
    let softInkRgb = mixRgb(accentRgb, white, 0.3);
    for (let step = 0; step < 10 && contrastRatio(softInkRgb, softRgb) < 5.5; step++) {
      softInkRgb = mixRgb(softInkRgb, white, 0.2);
    }
    const t1BgRgb = mixRgb(darkSurface, accentRgb, 0.18);
    return {
      accent: toHex(...accentRgb),
      accentHover: toHex(...hoverRgb),
      accentInk,
      accentSoft: toHex(...softRgb),
      accentSoftInk: toHex(...softInkRgb),
      t1Bg: toHex(...t1BgRgb),
      t1Ink: toHex(...softInkRgb),
    };
  }

  let accentRgb = base;
  for (let step = 0; step < 14 && contrastRatio(accentRgb, lightSurface) < 4.6; step++) {
    accentRgb = mixRgb(accentRgb, darkInk, 0.15);
  }
  const hoverRgb = mixRgb(accentRgb, darkInk, 0.16);
  const accentInk =
    contrastRatio(accentRgb, white) >= contrastRatio(accentRgb, darkInk)
      ? '#FFFFFF'
      : '#131416';
  const softRgb = mixRgb(lightSurface, accentRgb, 0.11);
  let softInkRgb = mixRgb(accentRgb, darkInk, 0.22);
  for (let step = 0; step < 10 && contrastRatio(softInkRgb, softRgb) < 5.5; step++) {
    softInkRgb = mixRgb(softInkRgb, darkInk, 0.2);
  }
  return {
    accent: toHex(...accentRgb),
    accentHover: toHex(...hoverRgb),
    accentInk,
    accentSoft: toHex(...softRgb),
    accentSoftInk: toHex(...softInkRgb),
    t1Bg: toHex(...accentRgb),
    t1Ink: accentInk,
  };
}

export function resolveAccentTokens(config: ThemeConfig): AccentTokens {
  if (config.accent === 'custom') {
    return deriveCustomAccentTokens(config.customHex, config.mode);
  }
  const preset = ACCENT_PRESETS.find((p) => p.id === config.accent) ?? ACCENT_PRESETS[0];
  return config.mode === 'dark' ? preset.dark : preset.light;
}

export function loadThemeConfig(): ThemeConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_THEME;
    const parsed = JSON.parse(raw) as Partial<ThemeConfig>;
    const mode: ThemeMode = parsed.mode === 'light' ? 'light' : 'dark';
    const validPresets: AccentPresetId[] = ['amber', 'cobalt', 'pine', 'rust', 'mono', 'custom'];
    const accent: AccentPresetId = validPresets.includes(parsed.accent as AccentPresetId)
      ? (parsed.accent as AccentPresetId)
      : 'amber';
    const customHex = normalizeHex(parsed.customHex ?? DEFAULT_THEME.customHex);
    return { mode, accent, customHex };
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveThemeConfig(config: ThemeConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function applyThemeConfig(config: ThemeConfig): void {
  const root = document.documentElement;
  root.dataset.mode = config.mode;
  root.style.colorScheme = config.mode;

  const tokens = resolveAccentTokens(config);
  root.style.setProperty('--accent', tokens.accent);
  root.style.setProperty('--accent-hover', tokens.accentHover);
  root.style.setProperty('--accent-ink', tokens.accentInk);
  root.style.setProperty('--accent-soft', tokens.accentSoft);
  root.style.setProperty('--accent-soft-ink', tokens.accentSoftInk);
  root.style.setProperty('--t1-bg', tokens.t1Bg);
  root.style.setProperty('--t1-ink', tokens.t1Ink);
}
