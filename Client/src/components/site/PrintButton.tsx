'use client'

/** Opens the browser's print window, which also saves PDFs. The page title becomes the suggested file name. */
export default function PrintButton({ fileName }: { fileName: string }) {
  return (
    <button
      type="button"
      className="btn btn-dark"
      onClick={() => {
        const title = document.title
        window.addEventListener('afterprint', () => (document.title = title), { once: true })
        document.title = fileName
        window.print()
      }}
    >
      Print / Save PDF
    </button>
  )
}
