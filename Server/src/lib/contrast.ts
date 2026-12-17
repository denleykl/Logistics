import type { Brand } from '../settings'

type Colours = Brand['colours']

/** How bright a colour looks, from 0 to 1 (WCAG relative luminance). */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/** Text and what it is read on, as the pages use them. */
const PAIRS: [text: keyof Colours | 'white', on: keyof Colours | 'white'][] = [
  ['ink', 'accent'], ['ink', 'accentPress'], ['accentInk', 'accent'], ['accentText', 'white'], ['accentText', 'accentWash'],
  ['white', 'ink'], ['white', 'charcoal'], ['faint', 'ink'], ['ink', 'paper'], ['muted', 'white'], ['muted', 'paper'], ['muted', 'fog'],
  ['white', 'good'], ['good', 'goodWash'], ['white', 'bad'], ['bad', 'badWash'],
]

/** Pairs below 4.5 to 1, the usual minimum for text that people with weak sight can read. */
export function contrastProblems(colours: Colours): string[] {
  const of = (name: keyof Colours | 'white') => (name === 'white' ? '#ffffff' : colours[name])
  return PAIRS.flatMap(([text, on]) => {
    const ratio = contrast(of(text), of(on))
    return ratio < 4.5 ? [`In content/brand.ts, "${text}" text on "${on}" is hard to read: ${ratio.toFixed(1)} to 1, and it needs 4.5. Make one of them lighter or darker.`] : []
  })
}
