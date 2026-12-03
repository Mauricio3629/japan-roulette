import { createApiClient } from '../core/api'
import { authService } from './firebase'

export const api = createApiClient({
  baseUrl: (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, ''),
  getIdToken: () => authService.getIdToken(),
  getAppCheckToken: () => authService.getAppCheckToken(),
})
