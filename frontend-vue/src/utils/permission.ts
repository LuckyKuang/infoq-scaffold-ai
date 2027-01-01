import { useUserStore } from '@/store/modules/user';

/**
 * 字符权限校验
 * @param {Array} value 校验值
 * @returns {Boolean}
 */
export const checkPermi = (value: string[]): boolean => {
  if (Array.isArray(value) && value.length > 0) {
    const permissions = useUserStore().permissions;
    const permissionDatas = value;
    const all_permission = '*:*:*';

    const hasPermission = permissions.some((permission) => {
      return all_permission === permission || permissionDatas.includes(permission);
    });

    if (!hasPermission) {
      return false;
    }
    return true;
  } else {
    console.error(`need roles! Like checkPermi="['system:user:add','system:user:edit']"`);
    return false;
  }
};

/** 超级管理员拥有全部角色；后端的角色标识是 superadmin，admin 为历史标识。 */
export const isSuperAdmin = (role: string): boolean => role === 'superadmin' || role === 'admin';

/**
 * 角色权限校验
 * @param {Array} value 校验值
 * @returns {Boolean}
 */
export const checkRole = (value: string[]): boolean => {
  if (Array.isArray(value) && value.length > 0) {
    const roles = useUserStore().roles;
    const permissionRoles = value;
    const hasRole = roles.some((role) => {
      return isSuperAdmin(role) || permissionRoles.includes(role);
    });

    if (!hasRole) {
      return false;
    }
    return true;
  } else {
    console.error(`need roles! Like checkRole="['admin','editor']"`);
    return false;
  }
};
