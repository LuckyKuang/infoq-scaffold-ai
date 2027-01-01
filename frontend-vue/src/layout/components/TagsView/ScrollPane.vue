<template>
  <el-scrollbar ref="scrollContainerRef" :vertical="false" class="scroll-container" @scroll="emits('scroll')" @wheel.prevent="handleScroll">
    <slot />
  </el-scrollbar>
</template>

<script setup lang="ts">
const TAG_SPACING = 4;

const scrollContainerRef = ref<ElScrollbarInstance>();
const scrollWrapper = computed(() => scrollContainerRef.value!.wrapRef!);

const emits = defineEmits(['scroll']);

const handleScroll = (e: WheelEvent) => {
  const wheelEvent = e as WheelEvent & { wheelDelta?: number };
  const eventDelta = wheelEvent.wheelDelta || -wheelEvent.deltaY * 40;
  scrollWrapper.value.scrollLeft += eventDelta / 4;
};

/** 滚动到指定标签页，并露出它两侧相邻的标签页。 */
const moveToTarget = (path: string) => {
  const wrapper = scrollWrapper.value;
  const width = wrapper.offsetWidth;
  const tags = [...wrapper.querySelectorAll<HTMLElement>('.tags-view-item')];
  const current = tags.findIndex((tag) => tag.dataset.path === path);
  if (current === 0) {
    wrapper.scrollLeft = 0;
  } else if (current === tags.length - 1) {
    wrapper.scrollLeft = wrapper.scrollWidth - width;
  } else {
    const start = tags[current - 1].offsetLeft - TAG_SPACING;
    const end = tags[current + 1].offsetLeft + tags[current + 1].offsetWidth + TAG_SPACING;
    if (end > wrapper.scrollLeft + width) {
      wrapper.scrollLeft = end - width;
    } else if (start < wrapper.scrollLeft) {
      wrapper.scrollLeft = start;
    }
  }
};

defineExpose({
  moveToTarget
});
</script>

<style lang="scss" scoped>
.scroll-container {
  white-space: nowrap;
  position: relative;
  overflow: hidden;
  width: 100%;
  :deep(.el-scrollbar__bar) {
    bottom: 0px;
  }
  :deep(.el-scrollbar__wrap) {
    height: 49px;
  }
}
</style>
