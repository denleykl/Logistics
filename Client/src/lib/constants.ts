import type { Service, Stat, Testimonial, Vehicle, CoverageZone } from './types'

export const NAV_LINKS = ['Services', 'About', 'Fleet', 'Coverage', 'Contact']

export const SERVICES: Service[] = [
  {
    label: '01',
    title: 'Last-Mile Delivery',
    desc: 'Same-day and next-day delivery within the metro area. Real-time tracking from depot to doorstep.',
  },
  {
    label: '02',
    title: 'Freight Forwarding',
    desc: 'Full truckload and LTL freight handled across regional routes. Competitive rates, reliable schedules.',
  },
  {
    label: '03',
    title: 'Warehousing',
    desc: '24,000 sq ft of secure, climate-controlled storage with inventory management and order fulfillment.',
  },
  {
    label: '04',
    title: 'Express Courier',
    desc: 'Time-sensitive documents and parcels delivered within hours. GPS-tracked, signature-confirmed.',
  },
]

export const STATS: Stat[] = [
  { value: '18', unit: 'YRS', label: 'In operation' },
  { value: '47', unit: 'VEH', label: 'Fleet size' },
  { value: '99.2', unit: '%', label: 'On-time rate' },
  { value: '340+', unit: 'CLI', label: 'Active clients' },
]

export const TESTIMONIALS: Testimonial[] = [
  {
    quote:
      "Logistics handles our entire regional distribution. Reliable, transparent, and they actually pick up the phone.",
    name: 'Sandra Mwangi',
    role: 'Operations Director, Capstone Foods',
  },
  {
    quote:
      "Switched from a national carrier three years ago and haven't looked back. Local knowledge makes a real difference.",
    name: 'Tom Brecker',
    role: 'Logistics Manager, Halyard Building Supplies',
  },
  {
    quote:
      "Their warehousing setup saved us when we needed overflow space fast. Flexible and professional.",
    name: 'Priya Chetty',
    role: 'Supply Chain Lead, Fenwick Medical',
  },
]

export const VEHICLES: Vehicle[] = [
  { type: 'Cargo Vans', count: '14', payload: '1,200 kg', use: 'Urban parcels & courier', img: 'photo-1695222833131-54ee679ae8e5' },
  { type: 'Box Trucks', count: '19', payload: '5,000 kg', use: 'Local distribution', img: 'photo-1592838064575-70ed626d3a0e' },
  { type: 'Semi Trucks', count: '14', payload: '22,000 kg', use: 'Regional freight', img: 'photo-1565793298595-6a879b1d9492' },
]

export const COVERAGE_ZONES: CoverageZone[] = [
  { zone: 'Metro Core', turnaround: 'Same day', radius: '0–40 km' },
  { zone: 'Inner Region', turnaround: 'Next day', radius: '40–120 km' },
  { zone: 'Outer Region', turnaround: '1–2 days', radius: '120–250 km' },
]

export const CONTACT_INFO = [
  { icon: '☎', label: 'Phone', value: '+1 (555) 082-4910' },
  { icon: '✉', label: 'Email', value: 'dispatch@logistics.com' },
  { icon: '⊙', label: 'Address', value: '14 Industrial Park, Unit 7' },
]
