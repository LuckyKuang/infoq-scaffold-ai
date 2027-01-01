import { validateType } from 'vue-types';
import ProjectTypes, { propTypes } from '@/utils/propTypes';

describe('组件属性类型', () => {
  it('没有默认值，可以单独指定', () => {
    for (const type of ['func', 'bool', 'string', 'number', 'object', 'integer'] as const) {
      expect((propTypes[type] as { default?: unknown }).default).toBeUndefined();
    }
    expect(propTypes.string.def('默认').default).toBe('默认');
  });

  it.each([
    ['color: red', true],
    [{ color: 'red' }, true],
    [1, false]
  ])('样式可以是文字或对象：%j', (value, accepted) => {
    expect(validateType(ProjectTypes.style, value, true) === true).toBe(accepted);
  });
});
