import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

type Tone = 'info' | 'success' | 'error'
interface ToastItem {
  id: number
  msg: string
  tone: Tone
}

const ToastCtx = createContext<(msg: string, tone?: Tone) => void>(() => {})

export function useToast() {
  return useContext(ToastCtx)
}

const TONE: Record<Tone, string> = {
  info: 'bg-zinc-900 text-white border-zinc-800',
  success: 'bg-emerald-700 text-white border-emerald-800',
  error: 'bg-rose-600 text-white border-rose-700',
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const push = useCallback((msg: string, tone: Tone = 'info') => {
    const id = Date.now() + Math.random()
    setItems((xs) => [...xs, { id, msg, tone }])
    setTimeout(() => setItems((xs) => xs.filter((t) => t.id !== id)), 3400)
  }, [])

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-[92%] max-w-md -translate-x-1/2 flex-col gap-2"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className={`animate-pop-in rounded-2xl border px-4 py-3 text-center text-xs font-bold shadow-xl ${TONE[t.tone]}`}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}
