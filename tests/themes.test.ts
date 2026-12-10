import { describe, expect, it } from 'vitest';
import { deriveSwatchFromHex, getSwatch } from '@/core/themes';
import { normalizeHexColor } from '@/core/types';

describe('custom hex colors & swatch derivation', () => {
  it('normalizes 3-digit and 6-digit hex codes', () => {
    expect(normalizeHexColor('#0af')).toBe('#00AAFF');
    expect(normalizeHexColor('  #2e8b57 ')).toBe('#2E8B57');
    expect(normalizeHexColor('not-hex')).toBeNull();
  });

  it('derives high-contrast text color automatically via WCAG luminance', () => {
    const brightYellow = deriveSwatchFromHex('#FDE047', 'light');
    expect(brightYellow.bar).toBe('#FDE047');
    expect(brightYellow.textOnBar).toBe('#111827');
    expect(brightYellow.progress).not.toBe(brightYellow.bar);

    const deepNavy = deriveSwatchFromHex('#1E3A8A', 'light');
    expect(deepNavy.textOnBar).toBe('#FFFFFF');

    const nearBlack = deriveSwatchFromHex('#0A0A0A', 'dark');
    expect(nearBlack.textOnBar).toBe('#FFFFFF');
    expect(nearBlack.progress).not.toBe('#0A0A0A');
  });

  it('resolves custom hex through getSwatch alongside palette tokens', () => {
    const custom = getSwatch('editorial', '#FF6B6B', 'light');
    expect(custom.bar).toBe('#FF6B6B');
    expect(custom.label).toBe('#FF6B6B');

    const preset = getSwatch('editorial', 'indigo', 'light');
    expect(preset.label).toBe('Indigo');
  });
});
