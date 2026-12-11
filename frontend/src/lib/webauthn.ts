/**
 * WebAuthn browser helpers.
 *
 * webauthn-rs serialises binary fields (challenges, user IDs, credential IDs)
 * as unpadded base64url strings. The Credential Management API expects
 * ArrayBuffers, so we convert on the way in and back out again.
 */

import type {
  CreationChallengeResponse,
  PasskeyCredentialJSON,
  RequestChallengeResponse,
} from "@/lib/types";

function base64urlToBuffer(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function bufferToBase64url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function optionalBufferToBase64url(buffer: ArrayBuffer | null): string | null {
  return buffer ? bufferToBase64url(buffer) : null;
}

export function isWebAuthnSupported(): boolean {
  return typeof window !== "undefined" && !!window.PublicKeyCredential;
}

export async function createPasskey(
  challenge: CreationChallengeResponse,
): Promise<PasskeyCredentialJSON> {
  const { publicKey } = challenge;
  const options = {
    ...publicKey,
    challenge: base64urlToBuffer(publicKey.challenge),
    user: {
      ...publicKey.user,
      id: base64urlToBuffer(publicKey.user.id),
    },
    excludeCredentials: publicKey.excludeCredentials?.map((descriptor) => ({
      type: descriptor.type,
      id: base64urlToBuffer(descriptor.id),
      transports: descriptor.transports as AuthenticatorTransport[] | undefined,
    })),
  } as unknown as PublicKeyCredentialCreationOptions;
  const credential = (await navigator.credentials.create({
    publicKey: options,
  })) as PublicKeyCredential | null;

  if (!credential) throw new Error("Passkey registration was cancelled.");

  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id,
    rawId: bufferToBase64url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64url(response.clientDataJSON),
      attestationObject: bufferToBase64url(response.attestationObject),
    },
    clientExtensionResults: credential.getClientExtensionResults() as Record<string, unknown>,
    authenticatorAttachment: credential.authenticatorAttachment,
  };
}

export async function getPasskey(
  challenge: RequestChallengeResponse,
  mediation?: CredentialMediationRequirement,
  signal?: AbortSignal,
): Promise<PasskeyCredentialJSON> {
  const { publicKey } = challenge;
  const options = {
    ...publicKey,
    challenge: base64urlToBuffer(publicKey.challenge),
    allowCredentials: publicKey.allowCredentials?.map((descriptor) => ({
      type: descriptor.type,
      id: base64urlToBuffer(descriptor.id),
      transports: descriptor.transports as AuthenticatorTransport[] | undefined,
    })),
  } as unknown as PublicKeyCredentialRequestOptions;
  const credential = (await navigator.credentials.get({
    publicKey: options,
    ...(mediation ? { mediation } : {}),
    ...(signal ? { signal } : {}),
  })) as PublicKeyCredential | null;

  if (!credential) throw new Error("Passkey authentication was cancelled.");

  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: bufferToBase64url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64url(response.clientDataJSON),
      authenticatorData: bufferToBase64url(response.authenticatorData),
      signature: bufferToBase64url(response.signature),
      userHandle: optionalBufferToBase64url(response.userHandle),
    },
    clientExtensionResults: credential.getClientExtensionResults() as Record<string, unknown>,
    authenticatorAttachment: credential.authenticatorAttachment,
  };
}
