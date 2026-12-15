import { initializeApp } from 'firebase/app'
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check'
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  linkWithCredential,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import type { AppUser, AuthService } from './auth-types'

const env = import.meta.env

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
})
const auth = getAuth(app)

let appCheck: AppCheck | null = null
if (env.VITE_APPCHECK_SITE_KEY) {
  appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(env.VITE_APPCHECK_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  })
}

export const authService: AuthService = {
  subscribe(cb) {
    return onAuthStateChanged(auth, (u) =>
      cb(u ? ({ uid: u.uid, email: u.email, isAnonymous: u.isAnonymous } satisfies AppUser) : null),
    )
  },
  async getIdToken() {
    return auth.currentUser ? auth.currentUser.getIdToken() : null
  },
  async getAppCheckToken() {
    if (!appCheck) return null
    return (await getToken(appCheck)).token
  },
  async signInAnonymously() {
    await signInAnonymously(auth)
  },
  async signUp(email, password) {
    const current = auth.currentUser
    if (current?.isAnonymous) {
      await linkWithCredential(current, EmailAuthProvider.credential(email, password))
      await current.reload()
      return
    }
    await createUserWithEmailAndPassword(auth, email, password)
  },
  async signIn(email, password) {
    await signInWithEmailAndPassword(auth, email, password)
  },
  async sendPasswordReset(email) {
    await sendPasswordResetEmail(auth, email)
  },
  async signOut() {
    await signOut(auth)
  },
}
