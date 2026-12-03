import { useEffect, type ReactNode } from 'react'

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`space-y-3 rounded-3xl border border-stone-200/90 bg-white p-4 shadow-xs sm:p-5 ${className}`}>
      {children}
    </div>
  )
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <span className="text-[10px] font-extrabold tracking-wider text-rose-600 uppercase">{children}</span>
}

export const inputCls =
  'w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 transition focus:border-rose-500 focus:bg-white focus:outline-none sm:text-sm'

export function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-[11px] font-bold text-zinc-600">
        {label}
      </label>
      {children}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean
  onClose: () => void
  label: string
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-900/60 p-3 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="fixed inset-0" onClick={onClose} />
      <div className="animate-pop-in relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-2xl">
        {children}
      </div>
    </div>
  )
}

export function CloseButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-bold text-zinc-700 hover:bg-stone-200"
    >
      ✕
    </button>
  )
}
