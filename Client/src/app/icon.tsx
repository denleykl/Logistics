import { readSite } from '@/lib/site'

export const size = { width: 32, height: 32 }
export const contentType = 'image/svg+xml'

/** The browser tab icon: the mark and colours from Server/content/brand.ts. */
export default async function Icon() {
  const site = await readSite()
  const mark = site && `<rect width="32" height="32" rx="5" fill="${site.brand.colours.ink}"/><svg x="3.2" y="3.2" width="25.6" height="25.6" viewBox="0 0 ${site.brand.mark.size} ${site.brand.mark.size}"><path fill="${site.brand.colours.accent}" d="${site.brand.mark.path}"/></svg>`
  return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${mark ?? ''}</svg>`, { headers: { 'Content-Type': contentType } })
}
