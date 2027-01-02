<template>
  <div v-if="!item.hidden">
    <template v-if="single">
      <app-link v-if="single.meta" :to="linkTo(single.path, single.query)">
        <el-menu-item :index="resolvePath(single.path)" :class="{ 'submenu-title-noDropdown': !isNest }">
          <svg-icon :icon-class="single.meta.icon || item.meta?.icon" />
          <template #title>
            <span class="menu-title" :title="hasTitle(single.meta.title)">{{ single.meta.title }}</span>
          </template>
        </el-menu-item>
      </app-link>
    </template>

    <el-sub-menu v-else :index="resolvePath(item.path)" teleported>
      <template v-if="item.meta" #title>
        <svg-icon :icon-class="item.meta.icon" />
        <span class="menu-title" :title="hasTitle(item.meta.title)">{{ item.meta.title }}</span>
      </template>

      <sidebar-item
        v-for="(child, index) in item.children"
        :key="child.path + index"
        :is-nest="true"
        :item="child"
        :base-path="resolvePath(child.path)"
        class="nest-menu"
      />
    </el-sub-menu>
  </div>
</template>

<script setup lang="ts">
import { isExternal } from '@/utils/validate';
import AppLink from './Link.vue';
import { getNormalPath, parseMenuQuery } from '@/utils/scaffold';
import { RouteRecordRaw } from 'vue-router';

const props = defineProps({
  item: {
    type: Object as PropType<RouteRecordRaw>,
    required: true
  },
  isNest: {
    type: Boolean,
    default: false
  },
  basePath: {
    type: String,
    default: ''
  }
});

/** 不需要展开的菜单：没有可见的下级时是它自己，只有一个可见页面时是该页面。 */
const single = computed<RouteRecordRaw | undefined>(() => {
  const { item } = props;
  if (item.alwaysShow) return undefined;
  const visible = (item.children ?? []).filter((child) => !child.hidden);
  if (visible.length === 0) return { ...item, path: '' };
  return visible.length === 1 && !visible[0].children ? visible[0] : undefined;
});

const resolvePath = (routePath: string) => {
  if (isExternal(routePath)) {
    return routePath;
  }
  if (isExternal(props.basePath)) {
    return props.basePath;
  }
  return getNormalPath(props.basePath + '/' + routePath);
};

/** 菜单链接，带上配置的路由参数；外部网址不带 */
const linkTo = (routePath: string, routeQuery?: string) => {
  const path = resolvePath(routePath);
  return routeQuery && !isExternal(path) ? { path, query: parseMenuQuery(routeQuery) } : path;
};

/** 文字较长时鼠标悬停显示完整标题 */
const hasTitle = (title = ''): string => (title.length > 5 ? title : '');
</script>
