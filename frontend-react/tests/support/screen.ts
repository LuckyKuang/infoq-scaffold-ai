import { Tooltip } from 'antd';
import { vi } from 'vitest';
import { backend } from './backend';

/** 用例可能使用假定时器，这里始终用真实的。 */
const realTimeout = globalThis.setTimeout;
const realImmediate = globalThis.setImmediate;

/** 界面内容；不含页面顶部的跳转进度条，它会自行持续变化。 */
const content = () => document.body.innerHTML.replace(/<div id="nprogress"[\s\S]*?<div class="peg"[^>]*><\/div><\/div><\/div>/, '');

interface Fiber {
  tag: number;
  type: unknown;
  memoizedProps: { title?: unknown } | null;
  memoizedState: unknown;
  return: Fiber | null;
  child: Fiber | null;
  sibling: Fiber | null;
  /** 根节点上是整个界面的状态。 */
  stateNode: { current: Fiber; pendingLanes: number };
}
const internals = (element: Element, prefix: string) => {
  const key = Object.keys(element).find((name) => name.startsWith(prefix));
  return key ? (element as unknown as Record<string, Fiber>)[key] : undefined;
};
/** 渲染这个元素的组件；只用于读取不会改变的属性。 */
export const fiberOf = (element: Element) => internals(element, '__reactFiber$') ?? null;
const SUSPENSE = 13;

/** 按需加载的页面尚未就绪：正在显示占位内容，或跳转时仍停留在原来的页面。 */
const loadingPage = () => {
  const pending = (fiber: Fiber | null): boolean => {
    for (let node = fiber; node; node = node.sibling) {
      if ((node.tag === SUSPENSE && node.memoizedState !== null) || pending(node.child)) return true;
    }
    return false;
  };
  return [...document.body.children].some((element) => {
    const root = internals(element, '__reactContainer$')?.stateNode;
    return root !== undefined && (root.pendingLanes !== 0 || pending(root.current));
  });
};

/** 等待页面跳转、请求、渲染和组件内部的零延迟定时器全部完成。 */
export const settle = async () => {
  let previous = '';
  for (let quiet = 0, round = 0; quiet < 4 && round < 200; round++) {
    await new Promise<void>((resolve) => realImmediate(resolve));
    // 零延迟定时器实际至少等 1 毫秒
    if (quiet || backend.busy()) await new Promise((resolve) => realTimeout(resolve, 1));
    for (let wait = 0; quiet === 2 && wait < 2000 && loadingPage(); wait++) await new Promise((resolve) => realTimeout(resolve, 2));
    const current = content();
    quiet = !backend.busy() && current === previous ? quiet + 1 : 0;
    previous = current;
  }
  // 日期已固定，用户总是稍后才进行下一步操作
  vi.setSystemTime(Date.now() + 1);
};

const waitFor = <T>(find: () => T) => vi.waitFor(find, { timeout: 1500, interval: 10 });
/** 元素显示的文字；不含图标里的样式。 */
const textOf = (element: Element | null | undefined): string => {
  if (!element) return '';
  if (!element.querySelector('style')) return element.textContent;
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll('style').forEach((style) => style.remove());
  return copy.textContent;
};
const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
/** 两个汉字的按钮会在中间加空格，比较时忽略。 */
const compact = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, '');

const visible = (element: Element) => {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if ((node as HTMLElement).style?.display === 'none' || node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('hidden')) return false;
    if (/\bant-[\w-]+-hidden\b/.test(node.getAttribute('class') ?? '')) return false;
  }
  return element.isConnected;
};
const shown = (selector: string, root: ParentNode = document) => [...root.querySelectorAll(selector)].filter(visible);

/** 按钮对用户显示的名称：文字，或只有图标时鼠标悬停的提示。 */
const nameOf = (button: Element) => {
  const text = button.getAttribute('aria-label') || textOf(button);
  if (compact(text)) return compact(text);
  for (let fiber = fiberOf(button); fiber; fiber = fiber.return) {
    if (fiber.type === Tooltip) return compact(String(fiber.memoizedProps?.title ?? ''));
    if (fiber.type === 'td' || fiber.type === 'form') break;
  }
  return '';
};

const BUTTONS = 'button:not([role="switch"]), [role="button"], [role="menuitem"], a[href]';
/** 输入框、选择框、分页和提示自带的小按钮。 */
const BUILT_IN = [
  '.ant-input-affix-wrapper',
  '.ant-input-number',
  '.ant-select',
  '.ant-picker',
  '.ant-pagination',
  '.ant-tabs-nav-operations',
  '.ant-message',
  '.ant-notification',
  '.ant-modal-close',
  '.ant-drawer-close',
  '.ant-table-row-expand-icon'
].join(',');

const isDisabled = (element: Element) =>
  (element as HTMLButtonElement).disabled ||
  element.getAttribute('aria-disabled') === 'true' ||
  /\bant-btn-loading\b|-disabled\b/.test(element.getAttribute('class') ?? '');

const press = async (element: Element) => {
  for (const type of ['mousedown', 'mouseup', 'click']) element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
  await settle();
};

const type = async (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  if (input.disabled || input.readOnly) throw new Error(`输入框不可编辑：${input.placeholder}`);
  input.focus();
  // React 跟踪输入框的 value，必须调用原生的赋值方法；浏览器不允许输入超过 maxlength 的内容，jsdom 不会拦截
  const { set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!;
  set!.call(input, input.maxLength >= 0 ? value.slice(0, input.maxLength) : value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
};

const POPUP = '.ant-select-dropdown';

/** 当前展开的下拉框中的选项；树形下拉框先展开全部层级。 */
const popupOptions = async () => {
  for (;;) {
    const closed = shown(`${POPUP} .ant-select-tree-switcher_close`);
    if (!closed.length) break;
    await press(closed[0]);
  }
  const nodes = shown(`${POPUP} .ant-select-tree-node-content-wrapper`);
  return nodes.length ? nodes : shown(`${POPUP} .ant-select-item-option`);
};

const pickFromPopup = async (option: string) => {
  const items = await popupOptions();
  const item = items.find((element) => compact(element.textContent) === compact(option));
  if (!item) throw new Error(`下拉框没有“${option}”，可选：${items.map((element) => clean(element.textContent)).join('、')}`);
  if (item.matches('.ant-select-item-option-disabled') || item.closest('.ant-select-tree-treenode-disabled'))
    throw new Error(`选项“${option}”不可选`);
  await press(item);
};

/** 可以选择时分的日期控件需要点“确定”才生效。 */
const confirmDate = async () => {
  const button = shown('.ant-picker-ok')[0];
  if (button) await press(button);
};

const CHOICES = '.ant-radio-wrapper, .ant-radio-button-wrapper, .ant-checkbox-wrapper';

export class Field {
  constructor(private readonly item: Element) {}

  private find = <T extends Element>(selector: string) => this.item.querySelector<T>(selector);

  async fill(value: string | number | boolean | string[]) {
    if (this.find('.ant-picker-range')) {
      // 依次点击起止两天，日历不在对应月份时先翻页
      await press(this.find('.ant-picker-input input')!);
      this.find<HTMLInputElement>('.ant-picker-input input')!.focus();
      for (const date of value as string[]) {
        const panel = shown('.ant-picker-dropdown').at(-1)!;
        const day = () => panel.querySelector(`.ant-picker-cell-in-view[title="${date}"]`);
        for (let step = 0; !day() && step < 60; step++) {
          const first = panel.querySelector('.ant-picker-cell-in-view')!.getAttribute('title')!;
          await press(shown(first > date ? '.ant-picker-header-prev-btn' : '.ant-picker-header-next-btn', panel)[0]);
        }
        await press(day()!);
        await confirmDate();
      }
    } else if (this.find('.ant-picker')) {
      await press(this.find('.ant-picker-input input')!);
      await type(this.find<HTMLInputElement>('.ant-picker-input input')!, String(value));
      await confirmDate();
    } else if (this.find('.ql-editor')) {
      this.find('.ql-editor')!.innerHTML = String(value);
      await settle();
    } else if (this.find('.ant-select')) {
      const multiple = Array.isArray(value);
      for (const option of multiple ? value : [value]) {
        await this.openOptions();
        await pickFromPopup(String(option));
      }
      if (multiple) await this.closeOptions();
    } else if (this.find('.ant-switch')) {
      if (this.value() !== value) await press(this.find('.ant-switch')!);
    } else if (this.find(CHOICES)) {
      const choices = [...this.item.querySelectorAll(CHOICES)];
      const choice = choices.find((element) => compact(element.textContent) === compact(String(value)));
      if (!choice) throw new Error(`没有选项“${value}”，可选：${choices.map((element) => clean(element.textContent)).join('、')}`);
      await press(choice.querySelector('input')!);
    } else {
      await type(this.find<HTMLInputElement>('input, textarea')!, String(value));
      // 数字输入框在离开时才确定取值
      if (this.find('.ant-input-number')) await this.leave();
    }
  }

  private openOptions = async () => {
    if (!(await popupOptions()).length) await press(this.find('.ant-select')!);
  };

  private closeOptions = () => press(this.find('.ant-select')!);

  /** 下拉框、单选和多选中可以看到的选项。 */
  async options(): Promise<string[]> {
    if (!this.find('.ant-select')) return [...this.item.querySelectorAll(CHOICES)].map((element) => clean(element.textContent));
    await this.openOptions();
    const names = (await popupOptions()).map((element) => clean(element.textContent));
    await this.closeOptions();
    return names;
  }

  /** 清空可清除的选择框或输入框。 */
  async clear() {
    const icon = this.find('.ant-select-clear, .ant-input-clear-icon:not(.ant-input-clear-icon-hidden), .ant-picker-clear');
    if (!icon) throw new Error('没有清空按钮');
    await press(icon);
  }

  /** 按回车；与浏览器一致，表单中有提交按钮时还会触发一次提交。 */
  async enter() {
    const input = this.find<HTMLInputElement>('input')!;
    input.focus();
    const init = { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true };
    const allowed = input.dispatchEvent(new KeyboardEvent('keydown', init));
    if (allowed) input.form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    input.dispatchEvent(new KeyboardEvent('keyup', init));
    await settle();
  }

  /** 离开输入框。 */
  async leave() {
    const input = this.find<HTMLInputElement>('input, textarea')!;
    input.focus();
    input.blur();
    await settle();
  }

  /** 用户看到的当前值：输入内容、选中项的文字或开关状态。 */
  value(): string | boolean | string[] {
    if (this.find('.ql-editor')) return clean(this.find('.ql-editor')!.textContent);
    if (this.find('.ant-select-multiple')) {
      return [...this.item.querySelectorAll('.ant-select-selection-item-content')].map((element) => clean(element.textContent));
    }
    if (this.find('.ant-select')) return clean(this.find('.ant-select-content-has-value')?.textContent);
    if (this.find('.ant-switch')) return this.find('.ant-switch')!.getAttribute('aria-checked') === 'true';
    if (this.find(CHOICES)) {
      const checked = [...this.item.querySelectorAll(CHOICES)].filter((element) => element.querySelector<HTMLInputElement>('input')!.checked);
      return checked.map((element) => clean(element.textContent)).join('、');
    }
    const inputs = [...this.item.querySelectorAll<HTMLInputElement>('input, textarea')].map((input) => input.value);
    return inputs.length > 1 ? inputs : inputs[0];
  }

  /** 最多可以输入的字数。 */
  get limit() {
    return this.find<HTMLInputElement>('input, textarea')!.maxLength;
  }

  get disabled() {
    return [...this.item.querySelectorAll<HTMLInputElement>('input, textarea, button')].some((control) => control.disabled);
  }
}

export class Row {
  constructor(
    private readonly element: Element,
    private readonly headers: string[]
  ) {}

  private cellElement(header: string) {
    const index = this.headers.indexOf(header);
    if (index < 0) throw new Error(`表格没有“${header}”列，现有：${this.headers.filter(Boolean).join('、')}`);
    return this.element.querySelectorAll(':scope > td')[index];
  }

  cell = (header: string) => clean(this.cellElement(header).textContent);

  /** 除选择框和操作外，按表头返回整行文字。 */
  values() {
    return Object.fromEntries(this.headers.filter((header) => header && header !== '操作').map((header) => [header, this.cell(header)]));
  }

  private buttonElements = () => shown(BUTTONS, this.element).filter((element) => !element.closest(BUILT_IN));

  buttons = () => this.buttonElements().map(nameOf).filter(Boolean);

  private button(name: string) {
    const button = this.buttonElements().find((element) => nameOf(element) === compact(name));
    if (!button) throw new Error(`这一行没有“${name}”，现有：${this.buttons().join('、')}`);
    return button;
  }

  async click(name: string) {
    if (this.isDisabled(name)) throw new Error(`“${name}”不可点击`);
    await press(this.button(name));
  }

  isDisabled = (name: string) => isDisabled(this.button(name));

  isSelectable = () => !this.element.querySelector<HTMLInputElement>('.ant-table-selection-column input')!.disabled;

  select = () => press(this.element.querySelector('.ant-table-selection-column input')!);

  isOn = (header: string) => this.cellElement(header).querySelector('.ant-switch')!.getAttribute('aria-checked') === 'true';

  /** 开关是否不可操作。 */
  isLocked = (header: string) => isDisabled(this.cellElement(header).querySelector('.ant-switch')!);

  toggle(header: string) {
    if (this.isLocked(header)) throw new Error(`“${header}”不可切换`);
    return press(this.cellElement(header).querySelector('.ant-switch')!);
  }

  /** 表格单元格中的输入控件。 */
  field = (header: string) => new Field(this.cellElement(header));

  press = () => press(this.element.querySelector('td:not(.ant-table-selection-column)')!);

  expand = () => press(this.element.querySelector('.ant-table-row-expand-icon')!);
}

const DIALOGS = '.ant-modal:not(.ant-modal-confirm), .ant-drawer-section';

/** 用户看到的界面：全部按名称查找并操作，不读取组件内部状态。 */
export class Screen {
  constructor(private readonly root: () => Element) {}

  private all = (selector: string) => shown(selector, this.root());

  text = () => clean(textOf(this.root()));

  find = (selector: string) => this.all(selector)[0];

  findAll = (selector: string) => this.all(selector);

  private buttonElements = () =>
    this.all(BUTTONS).filter(
      (element) => !element.closest(`${BUILT_IN}, .ant-table-row, .ant-table-thead`) && !element.parentElement!.closest('button')
    );

  /** 当前可见按钮的名称；不含表格行内、弹窗和确认框中的按钮。 */
  buttons = () =>
    this.buttonElements()
      .filter((element) => (element.closest(DIALOGS) ?? document.body) === (this.root().closest(DIALOGS) ?? document.body))
      .filter((element) => !element.closest('.ant-modal-confirm'))
      .map(nameOf)
      .filter(Boolean);

  private button(name: string) {
    const found = this.buttonElements().filter((element) => nameOf(element) === compact(name));
    return found.find((element) => element.closest(DIALOGS) === this.root().closest(DIALOGS)) ?? found[0];
  }

  has = (name: string) => Boolean(this.button(name));

  isDisabled(name: string) {
    const button = this.button(name);
    if (!button) throw new Error(`没有“${name}”按钮，现有：${this.buttons().join('、')}`);
    return isDisabled(button);
  }

  async click(name: string) {
    const button = await waitFor(() => {
      const found = this.button(name);
      if (!found) throw new Error(`没有“${name}”按钮，现有：${this.buttons().join('、')}`);
      return found;
    });
    if (isDisabled(button)) throw new Error(`“${name}”不可点击`);
    await press(button);
  }

  /** 打开下拉菜单并选择一项。 */
  async chooseFrom(menu: string, item: string) {
    await this.click(menu);
    await new Screen(() => document.body).click(item);
  }

  /** 当前打开的下拉菜单中的选项。 */
  menuItems = () => shown('.ant-dropdown [role="menuitem"]').map((element) => clean(textOf(element)));

  /** 在打开的下拉菜单中选择一项。 */
  choose = (item: string) => press(shown('.ant-dropdown [role="menuitem"]').find((element) => clean(textOf(element)) === item)!);

  /** 点击没有名称的元素，例如图片。 */
  press = (selector: string) => press(this.find(selector));

  /** 点击对话框以外的空白处。 */
  pressOutside = () => press(shown('.ant-modal-wrap').at(-1)!);

  /** 点击独立的复选框。 */
  async check(name: string) {
    const box = this.all('.ant-checkbox-wrapper').find((element) => compact(element.textContent) === compact(name));
    if (!box) throw new Error(`没有“${name}”复选框`);
    await press(box.querySelector('input')!);
  }

  async hover(name: string) {
    this.button(name)!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await settle();
  }

  labels = () => this.all('.ant-form-item-label').map((element) => clean(element.textContent));

  field(label: string) {
    const items = this.all('.ant-form-item');
    const item = items.find(
      (element) =>
        clean(element.querySelector('.ant-form-item-label')?.textContent) === label ||
        (!element.querySelector('.ant-form-item-label') && element.querySelector(`[placeholder="${label}"]`))
    );
    if (!item) throw new Error(`没有“${label}”，现有：${this.labels().join('、')}`);
    return new Field(item);
  }

  hasField = (label: string) => this.labels().includes(label);

  async fill(values: Record<string, string | number | boolean | string[]>) {
    for (const [label, value] of Object.entries(values)) await this.field(label).fill(value);
  }

  values = (...labels: string[]) => Object.fromEntries(labels.map((label) => [label, this.field(label).value()]));

  /** 表单中正在显示的校验提示。 */
  async errors(): Promise<Record<string, string>> {
    // 校验提示在 10 毫秒后才移除
    await new Promise((resolve) => realTimeout(resolve, 15));
    await settle();
    return waitFor(() => {
      const items = this.all('.ant-form-item-has-error');
      const messages = items.map((item) => [
        clean(item.querySelector('.ant-form-item-label')?.textContent) || item.querySelector('input')?.placeholder,
        clean(item.querySelector('.ant-form-item-explain-error')?.textContent)
      ]);
      if (messages.some(([, message]) => !message)) throw new Error('校验提示尚未显示');
      return Object.fromEntries(messages);
    });
  }

  /** 最上层的对话框或抽屉。 */
  dialog() {
    const dialog = shown(DIALOGS).at(-1);
    if (!dialog) throw new Error('没有打开的对话框');
    return new Screen(() => dialog);
  }

  hasDialog = () => shown(DIALOGS).length > 0;

  isLoading = () => this.all('.ant-spin-spinning').length > 0;

  get title() {
    return clean(this.root().querySelector('.ant-modal-title, .ant-drawer-title')?.textContent);
  }

  private tableElement = (index: number) => {
    const table = this.all('.ant-table')[index];
    if (!table) throw new Error('没有表格');
    return table;
  };

  headers = (table = 0) => [...this.tableElement(table).querySelectorAll('.ant-table-thead th')].map((element) => clean(element.textContent));

  rows(table = 0) {
    const headers = this.headers(table);
    return shown('tr.ant-table-row', this.tableElement(table)).map((row) => new Row(row, headers));
  }

  /** 含有指定文字的行。 */
  row(text: string, table = 0) {
    const row = this.rows(table).find((item) => Object.values(item.values()).includes(text));
    if (!row) throw new Error(`没有“${text}”这一行`);
    return row;
  }

  /** 选中或取消当前页全部行。 */
  selectAll = () => press(this.tableElement(0).querySelector('.ant-table-thead .ant-checkbox-input')!);

  /** 点击分页的页码。 */
  currentPage = () => this.find('.ant-pagination-item-active')?.textContent;

  async goToPage(number: number) {
    const item = this.all('.ant-pagination-item').find((element) => clean(element.textContent) === String(number));
    await press(item!.querySelector('a, button')!);
  }

  /** 修改每页条数。 */
  async pageSize(size: number) {
    await press(this.find('.ant-pagination .ant-select')!);
    await pickFromPopup(`${size} 条/页`);
  }

  /** 点击对话框右上角的关闭按钮。 */
  close = () => press(this.root().querySelector('.ant-modal-close, .ant-drawer-close')!);

  /** 点击树节点。 */
  async pickNode(label: string) {
    await press(this.all('.ant-tree-node-content-wrapper').find((element) => clean(element.textContent) === label)!);
  }

  /** 勾选或取消树节点前的复选框。 */
  async checkNode(label: string) {
    const node = this.all('.ant-tree-treenode').find((element) => clean(element.textContent) === label);
    if (!node) throw new Error(`没有“${label}”，现有：${this.nodes().join('、')}`);
    await press(node.querySelector('.ant-tree-checkbox')!);
  }

  /** 展开或收起树节点。 */
  async toggleNode(label: string) {
    const node = this.all('.ant-tree-treenode').find((element) => clean(element.textContent) === label)!;
    await press(node.querySelector('.ant-tree-switcher')!);
  }

  nodes = () => this.all('.ant-tree-treenode').map((element) => clean(element.textContent));

  async tab(name: string) {
    await press(this.all('.ant-tabs-tab-btn').find((element) => clean(element.textContent) === name)!);
  }

  /** 在上传控件中选择文件。 */
  async chooseFile(...files: File[]) {
    const input = this.root().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }

  /** 点击表头排序。 */
  async sortBy(header: string) {
    await press([...this.tableElement(0).querySelectorAll('.ant-table-thead th')].find((element) => clean(element.textContent) === header)!);
  }

  /** 在没有标签的输入框中输入。 */
  async input(placeholder: string, value: string) {
    await type(this.find(`[placeholder="${placeholder}"]`) as HTMLInputElement, value);
  }
}

/** 整个应用中当前页面的部分，不含导航和侧栏。 */
export const mainContent = () => new Screen(() => document.querySelector('.layout-content')!);

/** 顶部提示和右上角通知的标题，最新的在最后。 */
export const messages = () =>
  [...document.querySelectorAll('.ant-message-notice-title, .ant-notification-notice-title')].map((element) => clean(element.textContent));

/** 提示的类型，用于区分错误和警告。 */
export const messageTypes = () =>
  [...document.querySelectorAll('.ant-message-notice, .ant-notification-notice')].map(
    (element) => element.className.match(/-notice-(\w+)(?:\s|$)/)?.[1]
  );

const box = () => shown('.ant-modal-confirm').at(-1);

/** 确认框的内容；没有弹出时返回空。 */
export const confirmation = () => clean(box()?.querySelector('.ant-modal-confirm-content')?.textContent);

const answerBox = async (button: string) => {
  const current = box();
  if (!current) throw new Error('没有弹出确认框');
  await press(current.querySelector(`.ant-modal-confirm-btns ${button}`)!);
};

export const confirm = () => answerBox('.ant-btn-primary');
export const dismiss = () => answerBox('.ant-btn:not(.ant-btn-primary)');
