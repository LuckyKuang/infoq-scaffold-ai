import { describe, expect, it } from 'vitest';
import {
  isArray,
  isExternal,
  isHttp,
  isPathMatch,
  isString,
  validAlphabets,
  validEmail,
  validLowerCase,
  validUpperCase,
  validURL,
  validUsername
} from '@/utils/validate';

describe('utils/validate path globs', () => {
  it('matches only the documented single-segment and recursive wildcards', () => {
    expect(isPathMatch('/register*', '/register')).toBe(true);
    expect(isPathMatch('/register*', '/register/step-1')).toBe(false);
    expect(isPathMatch('/register/*', '/register/step-1')).toBe(true);
    expect(isPathMatch('/a/**', '/a/b/c')).toBe(true);
    expect(isPathMatch('/a/*', '/a/b/c')).toBe(false);
    expect(isPathMatch('/a/**/file.*', '/a/b/c/file.txt')).toBe(true);
  });

  it.each(['.', '+', '?', '^', '$', '|', '(', ')', '[', ']', '{', '}', '\\', '__DOUBLE_STAR__'])(
    'treats the non-wildcard character or old placeholder %j as literal input',
    (literal) => {
      expect(isPathMatch(`/a/${literal}`, `/a/${literal}`)).toBe(true);
      expect(isPathMatch(`/a/${literal}`, '/a/anything')).toBe(false);
      expect(isPathMatch(`/a/${literal}*`, `/a/${literal}tail`)).toBe(true);
      expect(isPathMatch(`/a/${literal}*`, '/a/anything')).toBe(false);
    }
  );

  it('does not interpret injected expressions or malformed regex text', () => {
    expect(isPathMatch('/a/(public|admin)', '/a/admin')).toBe(false);
    expect(isPathMatch('/a/file.txt', '/a/fileXtxt')).toBe(false);
    expect(isPathMatch('/a/[', '/a/[')).toBe(true);
    expect(isPathMatch('/a/\\d+$', '/a/123')).toBe(false);
    expect(isPathMatch('/a/__DOUBLE_STAR__', '/a/b/c')).toBe(false);
  });
});

describe('utils/validate formats', () => {
  it.each([
    [isHttp, ['http://a.cn', 'https://a.cn'], ['ftp://a.cn', '/http']],
    [isExternal, ['https://a.cn', 'mailto:a@b.cn', 'tel:110'], ['/system/user', 'httpx']],
    [validUsername, ['admin', ' editor '], ['tom', '']],
    [validURL, ['https://a.com/b', 'http://127.0.0.1:8080/a'], ['a.com', 'https://a']],
    [validLowerCase, ['abc'], ['aBc', 'a1', '']],
    [validUpperCase, ['ABC'], ['AbC', 'A1', '']],
    [validAlphabets, ['aBc'], ['a1', '']],
    [validEmail, ['a.b@c.cn', 'a@[127.0.0.1]'], ['a@b', 'a b@c.cn', '@c.cn']],
    [isString, ['', new String('a')], [1, null]],
    [isArray, [[], ['a']], ['a', null]]
  ] as [(value: never) => boolean, unknown[], unknown[]][])('%o accepts and rejects the expected values', (check, accepted, rejected) => {
    expect(accepted.filter((value) => !check(value as never))).toEqual([]);
    expect(rejected.filter((value) => check(value as never))).toEqual([]);
  });
});
