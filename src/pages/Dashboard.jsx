import { useEffect, useRef, useState } from 'react'
import { useStatsThisMonth } from '../hooks/useStatsThisMonth'
import { useBookingsStore } from '../store/bookings'
import { formatTodaySk } from '../utils/format'
import { getNameDay } from '../utils/meniny'
import MobileHeader from '../components/layout/MobileHeader'
import BottomNav from '../components/layout/BottomNav'
import BookingModal from '../components/BookingModal'
import NavGrid from '../components/dashboard/NavGrid'
import UpcomingEvents from '../components/dashboard/UpcomingEvents'
import PendingSettlements from '../components/dashboard/PendingSettlements'
import ExpectedDeposits from '../components/dashboard/ExpectedDeposits'
import ReceivedDeposits from '../components/dashboard/ReceivedDeposits'
import DeletedBookings from '../components/dashboard/DeletedBookings'
import RecentlyAdded from '../components/dashboard/RecentlyAdded'
import { useScrollRestore } from '../hooks/useScrollRestore'
import DaySummary from '../components/dashboard/DaySummary'

// Jednotný dashboard pre mobil, tablet aj desktop – bez bočného menu,
// obsah v jednom stĺpci so 4 veľkými farebnými tlačidlami.
export default function Dashboard() {
  const { data: stats } = useStatsThisMonth()
  const meniny = getNameDay()

  // Klik na položku v blokoch otvorí modál „Upraviť rezerváciu" (> 14 dní pred
  // akciou, inak detail rezervácie — hooks/useOpenBooking);
  // po jeho zatvorení (uloženie / zmazanie) sa bloky načítajú nanovo.
  const modalState = useBookingsStore(s => s.modalState)
  const [refreshKey, setRefreshKey] = useState(0)
  const prevModal = useRef(modalState)
  useEffect(() => {
    if (prevModal.current !== null && modalState === null) setRefreshKey(k => k + 1)
    prevModal.current = modalState
  }, [modalState])

  // Návrat „Späť" z detailu rezervácie → rovnaké miesto (bloky sa načítavajú
  // samostatne — obnova chvíľu skúša, kým stránka nie je dosť vysoká)
  useScrollRestore('dashboard:scroll', true)

  return (
    <div className="flex flex-col min-h-screen bg-white">
      <MobileHeader />

      <div className="w-full max-w-2xl xl:max-w-5xl mx-auto flex-1 flex flex-col">
        {/* 1. Dátum */}
        <p className="px-[18px] pt-3 text-[13px] capitalize" style={{ color: '#8aaabb' }}>
          {formatTodaySk()}
        </p>

        {/* 2. Meniny */}
        {meniny && (
          <p className="px-[18px] pt-0.5 pb-1 text-[12px]" style={{ color: '#b0c4cc' }}>
            Dnes má meniny{' '}
            <span className="font-semibold" style={{ color: '#6a8898' }}>{meniny}</span>
          </p>
        )}

        {/* 3. Veľké tlačidlá */}
        <NavGrid stats={stats} />

        {/* 4.–8. Desktop: vľavo akcie na vyúčtovanie, najbližšie akcie a pod nimi sumár jedál; vpravo zálohy, posledné
            pridané a úplne dole posledné vymazané. Mobil/tablet: pod sebou v jednom
            stĺpci, sumár jedál úplne naspodu (pravý stĺpec cez dva riadky mriežky). */}
        <div className="px-4 pb-2 grid grid-cols-1 xl:grid-cols-2 xl:grid-rows-[auto_1fr] gap-2 items-start">
          <div className="min-w-0 flex flex-col gap-2">
            {/* Akcie na vyúčtovanie (admin) — len keď nejaké sú */}
            <PendingSettlements refreshKey={refreshKey} />
            <UpcomingEvents refreshKey={refreshKey} />
          </div>
          <div className="min-w-0 flex flex-col gap-2 xl:row-span-2">
            <ReceivedDeposits refreshKey={refreshKey} />
            <RecentlyAdded refreshKey={refreshKey} />
            <ExpectedDeposits refreshKey={refreshKey} />
            <DeletedBookings refreshKey={refreshKey} />
          </div>
          <div className="min-w-0">
            <DaySummary refreshKey={refreshKey} />
          </div>
        </div>

        <div className="flex-1" />
      </div>

      {/* Spodná navigácia len na mobile/tablete */}
      <div className="xl:hidden">
        <BottomNav />
      </div>

      <BookingModal />
    </div>
  )
}
