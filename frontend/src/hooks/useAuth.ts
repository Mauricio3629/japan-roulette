import { useEffect, useState } from 'react'
import type { AppUser } from '../lib/auth-types'
import { authService } from '../lib/firebase'

/**
 * Current user. Whenever nobody is signed in (first visit, after sign-out) a guest session
 * is started, so the app always has a uid to save under.
 */
export function useAuth(): { user: AppUser | null; ready: boolean; failed: boolean } {
  const [user, setUser] = useState<AppUser | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let starting = false
    return authService.subscribe((u) => {
      setUser(u)
      if (u) {
        setReady(true)
        setFailed(false)
        return
      }
      if (starting) return
      starting = true
      authService
        .signInAnonymously()
        .catch(() => {
          setFailed(true)
          setReady(true)
        })
        .finally(() => {
          starting = false
        })
    })
  }, [])

  return { user, ready, failed }
}
