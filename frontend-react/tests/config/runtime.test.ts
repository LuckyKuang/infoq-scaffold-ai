import { describe, expect, it } from 'vitest';
import { validateRuntimeConfig } from '@/config/runtime';

const valid = {
  apiBase: '/prod-api',
  title: 'InfoQ Admin',
  logoTitle: 'InfoQ',
  clientId: 'client_1',
  encrypt: true,
  requestPublicKey: 'A'.repeat(300),
  responsePrivateKey: 'B'.repeat(300),
  websocket: false,
  sse: true
};

describe('runtime configuration', () => {
  it('accepts the production whitelist', () => {
    expect(validateRuntimeConfig(valid)).toEqual(valid);
  });

  it('rejects missing production configuration', () => {
    expect(() => validateRuntimeConfig(undefined)).toThrow(/window.__INFOQ_CONFIG__/);
  });

  it('rejects non-proxy API and disabled encryption', () => {
    expect(() => validateRuntimeConfig({ ...valid, apiBase: 'https://api.example.com' })).toThrow(/apiBase/);
    expect(() => validateRuntimeConfig({ ...valid, encrypt: false })).toThrow(/encrypt/);
  });
});
