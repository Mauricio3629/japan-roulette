export interface AppUser {
  uid: string
  email: string | null
  isAnonymous: boolean
}

/** Everything the UI needs from auth. Implemented by Firebase (and by a fake in local previews). */
export interface AuthService {
  subscribe(cb: (user: AppUser | null) => void): () => void
  getIdToken(): Promise<string | null>
  getAppCheckToken(): Promise<string | null>
  signInAnonymously(): Promise<void>
  /** Upgrades the current guest (keeping its uid and data) or creates a fresh account. */
  signUp(email: string, password: string): Promise<void>
  signIn(email: string, password: string): Promise<void>
  sendPasswordReset(email: string): Promise<void>
  signOut(): Promise<void>
}

const FRIENDLY: Record<string, string> = {
  'auth/email-already-in-use': 'That email already has an account. Try Sign In.',
  'auth/credential-already-in-use': 'That email already has an account. Try Sign In.',
  'auth/invalid-email': 'That email address looks wrong.',
  'auth/weak-password': 'Use at least 6 characters for the password.',
  'auth/invalid-credential': 'Email or password is incorrect.',
  'auth/wrong-password': 'Email or password is incorrect.',
  'auth/user-not-found': 'Email or password is incorrect.',
  'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
  'auth/network-request-failed': 'Network error, check your connection.',
}

/** Never show raw Firebase messages (they can leak whether an account exists). */
export function friendlyAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? ''
  return FRIENDLY[code] ?? 'Something went wrong. Please try again.'
}
