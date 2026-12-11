/**
 * Admin passkeys in the browser (WebAuthn): add one, or answer a passkey
 * check. The backend builds the options and verifies the answers
 * (backend services/admin_passkeys/); this module only turns its JSON into
 * the ArrayBuffers `navigator.credentials` takes and the credential back into
 * JSON. No library: the conversion is a few base64url fields.
 *
 * Every function throws a `PasskeyError` with a sentence a person can read
 * (cancelled prompt, unsupported browser), or the `ApiError` the backend
 * answered (a step-up code included: `reauth_required` when a first passkey
 * needs a fresh Google sign-in).
 */

import {
  passkeyRegistrationOptions,
  passkeyVerificationOptions,
  registerPasskeyCredential,
  verifyPasskeyCredential,
  type PasskeyRow,
} from '@/lib/api';

export class PasskeyError extends Error {}

type Json = Record<string, unknown>;

function toBuffer(b64url: string): ArrayBuffer {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return bytes.buffer;
}

function toB64url(buffer: ArrayBuffer | ArrayBufferView): string {
  const bytes = buffer instanceof ArrayBuffer
    ? new Uint8Array(buffer)
    : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function withIds(list: unknown): Json[] | undefined {
  if (!Array.isArray(list)) return undefined;
  return list.map((d: Json) => ({ ...d, id: toBuffer(String(d.id)) }));
}

/** The server's creation options (JSON) as `PublicKeyCredentialCreationOptions`. */
export function creationOptionsFromJSON(options: Json): PublicKeyCredentialCreationOptions {
  const user = options.user as Json;
  return {
    ...options,
    challenge: toBuffer(String(options.challenge)),
    user: { ...user, id: toBuffer(String(user.id)) },
    excludeCredentials: withIds(options.excludeCredentials),
  } as unknown as PublicKeyCredentialCreationOptions;
}

/** The server's request options (JSON) as `PublicKeyCredentialRequestOptions`. */
export function requestOptionsFromJSON(options: Json): PublicKeyCredentialRequestOptions {
  return {
    ...options,
    challenge: toBuffer(String(options.challenge)),
    allowCredentials: withIds(options.allowCredentials),
  } as unknown as PublicKeyCredentialRequestOptions;
}

/** A credential `navigator.credentials` returned, as the JSON the backend reads. */
export function credentialToJSON(credential: PublicKeyCredential): Json {
  const r = credential.response as AuthenticatorResponse & Partial<
    AuthenticatorAttestationResponse & AuthenticatorAssertionResponse
  >;
  const response: Json = { clientDataJSON: toB64url(r.clientDataJSON) };
  if (r.attestationObject) {
    response.attestationObject = toB64url(r.attestationObject);
    response.transports = typeof r.getTransports === 'function' ? r.getTransports() : [];
  }
  if (r.authenticatorData) response.authenticatorData = toB64url(r.authenticatorData);
  if (r.signature) response.signature = toB64url(r.signature);
  if (r.userHandle) response.userHandle = toB64url(r.userHandle);
  return {
    id: credential.id,
    rawId: toB64url(credential.rawId),
    type: credential.type,
    response,
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
    clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
  };
}

/** Whether this browser can use passkeys at all. */
export function passkeysSupported(): boolean {
  return typeof window !== 'undefined'
    && typeof window.PublicKeyCredential === 'function'
    && typeof navigator !== 'undefined'
    && !!navigator.credentials;
}

function readable(err: unknown): never {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError') {
    throw new PasskeyError('The passkey prompt was closed before it finished. Try again.');
  }
  if (name === 'InvalidStateError') {
    throw new PasskeyError('This device already has a passkey for your account.');
  }
  if (name === 'SecurityError') {
    throw new PasskeyError("Passkeys don't work on this address. Open the admin console on the main site.");
  }
  throw err;
}

function requireSupport(): void {
  if (!passkeysSupported()) {
    throw new PasskeyError("This browser can't use passkeys. Try an up-to-date Chrome, Safari, Edge or Firefox.");
  }
}

/** A default label for a new passkey: the kind of device it was made on. */
export function defaultPasskeyName(userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): string {
  const ua = userAgent.toLowerCase();
  if (ua.includes('iphone')) return 'iPhone';
  if (ua.includes('ipad')) return 'iPad';
  if (ua.includes('android')) return 'Android';
  if (ua.includes('mac os')) return 'Mac';
  if (ua.includes('windows')) return 'Windows';
  if (ua.includes('cros')) return 'Chromebook';
  if (ua.includes('linux')) return 'Linux';
  return 'Passkey';
}

/** Add a passkey: the server's options, the browser's prompt, the server's
 *  check. Also counts as a passkey check (the server sets its cookie). */
export async function addPasskey(name: string = defaultPasskeyName()): Promise<PasskeyRow> {
  requireSupport();
  const { challenge_id, options } = await passkeyRegistrationOptions();
  let credential: Credential | null;
  try {
    credential = await navigator.credentials.create({ publicKey: creationOptionsFromJSON(options) });
  } catch (err) {
    readable(err);
  }
  if (!credential) throw new PasskeyError('No passkey was created. Try again.');
  const { passkey } = await registerPasskeyCredential(challenge_id, credentialToJSON(credential as PublicKeyCredential), name);
  return passkey;
}

/** Answer a passkey check: the server sets the proof cookie on success. */
export async function verifyWithPasskey(): Promise<void> {
  requireSupport();
  const { challenge_id, options } = await passkeyVerificationOptions();
  let credential: Credential | null;
  try {
    credential = await navigator.credentials.get({ publicKey: requestOptionsFromJSON(options) });
  } catch (err) {
    readable(err);
  }
  if (!credential) throw new PasskeyError('No passkey answered. Try again.');
  await verifyPasskeyCredential(challenge_id, credentialToJSON(credential as PublicKeyCredential));
}
