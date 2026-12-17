import type { ShowcaseInput } from '../src/settings'

/**
 * YOUR PROOF. Past jobs, what clients say, and how you check your machines.
 *
 * Everything here starts empty, and a part with nothing in it does not appear on the website at all. Fill in
 * one entry and its part shows up. Take the last one out and it disappears again.
 *
 * Only put real jobs here, and words that the client has agreed you may publish under their name.
 *
 * Photos and documents can be:
 *   - a file in Client/public/showcase/ (make the folder), written as '/showcase/jcb-ruiru.jpg'
 *   - an address that starts with https://
 * Use small letters, numbers and dashes in file names. Photos look best about 1200 pixels wide, 4:3.
 */
export const showcase: ShowcaseInput = {
  /**
   * On the homepage. Newest first.
   *   { title: 'Trenching for a water line', place: 'Ruiru', period: 'March 2026', machine: 'JCB 3CX', photo: '/showcase/jcb-ruiru.jpg' },
   */
  deploymentsTitle: 'Recent deployments',
  deployments: [],

  /**
   * On the homepage. `role` and `company` can be left out.
   *   { quote: 'What they said, word for word.', name: 'Their name', role: 'Site manager', company: 'Their company' },
   */
  testimonialsTitle: 'What our clients say',
  testimonials: [],

  /**
   * On the homepage: your yard, your inspection sheets, your service bay. `photo` and `document` can be left out.
   *   { title: 'Checked before every delivery', text: 'What you check, and who signs.', photo: '/showcase/yard.jpg', document: '/showcase/inspection-sheet.pdf' },
   */
  yardTitle: 'See how we check every machine',
  yard: [],

  /**
   * On the fleet page, by registration or asset code. Every line can be left out. These come on top of
   * what you enter in /staff, and replace a photo or a line there that says the same thing.
   *   'KHMA 318C': { photo: '/showcase/khma-318c.jpg', year: 2021, operatingWeight: '8,070 kg', attachments: '600 mm and 900 mm buckets', specSheet: '/showcase/jcb-3cx.pdf' },
   */
  machines: {},
}
