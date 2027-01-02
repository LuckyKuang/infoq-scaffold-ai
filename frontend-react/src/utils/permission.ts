import { useUserStore } from '@/store/modules/user';

/** 拥有其中任意一个权限；没有列出权限时视为不允许。 */
export const checkPermi = (value: string[]) =>
  value.length > 0 && useUserStore.getState().permissions.some((permission) => permission === '*:*:*' || value.includes(permission));

/** 拥有其中任意一个角色；没有列出角色时视为不允许。 */
export const checkRole = (value: string[]) =>
  value.length > 0 && useUserStore.getState().roles.some((role) => role === 'superadmin' || value.includes(role));

const auth = {
  hasPermiOr: (permis: string[]) => checkPermi(permis),
  hasRoleOr: (roles: string[]) => checkRole(roles)
};

export default auth;
