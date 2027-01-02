import { beforeEach, describe, expect, it } from 'vitest';
import cache from '@/utils/cache';

describe('utils/cache', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it.each(['session', 'local'] as const)('keeps JSON values in %s storage only', (area) => {
    const [own, other] = area === 'session' ? [sessionStorage, localStorage] : [localStorage, sessionStorage];
    expect(cache[area].getJSON('key')).toBeNull();

    cache[area].setJSON('key', { a: [1] });
    expect(cache[area].getJSON('key')).toEqual({ a: [1] });
    expect(other.getItem('key')).toBeNull();

    own.setItem('key', '{broken');
    expect(cache[area].getJSON('key')).toBeNull();

    cache[area].remove('key');
    expect(own.getItem('key')).toBeNull();
  });
});
