import { getDarkColor, getLightColor, handleThemeStyle, hexToRgb, rgbToHex } from '@/utils/theme';

const color = (name: string) => document.documentElement.style.getPropertyValue(`--el-color-primary${name}`);

describe('主题颜色', () => {
  beforeEach(() => document.documentElement.removeAttribute('style'));

  it('十六进制与 RGB 互相转换', () => {
    expect(hexToRgb('#ffffff')).toEqual(['255', '255', '255']);
    expect(hexToRgb('000a10')).toEqual(['0', '10', '16']);
    expect(hexToRgb('')).toEqual([]);
    expect(rgbToHex('255', '0', '16')).toBe('#ff0010');
    expect(() => hexToRgb(undefined as never)).toThrow('hexToRgb 需要字符串颜色值，收到 undefined');
  });

  it('按比例变浅和变深', () => {
    expect([0, 0.5, 1].map((level) => getLightColor('#000000', level))).toEqual(['#000000', '#7f7f7f', '#ffffff']);
    expect([0, 0.5, 1].map((level) => getDarkColor('#ffffff', level))).toEqual(['#ffffff', '#7f7f7f', '#000000']);
  });

  it('应用主题色及其深浅各 9 级', () => {
    handleThemeStyle(' #409eff ');

    expect(color('')).toBe('#409eff');
    expect([color('-light-1'), color('-light-9')]).toEqual(['#53a7ff', '#ebf5ff']);
    expect([color('-dark-1'), color('-dark-9')]).toEqual(['#398ee5', '#060f19']);
    for (let level = 1; level <= 9; level++) {
      expect(color(`-light-${level}`)).toBe(getLightColor('#409eff', level / 10));
      expect(color(`-dark-${level}`)).toBe(getDarkColor('#409eff', level / 10));
    }
  });

  it.each([undefined, null, '', 'red', '#fff', '#12345g', '#1234567'])('颜色 %j 无效时保持不变并记录', (theme) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    handleThemeStyle(theme as string);

    expect(color('')).toBe('');
    expect(warn).toHaveBeenCalledOnce();
  });
});
