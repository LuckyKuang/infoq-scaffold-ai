<template>
  <inner-link
    v-for="(item, index) in tagsViewStore.iframeViews"
    v-show="route.path === item.path"
    :key="item.path"
    :iframe-id="'iframe' + index"
    :src="iframeUrl(item.meta.link!, item.query)"
  ></inner-link>
</template>

<script setup lang="ts">
import InnerLink from '../InnerLink/index.vue';
import { LocationQuery } from 'vue-router';

import { useTagsViewStore } from '@/store/modules/tagsView';

const route = useRoute();
const tagsViewStore = useTagsViewStore();

/** 把菜单的路由参数附加到网页地址 */
const iframeUrl = (url: string, query: LocationQuery) => {
  const params = new URLSearchParams(query as Record<string, string>).toString();
  if (!params) return url;
  return url + (url.includes('?') ? '&' : '?') + params;
};
</script>
