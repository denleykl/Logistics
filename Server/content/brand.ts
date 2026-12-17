/**
 * HOW YOU LOOK. The website, the staff pages, printed quotes, emails and the browser tab icon all take
 * their colours and mark from here. Write colours as #rrggbb. When it starts, the server warns you about
 * any pair below that would be hard to read.
 */
export const brand = {
  colours: {
    /** Your main colour: the top of the homepage, and the main buttons. Dark text goes on it, so keep it light or bright. */
    accent: '#ffb000',
    accentPress: '#e69c00', // the same, a little darker, under the mouse
    accentText: '#7d5200', // the same, dark enough to read on white
    accentInk: '#4a3300', // quiet text on the main colour
    accentWash: '#fff1cc', // a pale tint, behind notices

    ink: '#171d23', // text, the header and footer, dark buttons
    charcoal: '#252e37', // dark buttons under the mouse
    muted: '#55616d', // less important text
    faint: '#a9b4be', // less important text on dark
    line: '#d3dae0',
    fog: '#e8ecef',
    paper: '#f4f6f7', // the page itself

    // Green and red mean something (working, late), so they are best left alone.
    good: '#0a7a50',
    goodWash: '#d9f2e6',
    bad: '#b3231a',
    badWash: '#fbe3e0',
  },

  /**
   * Your mark: one SVG path in a square of this size. It stands next to your name in the main colour, and is
   * the icon in the browser tab. Emails show your name and colours without it, because Gmail and Outlook
   * remove SVG drawings.
   */
  mark: { size: 28, path: 'M2 2h24v15l-3 9-3-7-3 7-3-7-3 7-3-7-3 7-3-9z' },
}
