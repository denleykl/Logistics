/** A quiet mark for a value nobody has entered. Screen readers hear the words instead. */
export default function Dash({ label = 'Not recorded' }: { label?: string }) {
  return (
    <span title={label} className="dash text-faint">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}
