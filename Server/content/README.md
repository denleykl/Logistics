# Settings

Everything a company changes to make this project its own is in this folder.

| File | What it holds |
|---|---|
| `business.ts` | Name, contacts, yard, opening hours, payment details, booking prefix |
| `rules.ts` | VAT, hire lengths, payment hold, reminders, the live agreement |
| `copy.ts` | The text of the homepage and the fleet page, machine type and status names, the WhatsApp greeting |
| `brand.ts` | Colours and logo mark, for the website, emails, PDFs and browser icon |
| `showcase.ts` | Past jobs, client quotes, yard and inspection proof, extra machine details. Empty parts stay off the website |
| `agreements/` | The Dry-Lease Agreement, one locked file per version |

**After a change**, restart the server. `npm run dev` does it for you when you save one of
the `.ts` files, but not when you change an agreement. In production, run `npm run build` first. The website
follows after about a minute. The first person to open a page after that may still get the old one, and the
next gets the new one. Quotes, emails and SMS are always up to date. If a value is wrong, the server does not start and tells you which one.

**Starting a new company:** fill in `business.ts` and set `demo: false`, go through `rules.ts`, set your colours
in `brand.ts`, read `copy.ts` for anything that is not true of you, and have an
advocate approve your agreement before it goes live.

**Passwords and keys** (database, email, SMS) are never kept here. They go in `Server/.env`.

**Payment details** go in `business.ts`, or in `Server/.env` if you would rather not keep them in Git.
They are deliberately not editable from `/staff`.
