<template>
  <el-dropdown trigger="click" @command="handleLanguageChange">
    <div class="lang-select--style" role="button" tabindex="0" :aria-label="`切换语言，当前 ${appStore.language === 'zh_CN' ? '中文' : 'English'}`">
      <svg-icon icon-class="language" aria-hidden="true" />
    </div>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item :disabled="appStore.language === 'zh_CN'" command="zh_CN"> 中文 </el-dropdown-item>
        <el-dropdown-item :disabled="appStore.language === 'en_US'" command="en_US"> English </el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useAppStore } from '@/store/modules/app';
import { LanguageEnum } from '@/enums/LanguageEnum';
import SvgIcon from '@/components/SvgIcon/index.vue';

const appStore = useAppStore();
const { locale } = useI18n();

const message: Record<LanguageEnum, string> = {
  zh_CN: '切换语言成功！',
  en_US: 'Switch Language Successful!'
};
const handleLanguageChange = (lang: LanguageEnum) => {
  locale.value = lang;
  appStore.changeLanguage(lang);
  ElMessage.success(message[lang]);
};
</script>

<style lang="scss" scoped>
.lang-select--style {
  font-size: 18px;
  line-height: 50px;
}
</style>
