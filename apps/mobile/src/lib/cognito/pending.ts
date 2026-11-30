/**
 * The email and password from a sign-up that still needs its email code, kept in memory only
 * (never stored), so the code screen can sign the user straight in once the code is accepted.
 * If the app restarts in between, the user simply signs in by hand after confirming.
 */
let pending: { email: string; password: string } | null = null;

export function setPendingSignUp(email: string, password: string) {
  pending = { email, password };
}

/** Returns the password for this email once, then forgets it. */
export function takePendingPassword(email: string): string | null {
  if (pending?.email !== email) return null;
  const { password } = pending;
  pending = null;
  return password;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const looksLikeEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
