import { beforeEach, describe, expect, it } from 'vitest';
import { useUserStore } from '@/store/modules/user';
import auth, { checkPermi, checkRole } from '@/utils/permission';

describe('utils/permission', () => {
  beforeEach(() => useUserStore.setState({ permissions: ['system:user:list'], roles: ['common'] }));

  it('allows any one of the listed permissions', () => {
    expect(checkPermi(['system:user:list'])).toBe(true);
    expect(auth.hasPermiOr(['system:user:add', 'system:user:list'])).toBe(true);
    expect(checkPermi(['system:user:add'])).toBe(false);
    // 不按前缀匹配
    expect(checkPermi(['system:user'])).toBe(false);
  });

  it('allows everything with the wildcard permission', () => {
    useUserStore.setState({ permissions: ['*:*:*'] });
    expect(checkPermi(['system:user:add'])).toBe(true);
  });

  it('allows any one of the listed roles, and every role for the super administrator', () => {
    expect(checkRole(['common'])).toBe(true);
    expect(auth.hasRoleOr(['audit', 'common'])).toBe(true);
    expect(checkRole(['audit'])).toBe(false);
    useUserStore.setState({ roles: ['superadmin'] });
    expect(checkRole(['audit'])).toBe(true);
  });

  it('denies an empty requirement even for the super administrator', () => {
    useUserStore.setState({ permissions: ['*:*:*'], roles: ['superadmin'] });
    expect(checkPermi([])).toBe(false);
    expect(checkRole([])).toBe(false);
  });
});
