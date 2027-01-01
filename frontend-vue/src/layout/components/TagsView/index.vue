<template>
  <div id="tags-view-container" class="tags-view-container">
    <scroll-pane ref="scrollPaneRef" class="tags-view-wrapper" @scroll="closeMenu">
      <router-link
        v-for="tag in visitedViews"
        :key="tag.path"
        :data-path="tag.path"
        :class="{ 'active': isActive(tag), 'has-icon': tagsIcon }"
        :to="{ path: tag.path, query: tag.query }"
        class="tags-view-item"
        :style="activeStyle(tag)"
        @click.middle="!tag.meta.affix && closeTag(tag)"
        @contextmenu.prevent="openMenu(tag, $event)"
      >
        <svg-icon v-if="tagsIcon && tag.meta.icon && tag.meta.icon !== '#'" :icon-class="tag.meta.icon" />
        <span class="tags-view-item-title">{{ tag.title }}</span>
        <span v-if="!tag.meta.affix" @click.prevent.stop="closeTag(tag)">
          <close class="el-icon-close" style="width: 1em; height: 1em; vertical-align: middle" />
        </span>
      </router-link>
    </scroll-pane>
    <ul v-if="selectedTag" :style="{ left: left + 'px', top: top + 'px' }" class="contextmenu">
      <li @click="proxy.$tab.refreshPage(selectedTag)"><refresh-right style="width: 1em; height: 1em" /> 刷新页面</li>
      <li v-if="!selectedTag.meta.affix" @click="closeTag(selectedTag)"><close style="width: 1em; height: 1em" /> 关闭当前</li>
      <li @click="closeOthersTags(selectedTag)"><circle-close style="width: 1em; height: 1em" /> 关闭其他</li>
      <li v-if="closable.left" @click="proxy.$tab.closeLeftPage(selectedTag)"><back style="width: 1em; height: 1em" /> 关闭左侧</li>
      <li v-if="closable.right" @click="proxy.$tab.closeRightPage(selectedTag)"><right style="width: 1em; height: 1em" /> 关闭右侧</li>
      <li @click="proxy.$tab.closeAllPage()"><circle-close style="width: 1em; height: 1em" /> 全部关闭</li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import ScrollPane from './ScrollPane.vue';
import { useSettingsStore } from '@/store/modules/settings';
import { useTagsViewStore } from '@/store/modules/tagsView';
import { RouteLocationNormalized } from 'vue-router';

const top = ref(0);
const left = ref(0);
/** 正在显示右键菜单的标签页 */
const selectedTag = shallowRef<RouteLocationNormalized>();
const scrollPaneRef = ref<InstanceType<typeof ScrollPane>>();

const { proxy } = getCurrentInstance() as ComponentInternalInstance;
const route = useRoute();
const router = useRouter();
const tagsViewStore = useTagsViewStore();
const settingsStore = useSettingsStore();

const visitedViews = computed(() => tagsViewStore.getVisitedViews());
const tagsIcon = computed(() => settingsStore.tagsIcon);

const isActive = (tag: RouteLocationNormalized) => tag.path === route.path;
const activeStyle = (tag: RouteLocationNormalized) => {
  if (!isActive(tag)) return {};
  return {
    'background-color': 'var(--tags-view-active-bg)',
    'border-color': 'var(--tags-view-active-border-color)'
  };
};

/** 选中的标签页两侧是否有可以关闭的标签页 */
const closable = computed(() => {
  const index = visitedViews.value.findIndex((tag) => tag.path === selectedTag.value?.path);
  const any = (tags: RouteLocationNormalized[]) => tags.some((tag) => !tag.meta.affix);
  return { left: any(visitedViews.value.slice(0, index)), right: any(visitedViews.value.slice(index + 1)) };
});

/** 固定的标签页始终显示 */
const initTags = () => {
  for (const { path, name, meta } of router.getRoutes()) {
    if (meta.affix)
      tagsViewStore.addVisitedView({ path, name, meta, fullPath: path, hash: '', query: {}, params: {}, matched: [], redirectedFrom: undefined });
  }
};
const addTags = () => {
  if (route.query.title) {
    route.meta.title = route.query.title as string;
  }
  if (route.name) {
    tagsViewStore.addView(route);
  }
};
const moveToCurrentTag = async () => {
  await nextTick();
  const tag = visitedViews.value.find(isActive);
  if (!tag) return;
  scrollPaneRef.value?.moveToTarget(tag.path);
  // 同一页面的查询参数变化后，标签页指向最新的地址
  if (tag.fullPath !== route.fullPath) {
    tagsViewStore.updateVisitedView(route);
  }
};

const closeTag = (tag: RouteLocationNormalized) => proxy.$tab.closePage(tag);
const closeOthersTags = async (tag: RouteLocationNormalized) => {
  // 右键点击的是其他标签页时，先转到该标签页
  await router.push(tag.fullPath);
  await proxy.$tab.closeOtherPage(tag);
};

const MENU_WIDTH = 105;
const openMenu = (tag: RouteLocationNormalized, e: MouseEvent) => {
  const container = proxy.$el as HTMLElement;
  // 菜单不超出右边界
  left.value = Math.min(e.clientX - container.getBoundingClientRect().left + 15, container.offsetWidth - MENU_WIDTH);
  top.value = e.clientY;
  selectedTag.value = tag;
};
const closeMenu = () => {
  selectedTag.value = undefined;
};

watch(route, () => {
  addTags();
  moveToCurrentTag();
});

onMounted(() => {
  initTags();
  addTags();
  document.body.addEventListener('click', closeMenu);
});
onBeforeUnmount(() => {
  document.body.removeEventListener('click', closeMenu);
});
</script>

<style lang="scss" scoped>
.tags-view-container {
  height: var(--iq-tags-h);
  width: 100%;
  background-color: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  box-shadow:
    0 1px 3px 0 rgba(0, 0, 0, 0.12),
    0 0 3px 0 rgba(0, 0, 0, 0.04);
  .tags-view-wrapper {
    .tags-view-item {
      display: inline-block;
      position: relative;
      cursor: pointer;
      height: 24px;
      line-height: 23px;
      background-color: var(--el-bg-color);
      border: 1px solid var(--el-border-color-light);
      color: var(--iq-content-secondary);
      padding: 0 8px;
      font-size: 13px;
      margin-left: 5px;
      margin-top: 3px;
      border-radius: var(--iq-radius-control);
      &:hover {
        color: var(--iq-accent-text);
      }
      &:first-of-type {
        margin-left: 15px;
      }
      &:last-of-type {
        margin-right: 15px;
      }
      &.active {
        // 活动态只保留一处强调：左缘标记 + 字重，取消填充块与白点
        background-color: var(--iq-accent-soft);
        color: var(--iq-accent-text);
        font-weight: 600;
        border-color: var(--iq-accent-text);
        &::before {
          content: '';
          position: absolute;
          left: 0;
          top: 3px;
          bottom: 3px;
          width: 3px;
          border-radius: 2px;
          background: var(--iq-accent-solid);
        }
      }
    }
  }
  .tags-view-item.active.has-icon::before {
    content: none !important;
  }
  .tags-view-item-title {
    margin-left: 4px;
    margin-right: 3px;
  }
  .contextmenu {
    margin: 0;
    background: var(--el-bg-color);
    z-index: 3000;
    position: absolute;
    list-style-type: none;
    padding: 5px 0;
    border-radius: 4px;
    font-size: 12px;
    font-weight: 400;
    box-shadow: 2px 2px 3px 0 rgba(0, 0, 0, 0.3);
    li {
      margin: 0;
      padding: 7px 16px;
      cursor: pointer;
      &:hover {
        background: #eee;
      }
    }
  }
}
</style>

<style lang="scss">
//reset element css of el-icon-close
.tags-view-wrapper {
  .tags-view-item {
    .el-icon-close {
      width: 16px;
      height: 16px;
      vertical-align: 2px;
      border-radius: 50%;
      text-align: center;
      transition: all 0.3s cubic-bezier(0.645, 0.045, 0.355, 1);
      transform-origin: 100% 50%;
      &:before {
        transform: scale(0.6);
        display: inline-block;
        vertical-align: -3px;
      }
      &:hover {
        background-color: #b4bccc;
        color: #fff;
        width: 12px !important;
        height: 12px !important;
      }
    }
  }
}
</style>
