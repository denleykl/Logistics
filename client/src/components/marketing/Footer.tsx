const LINKS = ['Privacy Policy', 'Terms', 'Careers']

export default function Footer() {
  return (
    <footer className="px-8 md:px-16 py-10 bg-[var(--color-navy-darker)] border-t border-white/[0.08]">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div>
          <span className="font-display text-white font-bold tracking-widest text-sm uppercase">
            Logistics
          </span>
          <p className="text-xs mt-1 text-[var(--color-slate-muted)]">
            © 2026 Logistics Pty Ltd. All rights reserved.
          </p>
        </div>
        <div className="flex gap-8">
          {LINKS.map((link) => (
            <a
              key={link}
              href="#"
              className="font-display text-xs uppercase tracking-wider text-[var(--color-slate-muted)] hover:text-[var(--color-amber)] focus-visible:text-[var(--color-amber)] focus-visible:outline-none transition-colors"
            >
              {link}
            </a>
          ))}
        </div>
      </div>
    </footer>
  )
}
