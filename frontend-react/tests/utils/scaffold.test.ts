import { describe, expect, it, vi } from 'vitest';
import {
  blobValidate,
  getNormalPath,
  handleTree,
  mergeRecursive,
  parseStrEmpty,
  parseTime,
  selectDictLabel,
  selectDictLabels,
  sprintf,
  tansParams
} from '@/utils/scaffold';

describe('utils/scaffold safe recursive merge', () => {
  it('merges nested records, replaces arrays and retains assigned values', () => {
    const source = { keep: 1, nested: { old: true }, list: [1, 2] };
    const list = [{ safe: true }];
    const result = mergeRecursive(source, { nested: { added: true }, list });
    expect(result).toBe(source);
    expect(result).toEqual({ keep: 1, nested: { old: true, added: true }, list: [{ safe: true }] });
    expect(result.list).toBe(list);
  });

  it.each(['__proto__', 'constructor', 'prototype'])('rejects %s at the root, in unmatched nested data and inside arrays', (key) => {
    const unsafe = JSON.parse(`{"${key}":{"polluted":true}}`);
    const source = { stable: true };
    for (const target of [unsafe, { safe: { deeply: unsafe } }, { safe: [unsafe] }]) {
      expect(() => mergeRecursive(source, target)).toThrow(`Unsafe merge key: ${key}`);
      expect(source).toEqual({ stable: true });
    }
    expect(() => mergeRecursive({ nested: unsafe }, {})).toThrow(`Unsafe merge key: ${key}`);
    expect(Object.getPrototypeOf(source)).toBe(Object.prototype);
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
    expect(Object.hasOwn({}, 'polluted')).toBe(false);
  });

  it('rejects non-enumerable dangerous keys before merging', () => {
    const hidden = Object.defineProperty({}, 'constructor', { value: {} });
    expect(() => mergeRecursive({}, { hidden })).toThrow('Unsafe merge key: constructor');
  });

  it('copies only own incoming values and never reads or mutates inherited source data', () => {
    const inherited = { nested: { parentOnly: true } };
    const source = Object.create(inherited) as Record<string, unknown>;
    const target = Object.assign(Object.create({ ignored: true }), { nested: { childOnly: true } });
    mergeRecursive(source, target);
    expect(Object.keys(source)).toEqual(['nested']);
    expect(source.nested).toEqual({ childOnly: true });
    expect(inherited.nested).toEqual({ parentOnly: true });
    expect(Object.getPrototypeOf(source)).toBe(inherited);
    const read = vi.fn(() => {
      throw new Error('inherited getter must not run');
    });
    const write = vi.fn();
    const prototype = Object.defineProperty({}, 'field', { get: read, set: write });
    const destination = Object.create(prototype);
    mergeRecursive(destination, { field: 'own' });
    expect(destination.field).toBe('own');
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('propagates property access failures without returning partial success', () => {
    const error = new Error('input getter failed');
    const incoming = Object.defineProperty({}, 'field', {
      enumerable: true,
      get: () => {
        throw error;
      }
    });
    const source = { stable: true };
    expect(() => mergeRecursive(source, { earlier: true, nested: incoming })).toThrow(error);
    expect(source).toEqual({ stable: true });
    expect(() => mergeRecursive(incoming, { field: true })).toThrow(error);
  });
});

describe('utils/scaffold formatting', () => {
  it('formats time from different inputs', () => {
    expect(parseTime(undefined)).toBeNull();
    const seconds = new Date(2024, 0, 2, 3, 4, 5).getTime() / 1000;
    // 秒、毫秒和数字文字都可以
    for (const time of [seconds, String(seconds), seconds * 1000]) expect(parseTime(time)).toBe('2024-01-02 03:04:05');
    expect(parseTime('2024-01-02T00:00:00.000')).toBe('2024-01-02 00:00:00');
    expect(parseTime(new Date('2024-01-07T00:00:00'), '{a}')).toBe('日');
    expect(parseTime('2024-01-01 12:00:01', '{y}/{m}/{d} {h}:{i}:{s}')).toBe('2024/01/01 12:00:01');
  });

  it('maps dictionary labels', () => {
    const datas = [
      { value: '1', label: '启用' },
      { value: '0', label: '禁用' }
    ];
    expect(selectDictLabel(datas, '1')).toBe('启用');
    expect(selectDictLabel(datas, '9')).toBe('9');
    expect(selectDictLabel(datas, undefined)).toBe('');

    expect(selectDictLabels(datas, '1,0', ',')).toBe('启用,禁用');
    expect(selectDictLabels(datas, ['1', '9'], ',')).toBe('启用,9');
    expect(selectDictLabels(datas, '', ',')).toBe('');
    expect(selectDictLabels(datas, undefined)).toBe('');
    expect(selectDictLabels(datas, '1,0')).toBe('启用,禁用');
    expect(selectDictLabels(datas, '1;0', ';')).toBe('启用;禁用');
    expect(selectDictLabel({ a: datas[0], b: datas[1] }, 0)).toBe('禁用');
  });

  it('formats strings and empty values', () => {
    expect(sprintf('hello %s', 'world')).toBe('hello world');
    expect(sprintf('hello %s %s', 'world')).toBe('');
    expect(sprintf(123 as unknown as string, 'world')).toBe('');
    expect(parseStrEmpty(undefined)).toBe('');
    expect(parseStrEmpty('null')).toBe('');
    expect(parseStrEmpty('value')).toBe('value');
  });

  it('builds tree data and drops empty children', () => {
    const tree = handleTree<{ id: number; parentId: number; children?: { id: number }[] }>([
      { id: 1, parentId: 0 },
      { id: 2, parentId: 1, children: [] }
    ]);
    expect(tree).toEqual([{ id: 1, parentId: 0, children: [{ id: 2, parentId: 1 }] }]);

    // 自定义字段；上级不在列表中的显示在最上级
    const custom = handleTree(
      [
        { key: 'a', up: 'missing', nodes: [null] },
        { key: 'b', up: 'a' },
        { key: 'c', up: 'c' }
      ],
      'key',
      'up',
      'nodes'
    );
    expect(custom).toEqual([
      { key: 'a', up: 'missing', nodes: [{ key: 'b', up: 'a' }] },
      { key: 'c', up: 'c' }
    ]);
    expect(handleTree(undefined as never)).toEqual([]);
  });

  it('transforms params and normal paths', () => {
    expect(tansParams({ a: 1, b: '', c: { x: '1', y: '' } })).toBe('a=1&c%5Bx%5D=1&');
    expect(getNormalPath('//system/user/')).toBe('/system/user');
    expect(getNormalPath('/system/user')).toBe('/system/user');
    expect(getNormalPath('')).toBe('');
  });

  it('recognizes a JSON answer in place of a file', () => {
    expect(blobValidate({ type: 'application/octet-stream' })).toBe(true);
    expect(blobValidate({ type: 'application/json' })).toBe(false);
    for (const data of [undefined, null, 'text', {}]) expect(blobValidate(data)).toBe(true);
  });
});
