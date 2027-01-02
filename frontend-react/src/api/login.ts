import { runtimeConfig } from '@/config/runtime';
import request from '@/utils/request';
import type {
  ApiResponse,
  ApiResult,
  ForgotPasswordForm,
  LoginData,
  LoginResult,
  OAuthProviderOption,
  OAuthTicketData,
  RegisterForm,
  SendEmailCodeForm,
  VerifyCodeResult
} from './types';
import type { UserInfo } from '@/api/system/user/types';

// pc端固定客户端授权id
const clientId = runtimeConfig.clientId;

/**
 * @param data {LoginData}
 * @returns
 */
export function login(data: LoginData) {
  const params = {
    ...data,
    clientId: data.clientId || clientId,
    grantType: data.grantType || 'password'
  };
  return request<ApiResponse<LoginResult>>({
    url: '/auth/login',
    headers: {
      isToken: false,
      isEncrypt: true,
      repeatSubmit: false
    },
    method: 'post',
    data: params
  });
}

export function getOAuthProviders() {
  return request<ApiResponse<OAuthProviderOption[]>>({
    url: '/auth/oauth/providers',
    headers: {
      isToken: false
    },
    method: 'get'
  });
}

export function exchangeOAuthTicket(data: OAuthTicketData) {
  const params = {
    ...data,
    clientId: data.clientId || clientId,
    grantType: data.grantType || 'oauth'
  };
  return request<ApiResponse<LoginResult>>({
    url: '/auth/oauth/ticket',
    headers: {
      isToken: false,
      isEncrypt: true,
      repeatSubmit: false
    },
    method: 'post',
    data: params
  });
}

// 注册方法
export function register(data: Omit<RegisterForm, 'confirmPassword'>) {
  const params = {
    ...data,
    clientId: clientId,
    grantType: 'password'
  };
  return request<ApiResult>({
    url: '/auth/register',
    headers: {
      isToken: false,
      isEncrypt: true,
      repeatSubmit: false
    },
    method: 'post',
    data: params
  });
}

export function sendEmailCode(data: SendEmailCodeForm) {
  return request<ApiResult>({
    url: '/auth/email/code',
    headers: {
      isToken: false,
      isEncrypt: true,
      repeatSubmit: false
    },
    method: 'post',
    data
  });
}

export function checkInviteCode(inviteCode: string) {
  return request<ApiResult>({
    url: '/auth/invite/code/check',
    headers: {
      isToken: false
    },
    method: 'get',
    params: {
      inviteCode
    }
  });
}

export function forgotPassword(data: Pick<ForgotPasswordForm, 'email' | 'emailCode' | 'newPassword'>) {
  return request<ApiResult>({
    url: '/auth/forgot-password',
    headers: {
      isToken: false,
      isEncrypt: true,
      repeatSubmit: false
    },
    method: 'post',
    data
  });
}

/**
 * 注销
 */
export function logout(token: string) {
  return request({
    url: '/auth/logout',
    method: 'post',
    headers: { isToken: false, repeatSubmit: false, skipRelogin: true, Authorization: `Bearer ${token}` }
  });
}

/**
 * 获取验证码
 */
export function getCodeImg() {
  return request<ApiResponse<VerifyCodeResult>>({
    url: '/auth/code',
    headers: {
      isToken: false
    },
    method: 'get',
    timeout: 20000
  });
}

// 获取用户详细信息
export function getInfo() {
  return request<ApiResponse<UserInfo>>({
    url: '/system/user/getInfo',
    method: 'get'
  });
}
