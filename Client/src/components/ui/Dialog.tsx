'use client'

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  title: string
  /** Beside the title. */
  badge?: ReactNode
  description?: ReactNode
  variant?: 'sheet' | 'narrow' | 'drawer'
  onClose: () => void
  children: ReactNode
}

const FooterSlot = createContext<HTMLElement | null>(null)

/**
 * Puts its children in the surrounding dialog's fixed footer. A form can keep its submit button here
 * while the fields scroll: give the button `form="<the form's id>"`.
 */
export function DialogFooter({ children }: { children: ReactNode }) {
  const slot = useContext(FooterSlot)
  return slot && createPortal(children, slot)
}

/** A modal on the native <dialog>: focus stays inside, Esc closes, and focus returns to the opener. Mount it to open it. */
export default function Dialog({ title, badge, description, variant = 'sheet', onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [footer, setFooter] = useState<HTMLElement | null>(null)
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
      <header className="flex flex-none items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-8">
        <div className="min-w-0 grow">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 id={titleId} className="title tabular text-xl">{title}</h2>{badge}</div>
          {description && <div className="mt-1.5 text-sm text-muted">{description}</div>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-10 shrink-0 place-items-center rounded-control hover:bg-fog">
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M2 2l12 12M14 2L2 14" /></svg>
        </button>
      </header>
      <FooterSlot value={footer}>
        <div className="dialog-body">{children}</div>
      </FooterSlot>
      <footer ref={setFooter} className="dialog-footer" />
    </dialog>
  )
}
