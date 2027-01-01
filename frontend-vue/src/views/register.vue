<template>
  <div class="register">
    <el-form ref="registerRef" :model="registerForm" :rules="registerRules" class="register-form">
      <div class="title-box">
        <h3 class="title">{{ title }}</h3>
        <lang-select />
      </div>
      <el-form-item v-if="inviteRegisterEnabled" prop="inviteCode">
        <el-input
          v-model="registerForm.inviteCode"
          type="text"
          size="large"
          auto-complete="off"
          :placeholder="proxy.$t('register.inviteCode')"
          @input="resetInviteCheck"
        >
          <template #prefix><svg-icon icon-class="password" class="el-input__icon input-icon" /></template>
        </el-input>
      </el-form-item>
      <el-form-item prop="email">
        <el-input v-model="registerForm.email" type="text" size="large" maxlength="50" auto-complete="off" :placeholder="proxy.$t('register.email')">
          <template #prefix><svg-icon icon-class="email" class="el-input__icon input-icon" /></template>
        </el-input>
      </el-form-item>
      <el-form-item prop="emailCode">
        <div class="form-inline-group">
          <el-input
            v-model="registerForm.emailCode"
            size="large"
            auto-complete="off"
            :placeholder="proxy.$t('register.emailCode')"
            @keyup.enter="handleRegister"
          >
            <template #prefix><svg-icon icon-class="validCode" class="el-input__icon input-icon" /></template>
          </el-input>
          <el-button :loading="sendingCode" :disabled="sendCodeDisabled" size="large" class="secondary-btn" @click.prevent="handleSendCode">
            {{ countdownText }}
          </el-button>
        </div>
      </el-form-item>
      <el-form-item v-if="captchaEnabled" prop="code">
        <el-input
          v-model="registerForm.code"
          size="large"
          auto-complete="off"
          :placeholder="proxy.$t('register.code')"
          style="width: 63%"
          @keyup.enter="handleRegister"
        >
          <template #prefix><svg-icon icon-class="validCode" class="el-input__icon input-icon" /></template>
        </el-input>
        <div class="register-code">
          <img :src="codeUrl" class="register-code-img" @click="getCode" />
        </div>
      </el-form-item>
      <el-form-item prop="username">
        <el-input v-model="registerForm.username" type="text" size="large" auto-complete="off" :placeholder="proxy.$t('register.username')">
          <template #prefix><svg-icon icon-class="user" class="el-input__icon input-icon" /></template>
        </el-input>
      </el-form-item>
      <el-form-item prop="password">
        <el-input
          v-model="registerForm.password"
          type="password"
          size="large"
          auto-complete="off"
          :placeholder="proxy.$t('register.password')"
          @keyup.enter="handleRegister"
        >
          <template #prefix><svg-icon icon-class="password" class="el-input__icon input-icon" /></template>
        </el-input>
      </el-form-item>
      <el-form-item prop="confirmPassword">
        <el-input
          v-model="registerForm.confirmPassword"
          type="password"
          size="large"
          auto-complete="off"
          :placeholder="proxy.$t('register.confirmPassword')"
          @keyup.enter="handleRegister"
        >
          <template #prefix><svg-icon icon-class="password" class="el-input__icon input-icon" /></template>
        </el-input>
      </el-form-item>
      <el-form-item style="width: 100%">
        <el-button :loading="loading" size="large" type="primary" style="width: 100%" @click.prevent="handleRegister">
          <span v-if="!loading">{{ proxy.$t('register.register') }}</span>
          <span v-else>{{ proxy.$t('register.registering') }}</span>
        </el-button>
        <div style="float: right">
          <router-link class="link-type" :to="'/login'">{{ proxy.$t('register.switchLoginPage') }}</router-link>
        </div>
      </el-form-item>
    </el-form>
    <!--  底部  -->
    <div class="el-register-footer">
      <span>Copyright © 2018-2026 Pontus All Rights Reserved.</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { runtimeConfig } from '@/config/runtime';

import { checkInviteCode, getCodeImg, register, sendEmailCode } from '@/api/login';
import { RegisterForm } from '@/api/types';
import { to } from 'await-to-js';
import { useI18n } from 'vue-i18n';
import { STRONG_PASSWORD, validEmail } from '@/utils/validate';

const { proxy } = getCurrentInstance() as ComponentInternalInstance;

const title = runtimeConfig.title;
const router = useRouter();

const { t } = useI18n();

const registerForm = ref<RegisterForm>({
  inviteCode: '',
  email: '',
  emailCode: '',
  username: '',
  password: '',
  confirmPassword: '',
  code: '',
  uuid: ''
});

type ValidatorCallback = (error?: Error) => void;

const equalToPassword = (_rule: unknown, value: string, callback: ValidatorCallback) => {
  if (registerForm.value.password !== value) {
    callback(new Error(t('register.rule.confirmPassword.equalToPassword')));
  } else {
    callback();
  }
};

// 失焦校验和提交共用同一次查询；修改邀请码后，旧查询的结果不再有效。
let inviteCheck: Promise<boolean> | undefined;

const resetInviteCheck = () => {
  inviteCheck = undefined;
  inviteCodeValid.value = false;
};

const checkInvite = (inviteCode: string) => {
  if (inviteCheck) {
    return inviteCheck;
  }
  const pending = to(checkInviteCode(inviteCode)).then(([err]) => {
    if (inviteCheck !== pending) {
      return false;
    }
    inviteCodeValid.value = !err;
    if (err) {
      inviteCheck = undefined;
    }
    return !err;
  });
  inviteCheck = pending;
  return pending;
};

const validateInviteCode = async (_rule: unknown, value: string) => {
  const inviteCode = value.trim();
  if (!inviteCode) {
    throw new Error(t('register.rule.inviteCode.required'));
  }
  registerForm.value.inviteCode = inviteCode;
  if (!(await checkInvite(inviteCode))) {
    throw new Error(t('register.rule.inviteCode.invalid'));
  }
};

const registerRules: ElFormRules = {
  inviteCode: [{ required: true, validator: validateInviteCode, trigger: 'blur' }],
  email: [
    { required: true, trigger: 'blur', message: () => t('register.rule.email.required') },
    { type: 'email', trigger: 'blur', message: () => t('register.rule.email.invalid') }
  ],
  emailCode: [{ required: true, trigger: 'blur', message: () => t('register.rule.emailCode.required') }],
  username: [
    { required: true, trigger: 'blur', message: () => t('register.rule.username.required') },
    { min: 2, max: 20, message: () => t('register.rule.username.length', { min: 2, max: 20 }), trigger: 'blur' }
  ],
  password: [
    { required: true, trigger: 'blur', message: () => t('register.rule.password.required') },
    { min: 8, max: 30, message: () => t('register.rule.password.length', { min: 8, max: 30 }), trigger: 'blur' },
    { pattern: STRONG_PASSWORD, message: () => t('register.rule.password.pattern'), trigger: 'blur' }
  ],
  confirmPassword: [
    { required: true, trigger: 'blur', message: () => t('register.rule.confirmPassword.required') },
    { required: true, validator: equalToPassword, trigger: 'blur' }
  ],
  code: [{ required: true, trigger: 'change', message: () => t('register.rule.code.required') }]
};
const codeUrl = ref('');
const loading = ref(false);
const sendingCode = ref(false);
const countdown = ref(0);
const captchaEnabled = ref(true);
const inviteRegisterEnabled = ref(false);
const inviteCodeValid = ref(false);
const registerRef = ref<ElFormInstance>();
let countdownTimer: number | undefined;

const countdownText = computed(() => {
  if (countdown.value > 0) {
    return t('register.countdown', { seconds: countdown.value });
  }
  return sendingCode.value ? t('register.sendingCode') : t('register.sendCode');
});

const sendCodeDisabled = computed(() => countdown.value > 0 || (inviteRegisterEnabled.value && !inviteCodeValid.value));

const handleRegister = () => {
  registerRef.value?.validate(async (valid: boolean) => {
    if (valid) {
      loading.value = true;
      const [err] = await to(register(registerForm.value));
      if (!err) {
        const username = registerForm.value.username;
        // 用户名由用户输入，以 VNode 文本渲染，避免拼接 HTML；无论点确定还是关闭都进入登录页。
        await to(
          ElMessageBox.alert(h('span', { style: 'color: red' }, t('register.registerSuccess', { username })), '系统提示', {
            app: undefined,
            type: 'success'
          })
        );
        await router.push('/login');
      } else {
        loading.value = false;
        if (captchaEnabled.value) {
          await getCode();
        }
      }
    }
  });
};

const startCountdown = () => {
  countdown.value = 60;
  countdownTimer = window.setInterval(() => {
    countdown.value -= 1;
    if (countdown.value === 0) {
      window.clearInterval(countdownTimer);
    }
  }, 1000);
};

const handleSendCode = async () => {
  if (!registerForm.value.email) {
    ElMessage.error(t('register.rule.email.required'));
    return;
  }
  if (!validEmail(registerForm.value.email)) {
    ElMessage.error(t('register.rule.email.invalid'));
    return;
  }
  if (captchaEnabled.value && !registerForm.value.code) {
    ElMessage.error(t('register.rule.code.required'));
    return;
  }
  sendingCode.value = true;
  const [err] = await to(
    sendEmailCode({
      inviteCode: registerForm.value.inviteCode,
      email: registerForm.value.email,
      scene: 'register',
      code: registerForm.value.code,
      uuid: registerForm.value.uuid
    })
  );
  sendingCode.value = false;
  if (!err) {
    ElMessage.success(t('register.codeSent'));
    registerForm.value.code = '';
    startCountdown();
  }
  if (captchaEnabled.value) {
    await getCode();
  }
};

const getCode = async () => {
  const res = await getCodeImg();
  const { data } = res;
  if (!data.registerEnabled || !data.mailEnabled) {
    await router.replace('/login');
    return;
  }
  inviteRegisterEnabled.value = data.inviteRegisterEnabled === true;
  if (!inviteRegisterEnabled.value) {
    registerForm.value.inviteCode = '';
    resetInviteCheck();
  }
  captchaEnabled.value = data.captchaEnabled === undefined ? true : data.captchaEnabled;
  if (captchaEnabled.value) {
    registerForm.value.code = '';
    codeUrl.value = 'data:image/gif;base64,' + data.img;
    registerForm.value.uuid = data.uuid;
  } else {
    registerForm.value.code = '';
    registerForm.value.uuid = '';
    codeUrl.value = '';
  }
};

onMounted(() => {
  getCode();
});

onBeforeUnmount(() => window.clearInterval(countdownTimer));
</script>

<style lang="scss" scoped>
.register {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  background-image: url('../assets/images/login-background.jpg');
  background-size: cover;
}

.title-box {
  display: flex;

  .title {
    margin: 0px auto 30px auto;
    text-align: center;
    color: #707070;
  }

  :deep(.lang-select--style) {
    line-height: 0;
    color: #7483a3;
  }
}

.register-form {
  border-radius: 6px;
  background: #ffffff;
  width: 400px;
  padding: 25px 25px 5px 25px;

  .el-input {
    height: 40px;

    input {
      height: 40px;
    }
  }

  .input-icon {
    height: 39px;
    width: 14px;
    margin-left: 0;
  }
}

.form-inline-group {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 132px;
  gap: 12px;
}

.secondary-btn {
  width: 132px;
}

.register-tip {
  font-size: 13px;
  text-align: center;
  color: #bfbfbf;
}

.register-code {
  width: 33%;
  height: 40px;
  float: right;

  img {
    cursor: pointer;
    vertical-align: middle;
  }
}

.el-register-footer {
  height: 40px;
  line-height: 40px;
  position: fixed;
  bottom: 0;
  width: 100%;
  text-align: center;
  color: #fff;
  font-family: Arial, serif;
  font-size: 12px;
  letter-spacing: 1px;
}

.register-code-img {
  height: 40px;
  padding-left: 12px;
}
</style>
