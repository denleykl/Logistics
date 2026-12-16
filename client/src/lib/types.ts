export interface Service {
  label: string
  title: string
  desc: string
}

export interface Stat {
  value: string
  unit: string
  label: string
}

export interface Testimonial {
  quote: string
  name: string
  role: string
}

export interface Vehicle {
  type: string
  count: string
  payload: string
  use: string
  img: string
}

export interface CoverageZone {
  zone: string
  turnaround: string
  radius: string
}
