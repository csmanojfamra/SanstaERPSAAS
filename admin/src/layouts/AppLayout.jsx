import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import Sidebar from '@/components/layout/Sidebar'
import Topbar from '@/components/layout/Topbar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import api from '@/lib/api'
import { useAuthStore } from '@/store/useAuthStore'
import { formatCurrency } from '@/utils/formatters'

function BillingReminder() {
  const user = useAuthStore((state) => state.user)
  const [notice, setNotice] = useState(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!user || user.is_platform_admin) return undefined
    let cancelled = false
    api.get('/billing/notice').then(({ data }) => {
      if (cancelled || !data.notice) return
      setNotice(data.notice)
      const key = `billing-skip-${data.notice.due_date}-${data.notice.remaining}`
      if (!sessionStorage.getItem(key)) setOpen(true)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [user])

  if (!notice) return null

  const skip = () => {
    sessionStorage.setItem(`billing-skip-${notice.due_date}-${notice.remaining}`, '1')
    setOpen(false)
  }

  return (
    <>
      <div className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
        Balance {formatCurrency(notice.remaining)} is due on {notice.due_date}. The account deactivates on {notice.deactivate_on} if it stays unpaid.
      </div>
      <Dialog open={open} onOpenChange={(next) => { if (!next) skip() }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Payment reminder</DialogTitle>
          </DialogHeader>
          <p className="text-sm">{notice.message}</p>
          <div className="flex justify-end">
            <Button type="button" onClick={skip}>Skip and continue</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export default function AppLayout() {
  return (
    <div className="flex min-h-screen bg-cream">
      <aside className="hidden w-[260px] shrink-0 lg:block">
        <div className="fixed h-full w-[260px]">
          <Sidebar />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 overflow-x-hidden overflow-y-auto p-3 sm:p-4 md:p-6">
          <BillingReminder />
          <Outlet />
        </main>
      </div>
    </div>
  )
}
