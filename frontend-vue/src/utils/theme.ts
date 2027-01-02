/** 深色模式，按保存的选择设置页面外观 */
export const useDarkMode = () => useDark({ storageKey: 'useDarkKey', valueDark: 'dark', valueLight: 'light' });

// 处理主题样式
export const handleThemeStyle = (theme: string) => {
  // 主题色来自 localStorage，可能被其他工作区写成缺失或非法值；
  // 直接进入派生会抛 "Cannot read properties of undefined (reading 'replace')"，
  // 这里显式跳过并留痕，避免整个应用渲染中断
  if (typeof theme !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(theme.trim())) {
    console.warn('[theme] 跳过非法的主题色:', theme);
    return;
  }
  const primary = theme.trim();
  document.documentElement.style.setProperty('--el-color-primary', primary);
  for (let i = 1; i <= 9; i++) {
    document.documentElement.style.setProperty(`--el-color-primary-light-${i}`, `${getLightColor(primary, i / 10)}`);
  }
  for (let i = 1; i <= 9; i++) {
    document.documentElement.style.setProperty(`--el-color-primary-dark-${i}`, `${getDarkColor(primary, i / 10)}`);
  }
};

// hex颜色转rgb颜色
export const hexToRgb = (str: string): string[] => {
  if (typeof str !== 'string') {
    throw new TypeError(`hexToRgb 需要字符串颜色值，收到 ${typeof str}`);
  }
  str = str.replace('#', '');
  const hexs = str.match(/../g);
  for (let i = 0; i < 3; i++) {
    if (hexs) {
      hexs[i] = String(parseInt(hexs[i], 16));
    }
  }
  return hexs ? hexs : [];
};

// rgb颜色转Hex颜色
export const rgbToHex = (r: string, g: string, b: string) => {
  const hexs = [Number(r).toString(16), Number(g).toString(16), Number(b).toString(16)];
  for (let i = 0; i < 3; i++) {
    if (hexs[i].length == 1) {
      hexs[i] = `0${hexs[i]}`;
    }
  }
  return `#${hexs.join('')}`;
};

// 变浅颜色值
export const getLightColor = (color: string, level: number) => {
  const rgb = hexToRgb(color);
  for (let i = 0; i < 3; i++) {
    const s = (255 - Number(rgb[i])) * level + Number(rgb[i]);
    rgb[i] = String(Math.floor(s));
  }
  return rgbToHex(rgb[0], rgb[1], rgb[2]);
};

// 变深颜色值
export const getDarkColor = (color: string, level: number) => {
  const rgb = hexToRgb(color);
  for (let i = 0; i < 3; i++) {
    rgb[i] = String(Math.floor(Number(rgb[i]) * (1 - level)));
  }
  return rgbToHex(rgb[0], rgb[1], rgb[2]);
};
