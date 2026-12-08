<template>
  <button type="button" class="icon-entry" aria-label="打开 GitHub 仓库" @click="goto">
    <svg-icon icon-class="github" />
  </button>
</template>

<script setup lang="ts">
const url = ref('https://github.com/luckykuang/infoq-scaffold-ai');

function goto() {
  window.open(url.value);
}
</script>

<style scoped>
.icon-entry {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
</style>
