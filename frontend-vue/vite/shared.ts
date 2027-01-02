import fs from 'node:fs';
import path from 'path';

export const sharedResolve = {
  alias: {
    '@': path.resolve(import.meta.dirname, '../src')
  },
  extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json', '.vue']
};

const components = path.resolve(import.meta.dirname, '../node_modules/element-plus/es/components');

/**
 * 全部组件的样式入口，供开发服务器预先打包；否则首次打开页面时才发现新样式，会重新打包并刷新页面。
 * Element Plus 没有为样式入口提供类型声明，Vite 的通配写法因此匹配不到它们。
 */
export const elementPlusStyles = () =>
  fs
    .readdirSync(components)
    .filter((name) => fs.existsSync(path.join(components, name, 'style/css.mjs')))
    .map((name) => `element-plus/es/components/${name}/style/css`);
