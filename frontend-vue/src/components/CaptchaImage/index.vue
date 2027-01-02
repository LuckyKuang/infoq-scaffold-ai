<template>
  <button type="button" class="captcha-image" :aria-label="t('login.refreshCode')" @click="emit('refresh')">
    <img v-if="src" :src="src" :alt="t('login.code')" />
    <template v-else>{{ t('login.refreshCode') }}</template>
  </button>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

/** 登录、注册和找回密码共用的图形验证码图片；src 为空时显示文字，仍可点击重新获取。 */
defineProps<{ src: string }>();
const emit = defineEmits<{ refresh: [] }>();

const { t } = useI18n();
</script>

<style lang="scss" scoped>
.captcha-image {
  float: right;
  width: 33%;
  height: 40px;
  padding: 0 0 0 12px;
  border: 0;
  color: inherit;
  background: transparent;
  cursor: pointer;

  img {
    display: block;
    height: 100%;
  }
}
</style>
