import { flushPromises } from '@vue/test-utils';
import { vi } from 'vitest';
import type { VNode } from 'vue';
import { hasPermi } from '@/directive/permission';
import router from '@/router';
import { backend } from './backend';

/** 用例可能使用假定时器，这里始终用真实的。 */
const realTimeout = globalThis.setTimeout;

let navigating = false;
router.beforeEach(() => void (navigating = true));
router.afterEach(() => void (navigating = false));
router.onError(() => void (navigating = false));

/** 正在进行的进入或离开动画；页面可以自定义 -active 类名，起止状态的类名是固定的。 */
const animating = () => Boolean(document.querySelector('[class*="-enter-"], [class*="-leave-"]'));

/** 等待页面跳转、请求、渲染、动画和组件内部的零延迟定时器全部完成。 */
export const settle = async (): Promise<void> => {
  await vi.waitUntil(() => !navigating, { timeout: 5000, interval: 2 });
  let previous = '';
  for (let quiet = 0, round = 0; quiet < 3 && round < 60; round++) {
    await flushPromises();
    // 零延迟定时器实际至少等 1 毫秒，页面很小时前几轮可能还没等到它
    if (quiet === 1) await new Promise((resolve) => realTimeout(resolve, 1));
    if (navigating) return settle();
    const current = document.body.innerHTML;
    quiet = !backend.busy() && !animating() && current === previous ? quiet + 1 : 0;
    previous = current;
  }
  // 日期已固定；Vue 会忽略与事件绑定同一时刻的点击，用户总是稍后才操作
  vi.setSystemTime(Date.now() + 1);
};

/**
 * 全屏加载提示已关闭。请求瞬间返回时提示还没有播放动画就被关闭，
 * Element Plus 在 400 毫秒后才移除它，因此需要等待；一直没有关闭时失败。
 */
export const loadingClosed = () =>
  vi.waitFor(
    () => {
      if (document.querySelector('.el-loading-mask')) throw new Error('加载提示没有关闭');
    },
    { timeout: 2000, interval: 10 }
  );

const waitFor = <T>(find: () => T) => vi.waitFor(find, { timeout: 1500, interval: 10 });
const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
/** 两个汉字的按钮会在中间加空格，比较时忽略。 */
const compact = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, '');

const visible = (element: Element) => {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if ((node as HTMLElement).style?.display === 'none' || node.getAttribute('aria-hidden') === 'true') return false;
  }
  return element.isConnected;
};

interface Instance {
  type: { name?: string };
  props: Record<string, unknown>;
  parent: Instance | null;
}

/** 按钮对用户显示的名称：文字，或只有图标时鼠标悬停的提示。 */
const nameOf = (button: Element) => {
  const text = button.getAttribute('aria-label') || button.textContent;
  if (compact(text)) return compact(text);
  let instance = (button as Element & { __vueParentComponent?: Instance }).__vueParentComponent ?? null;
  for (; instance; instance = instance.parent) {
    if (instance.type.name === 'ElTooltip') return compact(String(instance.props.content ?? ''));
    if (instance.type.name === 'ElTable') break;
  }
  return '';
};

const BUTTONS = 'button, [role="button"], a.el-link, [role="menuitem"], a[href]';

/** 按钮或它所在元素上 v-hasPermi 的权限标识。 */
const guardOf = (element: Element | null): string[] | undefined => {
  for (let node = element; node; node = node.parentElement) {
    const { dirs } = (node as Element & { __vnode?: VNode }).__vnode ?? {};
    const guard = dirs?.find(({ dir }) => dir === hasPermi);
    if (guard) return guard.value;
  }
  return undefined;
};

const press = async (element: Element) => {
  const guard = guardOf(element);
  if (guard) backend.guardedBy(guard);
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  await settle();
};

const type = async (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  if (input.disabled || input.readOnly) throw new Error(`输入框不可编辑：${input.placeholder}`);
  input.focus();
  // 浏览器不允许输入超过 maxlength 的内容，jsdom 不会拦截
  input.value = input.maxLength >= 0 ? value.slice(0, input.maxLength) : value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
};

const POPUP = '.el-select__popper';

/** 当前展开的下拉框中的选项；树形下拉框先展开全部层级。 */
const popupOptions = async () => {
  for (;;) {
    const closed = [...document.querySelectorAll(`${POPUP} .el-tree-node__expand-icon:not(.is-leaf):not(.expanded)`)].filter(visible);
    if (!closed.length) break;
    for (const icon of closed) await press(icon);
  }
  const nodes = [...document.querySelectorAll(`${POPUP} .el-tree-node__content`)].filter(visible);
  return nodes.length ? nodes : [...document.querySelectorAll(`${POPUP} .el-select-dropdown__item`)].filter(visible);
};

const pickFromPopup = async (option: string) => {
  const items = await popupOptions();
  const item = items.find((element) => compact(element.textContent) === compact(option));
  if (!item) throw new Error(`下拉框没有“${option}”，可选：${items.map((element) => clean(element.textContent)).join('、')}`);
  if (item.matches('.is-disabled') || item.querySelector('.is-disabled')) throw new Error(`选项“${option}”不可选`);
  await press(item.querySelector('.el-select-dropdown__item') ?? item);
};

export class Field {
  constructor(private readonly item: Element) {}

  private find = <T extends Element>(selector: string) => this.item.querySelector<T>(selector);

  /** 在日期范围的两个输入框中依次输入文字并按回车。 */
  async typeRange(...dates: string[]) {
    const inputs = this.item.querySelectorAll<HTMLInputElement>('.el-range-input');
    for (const [index, date] of dates.entries()) {
      inputs[index].focus();
      await type(inputs[index], date);
    }
    inputs[dates.length - 1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    await settle();
  }

  async fill(value: string | number | boolean | string[]) {
    if (this.find('.el-date-editor--daterange, .el-date-editor--datetimerange')) {
      this.find<HTMLInputElement>('input')!.focus();
      await settle();
      // 在日历左侧面板翻到对应月份，依次点击起止两天
      const panel = [...document.querySelectorAll('.el-date-range-picker')].filter(visible).at(-1)!;
      for (const date of value as string[]) {
        const shown = () => new Date(`${clean(panel.querySelector('.is-left .el-date-range-picker__header')!.textContent)} 1`);
        const wanted = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1);
        while (shown().getTime() !== wanted.getTime()) await press(panel.querySelector(shown() > wanted ? '.arrow-left' : '.arrow-right')!);
        const days = [...panel.querySelectorAll('.is-left td.available')];
        await press(days.find((day) => clean(day.textContent) === String(Number(date.slice(-2))))!);
      }
    } else if (this.find('.ql-editor')) {
      this.find('.ql-editor')!.innerHTML = String(value);
      await settle();
    } else if (this.find('.el-select')) {
      const multiple = Array.isArray(value);
      for (const option of multiple ? value : [value]) {
        await this.openOptions();
        await pickFromPopup(String(option));
      }
      if (multiple) await this.closeOptions();
    } else if (this.find('.el-switch')) {
      if (this.value() !== value) await press(this.find('.el-switch')!);
    } else if (this.find('.el-radio, .el-radio-button, .el-checkbox')) {
      const choices = [...this.item.querySelectorAll('.el-radio, .el-radio-button, .el-checkbox')];
      const choice = choices.find((element) => compact(element.textContent) === compact(String(value)));
      if (!choice) throw new Error(`没有选项“${value}”，可选：${choices.map((element) => clean(element.textContent)).join('、')}`);
      await press(choice.querySelector('input')!);
    } else {
      await type(this.find<HTMLInputElement>('input, textarea')!, String(value));
    }
  }

  private openOptions = async () => {
    if (!(await popupOptions()).length) await press(this.find('.el-select__wrapper')!);
  };

  private closeOptions = () => press(this.find('.el-select__wrapper')!);

  /** 下拉框、单选和多选中可以看到的选项。 */
  async options(): Promise<string[]> {
    if (!this.find('.el-select')) {
      return [...this.item.querySelectorAll('.el-radio, .el-radio-button, .el-checkbox')].map((element) => clean(element.textContent));
    }
    await this.openOptions();
    const names = (await popupOptions()).map((element) => clean(element.textContent));
    await this.closeOptions();
    return names;
  }

  /** 清空可清除的选择框或输入框。 */
  async clear() {
    this.find('.el-select, .el-input')!.dispatchEvent(new MouseEvent('mouseenter'));
    await settle();
    const icon = this.find('.el-select__clear, .el-input__clear');
    if (!icon) throw new Error('没有清空按钮');
    icon.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await press(icon);
  }

  async enter() {
    this.find('input')!.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
    await settle();
  }

  /** 离开输入框，触发 blur 校验。 */
  async leave() {
    const input = this.find<HTMLInputElement>('input, textarea')!;
    input.focus();
    input.blur();
    await settle();
  }

  /** 用户看到的当前值：输入内容、选中项的文字或开关状态。 */
  value(): string | boolean | string[] {
    if (this.find('.ql-editor')) return clean(this.find('.ql-editor')!.textContent);
    const selected = [...this.item.querySelectorAll('.el-select__selected-item:not(.el-select__input-wrapper):not(.is-transparent)')];
    if (this.find('.el-select')) {
      const tags = [...this.item.querySelectorAll('.el-select__tags-text')].map((element) => clean(element.textContent));
      return tags.length ? tags : clean(selected.at(-1)?.textContent);
    }
    if (this.find('.el-switch')) return this.find('.el-switch')!.classList.contains('is-checked');
    const checked = [...this.item.querySelectorAll('.el-radio.is-checked, .el-radio-button.is-active, .el-checkbox.is-checked')];
    if (this.find('.el-radio, .el-radio-button, .el-checkbox')) return checked.map((element) => clean(element.textContent)).join('、');
    const inputs = [...this.item.querySelectorAll<HTMLInputElement>('input, textarea')].map((input) => input.value);
    return inputs.length > 1 ? inputs : inputs[0];
  }

  get disabled() {
    const control = this.find<HTMLInputElement>('input, textarea, button');
    return Boolean(control?.disabled || this.find('.is-disabled'));
  }

  get limit() {
    return this.find<HTMLInputElement>('input, textarea')!.maxLength;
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

  buttons = () =>
    [...this.element.querySelectorAll(BUTTONS)]
      .filter((element) => visible(element) && !element.matches('.el-table__expand-icon'))
      .map(nameOf)
      .filter(Boolean);

  async click(name: string) {
    const button = [...this.element.querySelectorAll(BUTTONS)].filter(visible).find((element) => nameOf(element) === compact(name));
    if (!button) throw new Error(`这一行没有“${name}”，现有：${this.buttons().join('、')}`);
    if ((button as HTMLButtonElement).disabled) throw new Error(`“${name}”不可点击`);
    await press(button);
  }

  isDisabled = (name: string) =>
    ([...this.element.querySelectorAll(BUTTONS)].find((element) => nameOf(element) === compact(name)) as HTMLButtonElement).disabled;

  select = () => press(this.element.querySelector('.el-checkbox input')!);

  isOn = (header: string) => this.cellElement(header).querySelector('.el-switch')!.classList.contains('is-checked');

  toggle = (header: string) => press(this.cellElement(header).querySelector('.el-switch')!);

  /** 表格单元格中的输入控件。 */
  field = (header: string) => new Field(this.cellElement(header));

  press = () => press(this.element);

  expand = () => press(this.element.querySelector('.el-table__expand-icon')!);
}

/** 用户看到的界面：全部按名称查找并操作，不读取组件内部状态。 */
export class Screen {
  constructor(private readonly root: () => Element) {}

  private all = (selector: string) => [...this.root().querySelectorAll(selector)].filter(visible);

  text = () => clean(this.root().textContent);

  find = (selector: string) => this.all(selector)[0];

  findAll = (selector: string) => this.all(selector);

  /** 当前可见按钮的名称；不含表格行内的按钮。 */
  buttons = () =>
    this.all(BUTTONS)
      .filter(
        (element) =>
          !element.closest('.el-table__header, .el-table__row, .el-dialog, .el-message-box, .el-pagination, .el-input, .el-select') ||
          element.closest('.el-dialog') === this.root()
      )
      .map(nameOf)
      .filter(Boolean);

  private button(name: string) {
    const found = this.all(BUTTONS).filter((element) => nameOf(element) === compact(name) && !element.closest('.el-table__row'));
    return found.find((element) => element.closest('.el-dialog') === this.root().closest('.el-dialog')) ?? found[0];
  }

  has = (name: string) => Boolean(this.button(name));

  isDisabled(name: string) {
    const button = this.button(name);
    if (!button) throw new Error(`没有“${name}”按钮`);
    return (button as HTMLButtonElement).disabled || button.classList.contains('is-disabled');
  }

  async click(name: string) {
    const button = await waitFor(() => {
      const found = this.button(name);
      if (!found) throw new Error(`没有“${name}”按钮，现有：${this.buttons().join('、')}`);
      return found;
    });
    if (this.isDisabled(name)) throw new Error(`“${name}”不可点击`);
    await press(button);
  }

  /** 打开下拉菜单并选择一项；菜单可能在悬停或点击时展开。 */
  async chooseFrom(menu: string, item: string) {
    await this.hover(menu);
    await this.click(menu);
    await new Screen(() => document.body).click(item);
  }

  /** 点击没有名称的元素，例如图片。 */
  press = (selector: string) => press(this.find(selector));

  /** 点击独立的复选框。 */
  async check(name: string) {
    const box = this.all('.el-checkbox').find((element) => compact(element.textContent) === compact(name));
    if (!box) throw new Error(`没有“${name}”复选框`);
    await press(box.querySelector('input')!);
  }

  async hover(name: string) {
    const button = this.button(name)!;
    for (const event of ['mouseenter', 'mouseover']) button.dispatchEvent(new MouseEvent(event, { bubbles: true }));
    await settle();
  }

  labels = () => this.all('.el-form-item__label').map((element) => clean(element.textContent));

  field(label: string) {
    const items = this.all('.el-form-item');
    const item = items.find(
      (element) =>
        clean(element.querySelector('.el-form-item__label')?.textContent) === label ||
        (!element.querySelector('.el-form-item__label') && element.querySelector(`[placeholder="${label}"]`))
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
    return waitFor(() => {
      const items = this.all('.el-form-item.is-error');
      const shown = items.map((item) => [
        clean(item.querySelector('.el-form-item__label')?.textContent) || item.querySelector('input')?.placeholder,
        clean(item.querySelector('.el-form-item__error')?.textContent)
      ]);
      if (shown.some(([, message]) => !message)) throw new Error('校验提示尚未显示');
      return Object.fromEntries(shown);
    });
  }

  /** 最上层的对话框或抽屉。 */
  dialog() {
    const dialog = [...document.querySelectorAll('.el-dialog, .el-drawer')].filter(visible).at(-1);
    if (!dialog) throw new Error('没有打开的对话框');
    return new Screen(() => dialog);
  }

  hasDialog = () => [...document.querySelectorAll('.el-dialog, .el-drawer')].some(visible);

  /** 等待加载遮罩消失；遮罩一直不消失时失败。 */
  loaded = () =>
    waitFor(() => {
      if (this.find('.el-loading-mask')) throw new Error('页面一直显示加载中');
    });

  get title() {
    return clean(this.root().querySelector('.el-dialog__title, .el-drawer__title, .el-drawer__header')?.textContent);
  }

  private tableElement = (index: number) => {
    const table = this.all('.el-table')[index];
    if (!table) throw new Error('没有表格');
    return table;
  };

  headers = (table = 0) => [...this.tableElement(table).querySelectorAll('.el-table__header th')].map((element) => clean(element.textContent));

  rows(table = 0) {
    const headers = this.headers(table);
    return [...this.tableElement(table).querySelectorAll('.el-table__body tr.el-table__row')].filter(visible).map((row) => new Row(row, headers));
  }

  /** 含有指定文字的行。 */
  row(text: string, table = 0) {
    const row = this.rows(table).find((item) => Object.values(item.values()).includes(text));
    if (!row) throw new Error(`没有“${text}”这一行`);
    return row;
  }

  /** 点击分页：页码或每页条数。 */
  async goToPage(number: number) {
    await press(this.all('.el-pagination .el-pager li').find((element) => clean(element.textContent) === String(number))!);
  }

  /** 修改每页条数。 */
  async pageSize(size: number) {
    await press(this.find('.el-pagination .el-select__wrapper')!);
    await pickFromPopup(`${size}/page`);
  }

  /** 点击对话框右上角的关闭按钮。 */
  close = () => press(this.root().querySelector('.el-dialog__headerbtn, .el-drawer__close-btn')!);

  /** 点击树节点。 */
  async pickNode(label: string) {
    await press(this.all('.el-tree-node__content').find((element) => clean(element.textContent) === label)!);
  }

  nodes = () => this.all('.el-tree-node__content').map((element) => clean(element.textContent));

  async tab(name: string) {
    await press(this.all('.el-tabs__item').find((element) => clean(element.textContent) === name)!);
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
    await press([...this.tableElement(0).querySelectorAll('.el-table__header th')].find((element) => clean(element.textContent) === header)!);
  }

  /** 在没有标签的输入框中输入。 */
  async input(placeholder: string, value: string) {
    await type(this.find(`[placeholder="${placeholder}"]`) as HTMLInputElement, value);
  }
}

/** 顶部提示，最新的在最后。 */
export const messages = () =>
  [...document.querySelectorAll('.el-message__content, .el-notification__title')].map((element) => clean(element.textContent));

/** 确认框的内容；没有弹出时返回空。 */
export const confirmation = () =>
  clean([...document.querySelectorAll('.el-message-box')].filter(visible).at(-1)?.querySelector('.el-message-box__message')?.textContent);

const answerBox = async (button: string) => {
  const box = [...document.querySelectorAll('.el-message-box')].filter(visible).at(-1);
  if (!box) throw new Error('没有弹出确认框');
  await press(box.querySelector(`.el-message-box__btns ${button}`)!);
};

/** 点击确认框右上角的关闭按钮。 */
export const dismissBox = async () => press([...document.querySelectorAll('.el-message-box__headerbtn')].filter(visible).at(-1)!);

export const confirm = () => answerBox('.el-button--primary');
export const dismiss = () => answerBox('.el-button:not(.el-button--primary)');
export const promptWith = async (value: string) => {
  await type([...document.querySelectorAll<HTMLInputElement>('.el-message-box__input input')].filter(visible).at(-1)!, value);
};
