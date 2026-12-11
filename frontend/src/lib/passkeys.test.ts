// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  passkeyRegistrationOptions: vi.fn(),
  passkeyVerificationOptions: vi.fn(),
  registerPasskeyCredential: vi.fn(),
  verifyPasskeyCredential: vi.fn(),
}));
vi.mock('@/lib/api', () => api);

import {
  PasskeyError,
  addPasskey,
  creationOptionsFromJSON,
  credentialToJSON,
  defaultPasskeyName,
  requestOptionsFromJSON,
  verifyWithPasskey,
} from './passkeys';

const bytes = (...values: number[]) => new Uint8Array(values).buffer;
const asArray = (b: unknown) => Array.from(new Uint8Array(b as ArrayBuffer));

/** 0xfb 0xff 0x00 → "-_8A": the URL-safe characters a plain base64 would not use. */
const TRICKY_B64URL = '-_8A';
const TRICKY_BYTES = [0xfb, 0xff, 0x00];

afterEach(() => {
  vi.unstubAllGlobals();
  for (const fn of Object.values(api)) fn.mockReset();
});

describe('options from JSON', () => {
  it('turns every base64url id and challenge into bytes, URL-safe characters included', () => {
    const creation = creationOptionsFromJSON({
      challenge: TRICKY_B64URL,
      rp: { id: 'localhost', name: 'Sapling' },
      user: { id: 'AQID', name: 'ada@example.edu', displayName: 'ada@example.edu' },
      excludeCredentials: [{ id: 'BAU', type: 'public-key', transports: ['internal'] }],
    });
    expect(asArray(creation.challenge)).toEqual(TRICKY_BYTES);
    expect(asArray(creation.user.id)).toEqual([1, 2, 3]);
    expect(asArray(creation.excludeCredentials?.[0].id)).toEqual([4, 5]);
    expect(creation.excludeCredentials?.[0].transports).toEqual(['internal']);
    expect(creation.rp).toEqual({ id: 'localhost', name: 'Sapling' });

    const request = requestOptionsFromJSON({
      challenge: 'AQID', rpId: 'localhost', allowCredentials: [{ id: TRICKY_B64URL, type: 'public-key' }],
    });
    expect(asArray(request.challenge)).toEqual([1, 2, 3]);
    expect(asArray(request.allowCredentials?.[0].id)).toEqual(TRICKY_BYTES);
  });
});

describe('credentialToJSON', () => {
  it('writes a registration as base64url with its transports', () => {
    const json = credentialToJSON({
      id: TRICKY_B64URL,
      rawId: bytes(...TRICKY_BYTES),
      type: 'public-key',
      authenticatorAttachment: 'platform',
      response: {
        clientDataJSON: bytes(1, 2, 3),
        attestationObject: bytes(...TRICKY_BYTES),
        getTransports: () => ['internal'],
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential);
    expect(json).toMatchObject({
      id: TRICKY_B64URL,
      rawId: TRICKY_B64URL,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      response: { clientDataJSON: 'AQID', attestationObject: TRICKY_B64URL, transports: ['internal'] },
      clientExtensionResults: {},
    });
  });

  it('writes an assertion with its authenticator data, signature and user handle', () => {
    const json = credentialToJSON({
      id: 'AQ', rawId: bytes(1), type: 'public-key',
      response: {
        clientDataJSON: bytes(1), authenticatorData: bytes(2), signature: bytes(3), userHandle: bytes(4),
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential);
    expect(json.response).toEqual({ clientDataJSON: 'AQ', authenticatorData: 'Ag', signature: 'Aw', userHandle: 'BA' });
  });
});

describe('defaultPasskeyName', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 'iPhone'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 15_1)', 'Mac'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Windows'],
    ['Mozilla/5.0 (Linux; Android 15; Pixel 9)', 'Android'],
    ['curl/8', 'Passkey'],
  ])('%s → %s', (ua, name) => {
    expect(defaultPasskeyName(ua)).toBe(name);
  });
});

describe('the ceremonies', () => {
  const stubBrowser = (credentials: Partial<CredentialsContainer>) => {
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
    Object.defineProperty(navigator, 'credentials', { value: credentials, configurable: true });
  };

  it('a closed prompt is a readable PasskeyError, and nothing is sent', async () => {
    api.passkeyVerificationOptions.mockResolvedValue({ challenge_id: 'c1', options: { challenge: 'AQ' } });
    stubBrowser({ get: vi.fn().mockRejectedValue(new DOMException('cancelled', 'NotAllowedError')) });
    await expect(verifyWithPasskey()).rejects.toThrow(/prompt was closed/);
    await expect(verifyWithPasskey()).rejects.toBeInstanceOf(PasskeyError);
    expect(api.verifyPasskeyCredential).not.toHaveBeenCalled();
  });

  it('adds a passkey: the options, the prompt, then the answer under the challenge id', async () => {
    api.passkeyRegistrationOptions.mockResolvedValue({
      challenge_id: 'c2', options: { challenge: 'AQ', user: { id: 'Ag', name: 'a' }, rp: { id: 'localhost' } },
    });
    api.registerPasskeyCredential.mockResolvedValue({ passkey: { id: 'pk', name: 'Mac' } });
    const create = vi.fn().mockResolvedValue({
      id: 'AQ', rawId: bytes(1), type: 'public-key',
      response: { clientDataJSON: bytes(1), attestationObject: bytes(2), getTransports: () => [] },
      getClientExtensionResults: () => ({}),
    });
    stubBrowser({ create });
    await expect(addPasskey('Mac')).resolves.toEqual({ id: 'pk', name: 'Mac' });
    expect(create).toHaveBeenCalledTimes(1);
    const [challengeId, credential, name] = api.registerPasskeyCredential.mock.calls[0];
    expect(challengeId).toBe('c2');
    expect(name).toBe('Mac');
    expect(credential).toMatchObject({ id: 'AQ', response: { attestationObject: 'Ag' } });
  });

  it('refuses on a browser without WebAuthn', async () => {
    vi.stubGlobal('PublicKeyCredential', undefined);
    await expect(verifyWithPasskey()).rejects.toThrow(/can't use passkeys/);
    expect(api.passkeyVerificationOptions).not.toHaveBeenCalled();
  });
});
