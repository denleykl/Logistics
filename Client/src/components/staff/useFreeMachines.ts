import { useEffect, useState } from 'react'
import { staffSend } from '@/lib/request'
import type { BookingDetail, BookingItem, FleetListItem } from '@/lib/types'

/** Machines of the same type that could take this one's place now. `options` is null while loading. */
export function useFreeMachines(booking: BookingDetail, item: BookingItem) {
  const [options, setOptions] = useState<FleetListItem[] | null>(null)
  const [loadError, setLoadError] = useState('')
  useEffect(() => {
    let current = true
    const taken = booking.items.filter((i) => i.itemStatus !== 'RETURNED').map((i) => i.fleetItem.id)
    staffSend<FleetListItem[]>('fleet').then(
      (fleet) => current && setOptions(fleet.filter((u) => u.category === item.fleetItem.category && !u.isBlacklisted && !u.lockedBy && !taken.includes(u.id))),
      (e: Error) => current && setLoadError(e.message),
    )
    return () => {
      current = false
    }
  }, [booking.items, item.fleetItem.category])
  return { options, loadError }
}
