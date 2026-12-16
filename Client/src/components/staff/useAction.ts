import { useEffect, useRef, useState } from 'react'
import { RequestError } from '@/lib/request'

/**
 * Runs a staff action and tracks whether it is busy and what went wrong. Attach `formRef` to the form:
 * the button can be far from a field that was refused, so focus moves there.
 */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<RequestError | null>(null)

  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (error) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [error])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(e instanceof RequestError ? e : new RequestError('Something went wrong. Try again.', 0))
    } finally {
      setBusy(false)
    }
  }
  /** Messages that belong to a field are shown on the field. Everything else goes in a notice. */
  const fieldErrors = error?.fields ?? {}
  return { busy, run, formRef, fieldErrors, formError: error && Object.keys(fieldErrors).length === 0 ? error.message : null }
}

/** "1,250,000", "1250000" and "1 250 000" are the same number. Empty or junk gives NaN. */
export const parseNumber = (value: string) => (value.trim() ? Number(value.replace(/[,\s]/g, '')) : NaN)
