import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import PageHeader from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import api, { getApiErrorMessage } from '@/lib/api'
import { toast } from '@/hooks/use-toast'
import { formatCurrency } from '@/utils/formatters'
import { useAuthStore } from '@/store/useAuthStore'

const MODES = ['NEFT', 'UPI', 'CASH', 'RTGS', 'CHEQUE', 'ONLINE']

function todayIso() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

async function downloadReceipt(trustId, payment) {
  const token = useAuthStore.getState().token
  const response = await fetch(`/api/v1/platform/trusts/${trustId}/payments/${payment.id}/pdf`, {
    headers: {
      Authorization: token ? `Bearer ${token}` : '',
      Accept: 'application/pdf',
    },
  })
  if (!response.ok) {
    let message = 'Could not download receipt'
    try {
      const body = await response.json()
      message = body.message || message
    } catch {
      /* ignore */
    }
    throw new Error(message)
  }
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${(payment.receipt_number || 'receipt').replace(/\//g, '-')}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export default function TrustBilling() {
  const { trustId } = useParams()
  const [trust, setTrust] = useState(null)
  const [billing, setBilling] = useState(null)
  const [form, setForm] = useState(null)
  const [payment, setPayment] = useState({
    amount: '',
    payment_date: todayIso(),
    payment_mode: 'NEFT',
    reference_no: '',
    notes: '',
  })
  const [saving, setSaving] = useState(false)
  const [receiving, setReceiving] = useState(false)

  const load = async () => {
    const { data } = await api.get(`/platform/trusts/${trustId}/billing`)
    setTrust(data.trust)
    setBilling(data.billing)
    setForm({
      invoice_amount: data.billing.invoice_amount ?? 0,
      amc_amount: data.billing.amc_amount ?? 0,
      amc_start: data.billing.amc_start || '',
      amc_end: data.billing.amc_end || '',
      due_date: data.billing.due_date || '',
      notes: data.billing.notes || '',
    })
  }

  useEffect(() => {
    load().catch((err) => {
      toast({ title: 'Could not load billing', description: getApiErrorMessage(err), variant: 'destructive' })
    })
  }, [trustId])

  const save = async (event) => {
    event.preventDefault()
    setSaving(true)
    try {
      const { data } = await api.put(`/platform/trusts/${trustId}/billing`, {
        ...form,
        invoice_amount: Number(form.invoice_amount || 0),
        amc_amount: Number(form.amc_amount || 0),
      })
      setBilling(data.billing)
      toast({ title: 'Billing updated' })
    } catch (err) {
      toast({ title: 'Could not save billing', description: getApiErrorMessage(err), variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const addPayment = async (event) => {
    event.preventDefault()
    setReceiving(true)
    try {
      const { data } = await api.post(`/platform/trusts/${trustId}/payments`, {
        ...payment,
        amount: Number(payment.amount),
      })
      setBilling(data.billing)
      setPayment({ amount: '', payment_date: todayIso(), payment_mode: 'NEFT', reference_no: '', notes: '' })
      toast({ title: 'Receipt saved', description: data.payment?.receipt_number })
    } catch (err) {
      toast({ title: 'Could not save receipt', description: getApiErrorMessage(err), variant: 'destructive' })
    } finally {
      setReceiving(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={trust ? `${trust.name} billing` : 'Billing'}
        description="Invoice, AMC, receipts, and the due date. A balance unpaid for 5 days after the due date deactivates the trust."
      />
      <Button variant="outline" asChild>
        <Link to="/platform">Back to trusts</Link>
      </Button>

      {form && billing ? (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Invoice</p><p className="text-xl font-semibold">{formatCurrency(billing.invoice_amount)}</p></CardContent></Card>
            <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Received</p><p className="text-xl font-semibold">{formatCurrency(billing.received)}</p></CardContent></Card>
            <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Remaining</p><p className="text-xl font-semibold">{formatCurrency(billing.remaining)}</p></CardContent></Card>
            <Card><CardContent className="pt-6"><p className="text-xs text-muted-foreground">Status</p><p className="text-xl font-semibold capitalize">{String(billing.status || '').replace('_', ' ')}</p></CardContent></Card>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Invoice and AMC</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Invoice amount</Label>
                  <Input type="number" min="0" step="0.01" value={form.invoice_amount} onChange={(e) => setForm({ ...form, invoice_amount: e.target.value })} required />
                </div>
                <div>
                  <Label>AMC amount</Label>
                  <Input type="number" min="0" step="0.01" value={form.amc_amount} onChange={(e) => setForm({ ...form, amc_amount: e.target.value })} required />
                </div>
                <div>
                  <Label>AMC start</Label>
                  <Input type="date" value={form.amc_start} onChange={(e) => setForm({ ...form, amc_start: e.target.value })} />
                </div>
                <div>
                  <Label>AMC end</Label>
                  <Input type="date" value={form.amc_end} onChange={(e) => setForm({ ...form, amc_end: e.target.value })} />
                </div>
                <div>
                  <Label>Balance due date</Label>
                  <Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
                  <p className="mt-1 text-xs text-muted-foreground">Required while a balance remains. Reminder starts 5 days before this date. Deactivation is 5 days after it.</p>
                </div>
                <div className="sm:col-span-2">
                  <Label>Notes</Label>
                  <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </div>
                <div>
                  <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save billing'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Record a receipt</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={addPayment} className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Amount</Label>
                  <Input type="number" min="0.01" step="0.01" value={payment.amount} onChange={(e) => setPayment({ ...payment, amount: e.target.value })} required />
                </div>
                <div>
                  <Label>Date</Label>
                  <Input type="date" value={payment.payment_date} onChange={(e) => setPayment({ ...payment, payment_date: e.target.value })} required />
                </div>
                <div>
                  <Label>Mode</Label>
                  <select className="flex h-9 w-full rounded-md border bg-transparent px-3 text-sm" value={payment.payment_mode} onChange={(e) => setPayment({ ...payment, payment_mode: e.target.value })}>
                    {MODES.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
                  </select>
                </div>
                <div>
                  <Label>Reference</Label>
                  <Input value={payment.reference_no} onChange={(e) => setPayment({ ...payment, reference_no: e.target.value })} />
                </div>
                <div className="sm:col-span-2">
                  <Label>Notes</Label>
                  <Input value={payment.notes} onChange={(e) => setPayment({ ...payment, notes: e.target.value })} />
                </div>
                <div>
                  <Button type="submit" disabled={receiving}>{receiving ? 'Saving…' : 'Save receipt'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Receipts</CardTitle></CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Receipt</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(billing.payments || []).length === 0 ? (
                    <TableRow><TableCell colSpan={5} className="text-muted-foreground">No receipts yet.</TableCell></TableRow>
                  ) : billing.payments.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <p className="font-medium">{row.receipt_number}</p>
                        <p className="text-xs text-muted-foreground">{row.reference_no || row.notes || ''}</p>
                      </TableCell>
                      <TableCell>{row.payment_date}</TableCell>
                      <TableCell>{row.payment_mode}</TableCell>
                      <TableCell className="text-right">{formatCurrency(row.amount)}</TableCell>
                      <TableCell className="text-right">
                        <Button type="button" size="sm" variant="outline" onClick={() => downloadReceipt(trustId, row).catch((err) => toast({ title: 'Download failed', description: err.message, variant: 'destructive' }))}>
                          PDF
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Loading billing…</p>
      )}
    </div>
  )
}
