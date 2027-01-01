<template>
  <div style="height: calc(100vh - 94.5px)">
    <iframe :id="iframeId" style="width: 100%; height: 100%; border: 0" :src="src"></iframe>
  </div>
</template>

<script setup lang="ts">
import { propTypes } from '@/utils/propTypes';

defineProps({
  src: propTypes.string.def('/'),
  iframeId: propTypes.string.isRequired
});
</script>
