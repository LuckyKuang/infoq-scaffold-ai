import { describe, expect, it } from 'vitest';
import { defaultLayoutSettings, normalizeThemeColor } from '@/store/modules/settings';

describe('store/settings theme color', () => {
  it.each([
    ['#1f6fd0', '#1F6FD0'],
    [' FF4500 ', '#FF4500'],
    ['#abc', '#AABBCC'],
    ['RGB(255,69,0)', '#FF4500'],
    ['rgba(0, 300, 9, 0.5)', '#00FF09']
  ])('normalizes %s to %s', (color, expected) => {
    expect(normalizeThemeColor(color)).toBe(expected);
  });

  it.each(['invalid-theme', '', null, undefined, '#12345', 'rgb(1,2)'])('falls back to the default for %s', (color) => {
    expect(normalizeThemeColor(color)).toBe(defaultLayoutSettings.theme);
  });
});
