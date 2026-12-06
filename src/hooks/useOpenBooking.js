import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useBookingsStore } from '../store/bookings'
import { opensInDetail } from '../lib/bookingPhase'

// Otvorenie rezervácie podľa fázy akcie (lib/bookingPhase): viac ako 14 dní
// pred akciou modál „Editovať rezerváciu", bližšie, v deň akcie a po nej
// rovno detail rezervácie.
//   openBooking(id, date, modalBooking?) — modalBooking = hotový objekt pre
//   modál (Diary toFrontend); bez neho si modál načíta rezerváciu podľa id.
//   Bez dátumu → modál.
export function useOpenBooking() {
  const navigate      = useNavigate()
  const openEditModal = useBookingsStore(s => s.openEditModal)
  const openEditById  = useBookingsStore(s => s.openEditById)

  return useCallback((id, date, modalBooking) => {
    if (opensInDetail(date)) navigate(`/booking/${id}`)
    else if (modalBooking) openEditModal(modalBooking)
    else openEditById(id)
  }, [navigate, openEditModal, openEditById])
}
