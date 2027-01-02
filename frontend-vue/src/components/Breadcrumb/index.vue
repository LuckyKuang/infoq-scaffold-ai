<template>
  <el-breadcrumb class="app-breadcrumb" separator="/">
    <transition-group name="breadcrumb">
      <el-breadcrumb-item v-for="(item, index) in levelList" :key="item.path">
        <span v-if="item.redirect === 'noRedirect' || index === levelList.length - 1" class="no-redirect">{{ item.meta?.title }}</span>
        <a v-else @click.prevent="router.push(item.path)">{{ item.meta?.title }}</a>
      </el-breadcrumb-item>
    </transition-group>
  </el-breadcrumb>
</template>

<script setup lang="ts">
import { RouteRecordRaw } from 'vue-router';
import { usePermissionStore } from '@/store/modules/permission';
import { getNormalPath } from '@/utils/scaffold';

const HOME = '/index';

const route = useRoute();
const router = useRouter();
const permissionStore = usePermissionStore();
const levelList = ref<RouteRecordRaw[]>([]);

/** 菜单中从顶层到目标页面的每一级，地址为完整地址。多级目录注册路由时已摊平，不能从当前路由得到。 */
const findTrail = (routes: RouteRecordRaw[], target: string | undefined, parent = ''): RouteRecordRaw[] => {
  for (const item of routes) {
    const path = item.path.startsWith('/') ? item.path : getNormalPath(`${parent}/${item.path}`);
    const trail = item.children ? findTrail(item.children, target, path) : [];
    if (trail.length || (!item.children && path === target)) return [{ ...item, path } as RouteRecordRaw, ...trail];
  }
  return [];
};

watchEffect(() => {
  // 刷新页面时会短暂经过重定向地址，不更新
  if (route.path.startsWith('/redirect/')) return;
  const trail = findTrail(permissionStore.getDefaultRoutes(), route.matched.at(-1)?.path);
  const levels = trail
    .filter((item) => item.meta?.title && item.meta.breadcrumb !== false)
    // 一级的内嵌网页外面有一层同名的布局，只显示一次
    .filter((item, index, all) => item.meta!.title !== all[index + 1]?.meta!.title);
  if (levels[0]?.path !== HOME) {
    levels.unshift({ path: HOME, meta: { title: '首页' } } as RouteRecordRaw);
  }
  levelList.value = levels;
});
</script>

<style lang="scss" scoped>
.app-breadcrumb.el-breadcrumb {
  display: inline-block;
  font-size: 14px;
  line-height: 50px;
  margin-left: 8px;

  .no-redirect {
    color: #97a8be;
    cursor: text;
  }
}
</style>
