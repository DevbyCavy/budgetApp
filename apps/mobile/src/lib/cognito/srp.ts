import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

/**
 * Cognito's SRP (Secure Remote Password) sign-in, the USER_SRP_AUTH flow.
 *
 * With SRP the password never leaves the phone, not even over HTTPS. Instead:
 * 1. The app picks a random secret `a` and sends Cognito A = g^a mod N.
 * 2. Cognito answers with its own public value B, plus the user's salt.
 * 3. Both sides combine those with the password (the app) or the stored verifier (Cognito)
 *    and reach the same shared key. The app proves it has that key by signing a message
 *    with it; anyone without the password can't produce the signature.
 *
 * This follows AWS's reference implementation (amazon-cognito-identity-js AuthenticationHelper),
 * using native BigInt for the maths and @noble/hashes for SHA-256 and HMAC (pure JS, so it runs in
 * Expo Go without native modules). It has no React Native imports, so it also runs under Node.
 */

// The 3072-bit group from RFC 3526, the one Cognito uses, with generator g = 2.
const N = BigInt(
  "0x" +
    "FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DD" +
    "EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED" +
    "EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F" +
    "83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B" +
    "E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA0510" +
    "15728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7" +
    "ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864D87602733EC86A64521F2B18177B200C" +
    "BBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF",
);
const g = 2n;

/** Hex of a positive number, padded so it reads as a positive two's-complement byte string (Java BigInteger style). */
function padHex(n: bigint): string {
  let hex = n.toString(16);
  if (hex.length % 2 === 1) hex = `0${hex}`;
  else if ("89abcdef".includes(hex[0])) hex = `00${hex}`;
  return hex;
}
/** SHA-256 of the bytes a hex string encodes, as hex. */
const hexHash = (hex: string) => bytesToHex(sha256(hexToBytes(hex)));
const toBigInt = (hex: string) => BigInt(`0x${hex}`);

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  base %= mod;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % mod;
    base = (base * base) % mod;
    exp >>= 1n;
  }
  return result;
}

const k = toBigInt(hexHash(padHex(N) + padHex(g)));

export interface SrpSession {
  /** Sent to Cognito as SRP_A in InitiateAuth. */
  srpA: string;
  a: bigint;
  A: bigint;
}

/** Step 1. `randomBytes` must be cryptographically secure (expo-crypto on the phone). */
export function startSrp(randomBytes: (n: number) => Uint8Array): SrpSession {
  for (;;) {
    const a = toBigInt(bytesToHex(randomBytes(128))) % N;
    const A = modPow(g, a, N);
    if (a !== 0n && A % N !== 0n) return { srpA: A.toString(16), a, A };
  }
}

export interface PasswordVerifierChallenge {
  SRP_B: string;
  SALT: string;
  SECRET_BLOCK: string;
  USER_ID_FOR_SRP: string;
}

/** Cognito's timestamp format, e.g. "Mon Nov 3 09:05:07 UTC 2026" (day not zero-padded). */
export function srpTimestamp(now = new Date()): string {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const two = (n: number) => String(n).padStart(2, "0");
  return (
    `${days[now.getUTCDay()]} ${months[now.getUTCMonth()]} ${now.getUTCDate()} ` +
    `${two(now.getUTCHours())}:${two(now.getUTCMinutes())}:${two(now.getUTCSeconds())} UTC ${now.getUTCFullYear()}`
  );
}

const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** Step 2: answer the PASSWORD_VERIFIER challenge. Returns its ChallengeResponses. */
export function answerPasswordVerifier(
  session: SrpSession,
  userPoolId: string,
  password: string,
  challenge: PasswordVerifierChallenge,
  now = new Date(),
): Record<string, string> {
  const poolName = userPoolId.split("_")[1];
  const B = toBigInt(challenge.SRP_B);
  if (B % N === 0n) throw new Error("Invalid server SRP value");

  const u = toBigInt(hexHash(padHex(session.A) + padHex(B)));
  if (u === 0n) throw new Error("Invalid SRP scrambling parameter");

  const userPassHash = bytesToHex(sha256(utf8ToBytes(`${poolName}${challenge.USER_ID_FOR_SRP}:${password}`)));
  const x = toBigInt(hexHash(padHex(toBigInt(challenge.SALT)) + userPassHash));
  const gx = modPow(g, x, N);
  const base = (((B - k * gx) % N) + N) % N;
  const S = modPow(base, session.a + u * x, N);

  // HKDF (one block): the 16-byte key both sides now share.
  const prk = hmac(sha256, hexToBytes(padHex(u)), hexToBytes(padHex(S)));
  const key = hmac(sha256, prk, concatBytes(utf8ToBytes("Caldera Derived Key"), new Uint8Array([1]))).slice(0, 16);

  const timestamp = srpTimestamp(now);
  const signature = hmac(
    sha256,
    key,
    concatBytes(utf8ToBytes(poolName), utf8ToBytes(challenge.USER_ID_FOR_SRP), fromBase64(challenge.SECRET_BLOCK), utf8ToBytes(timestamp)),
  );
  return {
    USERNAME: challenge.USER_ID_FOR_SRP,
    PASSWORD_CLAIM_SECRET_BLOCK: challenge.SECRET_BLOCK,
    TIMESTAMP: timestamp,
    PASSWORD_CLAIM_SIGNATURE: toBase64(signature),
  };
}
