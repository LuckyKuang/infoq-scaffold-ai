import { mount } from '@vue/test-utils';
import Hamburger from '@/components/Hamburger/index.vue';

describe('components/Hamburger', () => {
  it('renders active class and emits toggle event when clicked', async () => {
    const wrapper = mount(Hamburger, {
      props: {
        isActive: true
      }
    });

    expect(wrapper.find('svg').classes()).toContain('is-active');
    // 根元素为 button，需提供可访问名称与展开状态
    expect(wrapper.get('button').attributes('aria-label')).toBe('收起侧栏');
    expect(wrapper.get('button').attributes('aria-expanded')).toBe('true');

    await wrapper.get('button').trigger('click');
    expect(wrapper.emitted('toggleClick')).toBeTruthy();
    expect(wrapper.emitted('toggleClick')).toHaveLength(1);
  });
});
