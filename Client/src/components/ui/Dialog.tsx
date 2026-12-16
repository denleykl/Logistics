'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'

interface Props {
  title: string
  description?: ReactNode
  variant?: 'sheet' | 'narrow' | 'drawer'
  onClose: () => void
  children: ReactNode
}

/** A modal on the native <dialog>: focus stays inside, Esc closes, and focus returns to the opener. Mount it to open it. */
export default function Dialog({ title, description, variant = 'sheet', onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
      dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={variant === 'drawer' ? 'drawer' : variant === 'narrow' ? 'sheet sheet-narrow' : 'sheet'}
      onCancel={(event) => {
        // A nested dialog's cancel event also reaches this one through React.
        if (event.target !== ref.current) return
        event.preventDefault()
        onClose()
      }}
      onMouseDown={(event) => {
        if (event.target === ref.current) onClose()
      }}
    >
      <div className="flex min-h-full flex-col">
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-white px-5 py-4 sm:px-7">
          <div className="min-w-0">
            <h2 id={titleId} className="title text-xl">{title}</h2>
            {description && <div className="mt-1 text-sm text-muted">{description}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-10 shrink-0 place-items-center rounded-control hover:bg-fog">
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14" /></svg>
          </button>
        </header>
        <div className="grow px-5 py-5 sm:px-7 sm:py-6">{children}</div>
      </div>
    </dialog>
  )
}
