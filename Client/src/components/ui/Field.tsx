import { cloneElement, useId, type ReactElement, type ReactNode } from 'react'

interface Props {
  label: string
  hint?: ReactNode
  error?: string
  className?: string
  children: ReactElement<{ id?: string; className?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }>
}

/** Label, control, hint and error, wired together for screen readers. The control is the single child. */
export default function Field({ label, hint, error, className = '', children }: Props) {
  const id = useId()
  const noteId = `${id}-note`
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      {cloneElement(children, {
        id,
        className: `field ${children.props.className ?? ''}`,
        'aria-invalid': Boolean(error),
        'aria-describedby': error || hint ? noteId : undefined,
      })}
      {(error || hint) && <p id={noteId} className={`mt-1.5 text-sm ${error ? 'font-medium text-red' : 'text-muted'}`}>{error ?? hint}</p>}
    </div>
  )
}
