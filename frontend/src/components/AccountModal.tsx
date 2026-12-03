import { useState } from 'react'
import { friendlyAuthError, type AppUser } from '../lib/auth-types'
import { authService } from '../lib/firebase'
import { useToast } from './Toast'
import { CloseButton, inputCls, Modal } from './ui'

export function AccountModal({
  open,
  onClose,
  user,
  guestSpotCount,
}: {
  open: boolean
  onClose: () => void
  user: AppUser | null
  guestSpotCount: number
}) {
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const signedIn = !!user && !user.isAnonymous

  async function run(action: () => Promise<void>, success: string) {
    setError(null)
    setBusy(true)
    try {
      await action()
      setPassword('')
      toast(success, 'success')
      onClose()
    } catch (err) {
      setError(friendlyAuthError(err))
    } finally {
      setBusy(false)
    }
  }

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())

  return (
    <Modal open={open} onClose={onClose} label="Account">
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold tracking-wider text-rose-600 uppercase">Personal Cloud Account</span>
            <h3 className="text-lg font-extrabold text-zinc-900">Your Private Travel List</h3>
          </div>
          <CloseButton onClick={onClose} label="Close account" />
        </div>

        <div className="space-y-1 rounded-2xl border border-stone-200/80 bg-stone-50 p-3.5">
          <p className="text-[11px] font-bold text-zinc-500">Signed-in profile</p>
          <p className="text-xs font-extrabold break-all text-zinc-900 sm:text-sm">
            {signedIn ? user.email : 'Guest session (this device only)'}
          </p>
          <p className={`text-[11px] font-semibold ${signedIn ? 'text-emerald-700' : 'text-amber-700'}`}>
            {signedIn ? '✓ Saved to your account' : 'Create an account to keep your list across devices'}
          </p>
        </div>

        {signedIn ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => authService.signOut(), 'Signed out.')}
            className="w-full rounded-2xl bg-stone-100 px-4 py-2.5 text-xs font-bold text-zinc-700 transition hover:bg-rose-50 hover:text-rose-700"
          >
            Sign Out (Switch Account)
          </button>
        ) : (
          <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
            <input
              type="email"
              autoComplete="email"
              placeholder="you@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputCls}
              aria-label="Email"
            />
            <input
              type="password"
              autoComplete="current-password"
              placeholder="Password (min. 6 characters)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputCls}
              aria-label="Password"
            />
            {guestSpotCount > 0 && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
                You have {guestSpotCount} guest spot{guestSpotCount === 1 ? '' : 's'}. <b>Create Account</b> keeps them.{' '}
                <b>Sign In</b> switches to your existing account, so export a backup first if you want to merge.
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {error}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="submit"
                disabled={busy || !validEmail || password.length < 6}
                onClick={() => run(() => authService.signUp(email.trim(), password), 'Account created! Your list is saved.')}
                className="rounded-2xl bg-rose-600 px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-rose-700 disabled:opacity-50"
              >
                Create Account
              </button>
              <button
                type="button"
                disabled={busy || !validEmail || !password}
                onClick={() => run(() => authService.signIn(email.trim(), password), 'Welcome back!')}
                className="rounded-2xl bg-zinc-900 px-4 py-2.5 text-xs font-extrabold text-white transition hover:bg-zinc-800 disabled:opacity-50"
              >
                Sign In
              </button>
            </div>
            <button
              type="button"
              disabled={busy || !validEmail}
              onClick={() =>
                authService
                  .sendPasswordReset(email.trim())
                  .catch(() => {})
                  // Same message either way, so nobody can probe which emails have accounts.
                  .finally(() => toast('If that email has an account, a reset link is on its way.'))
              }
              className="w-full text-[11px] font-bold text-zinc-500 hover:text-zinc-800 disabled:opacity-40"
            >
              Forgot password?
            </button>
          </form>
        )}
      </div>
    </Modal>
  )
}
