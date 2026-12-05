import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import RequiredLabel from '@/components/common/RequiredLabel'
import { Button } from '@/components/ui/button'
import api, { getApiErrorMessage } from '@/lib/api'
import { toast } from '@/hooks/use-toast'

function suggestSlug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 50)
}

const defaultForm = {
  slug: '',
  name: '',
  name_hindi: '',
  address: '',
  phone: '',
  email: '',
  receipt_prefix: '',
  current_fy: '2025-26',
  primary_color: '#FF6B00',
  secondary_color: '#7B1C1C',
  admin_name: '',
  admin_username: '',
  admin_password: '',
  admin_password_confirm: '',
  invoice_amount: '',
  payment_received: '',
  amc_amount: '',
  amc_start: '',
  amc_end: '',
  due_date: '',
  payment_mode: 'NEFT',
  payment_reference: '',
  billing_notes: '',
}

export default function OnboardTrust() {
  const navigate = useNavigate()
  const [form, setForm] = useState(defaultForm)
  const [saving, setSaving] = useState(false)

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (form.admin_password !== form.admin_password_confirm) {
      toast({ title: 'Passwords do not match', variant: 'destructive' })
      return
    }
    const invoice = form.invoice_amount === '' ? 0 : Number(form.invoice_amount)
    const received = form.payment_received === '' ? 0 : Number(form.payment_received)
    if (received > invoice) {
      toast({ title: 'Payment received cannot be more than the invoice', variant: 'destructive' })
      return
    }
    if (invoice - received > 0 && !form.due_date) {
      toast({ title: 'Enter a due date for the remaining balance', variant: 'destructive' })
      return
    }
    if ((form.amc_start && !form.amc_end) || (!form.amc_start && form.amc_end)) {
      toast({ title: 'Enter both AMC start and end dates', variant: 'destructive' })
      return
    }

    setSaving(true)
    try {
      const payload = {
        slug: form.slug.trim().toLowerCase(),
        name: form.name.trim(),
        name_hindi: form.name_hindi.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        receipt_prefix: form.receipt_prefix.trim().toUpperCase(),
        current_fy: form.current_fy.trim(),
        primary_color: form.primary_color,
        secondary_color: form.secondary_color,
        admin_name: form.admin_name.trim(),
        admin_username: form.admin_username.trim().toLowerCase(),
        admin_password: form.admin_password,
        invoice_amount: invoice,
        payment_received: received,
        amc_amount: form.amc_amount === '' ? 0 : Number(form.amc_amount),
        amc_start: form.amc_start,
        amc_end: form.amc_end,
        due_date: form.due_date,
        payment_mode: form.payment_mode,
        payment_reference: form.payment_reference.trim(),
        billing_notes: form.billing_notes.trim(),
      }
      const { data } = await api.post('/platform/trusts', payload)
      toast({
        title: 'Trust onboarded',
        description: `${data.trust.name} — admin login: ${data.admin_user.username}`,
      })
      navigate(`/platform/trusts/${data.trust.id}/users`)
    } catch (err) {
      toast({ title: 'Onboarding failed', description: getApiErrorMessage(err), variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Onboard new trust"
        mobileTitle="Onboard"
        description="Create a new temple trust / NGO tenant and its first administrator login."
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Trust details</CardTitle>
            <CardDescription>Basic profile used in receipts and admin branding.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <RequiredLabel htmlFor="name">Trust name (English)</RequiredLabel>
              <Input
                id="name"
                value={form.name}
                onChange={(e) => {
                  const name = e.target.value
                  setForm((f) => ({
                    ...f,
                    name,
                    slug: f.slug || suggestSlug(name),
                  }))
                }}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <RequiredLabel htmlFor="slug">Subdomain slug</RequiredLabel>
              <Input
                id="slug"
                value={form.slug}
                onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                placeholder="temple-name-city"
                required
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Login URL: {form.slug || 'slug'}.yourdomain.com/admin/login (configure TENANT_BASE_DOMAIN on server)
              </p>
            </div>
            <div className="sm:col-span-2">
              <RequiredLabel htmlFor="name_hindi">Trust name (Hindi)</RequiredLabel>
              <Input id="name_hindi" value={form.name_hindi} onChange={(e) => set('name_hindi', e.target.value)} required />
            </div>
            <div className="sm:col-span-2">
              <RequiredLabel htmlFor="address">Address</RequiredLabel>
              <Input id="address" value={form.address} onChange={(e) => set('address', e.target.value)} required />
            </div>
            <div>
              <RequiredLabel htmlFor="phone">Phone (10 digits)</RequiredLabel>
              <Input id="phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} maxLength={10} required />
            </div>
            <div>
              <RequiredLabel optional htmlFor="email">Email</RequiredLabel>
              <Input id="email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
            </div>
            <div>
              <RequiredLabel htmlFor="receipt_prefix">Receipt prefix</RequiredLabel>
              <Input
                id="receipt_prefix"
                value={form.receipt_prefix}
                onChange={(e) => set('receipt_prefix', e.target.value.toUpperCase())}
                placeholder="SSSM"
                maxLength={10}
                required
              />
            </div>
            <div>
              <RequiredLabel htmlFor="current_fy">Financial year</RequiredLabel>
              <Input id="current_fy" value={form.current_fy} onChange={(e) => set('current_fy', e.target.value)} placeholder="2025-26" required />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">First admin user</CardTitle>
            <CardDescription>This person can log in to the trust ERP and add more users later.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <RequiredLabel htmlFor="admin_name">Full name</RequiredLabel>
              <Input id="admin_name" value={form.admin_name} onChange={(e) => set('admin_name', e.target.value)} required />
            </div>
            <div>
              <RequiredLabel htmlFor="admin_username">Username</RequiredLabel>
              <Input
                id="admin_username"
                value={form.admin_username}
                onChange={(e) => set('admin_username', e.target.value.toLowerCase())}
                placeholder="admin"
                required
              />
            </div>
            <div />
            <div>
              <RequiredLabel htmlFor="admin_password">Password</RequiredLabel>
              <Input
                id="admin_password"
                type="password"
                value={form.admin_password}
                onChange={(e) => set('admin_password', e.target.value)}
                required
              />
              <p className="mt-1 text-xs text-muted-foreground">Min 8 chars, 1 uppercase, 1 number</p>
            </div>
            <div>
              <RequiredLabel htmlFor="admin_password_confirm">Confirm password</RequiredLabel>
              <Input
                id="admin_password_confirm"
                type="password"
                value={form.admin_password_confirm}
                onChange={(e) => set('admin_password_confirm', e.target.value)}
                required
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Invoice and AMC</CardTitle>
            <CardDescription>
              Partial payment is allowed at activation. If a balance remains, set the due date. The tenant admin gets a reminder 5 days before the due date and can skip it to keep working. The trust deactivates 5 days after the due date if the balance is still unpaid.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <RequiredLabel optional htmlFor="invoice_amount">Invoice amount</RequiredLabel>
              <Input id="invoice_amount" type="number" min="0" step="0.01" value={form.invoice_amount} onChange={(e) => set('invoice_amount', e.target.value)} />
            </div>
            <div>
              <RequiredLabel optional htmlFor="payment_received">Payment received now</RequiredLabel>
              <Input id="payment_received" type="number" min="0" step="0.01" value={form.payment_received} onChange={(e) => set('payment_received', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="payment_mode">Payment mode</Label>
              <select
                id="payment_mode"
                className="flex h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                value={form.payment_mode}
                onChange={(e) => set('payment_mode', e.target.value)}
              >
                {['NEFT', 'UPI', 'CASH', 'RTGS', 'CHEQUE', 'ONLINE'].map((mode) => (
                  <option key={mode} value={mode}>{mode}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="payment_reference">Payment reference</Label>
              <Input id="payment_reference" value={form.payment_reference} onChange={(e) => set('payment_reference', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="due_date">Balance due date</Label>
              <Input id="due_date" type="date" value={form.due_date} onChange={(e) => set('due_date', e.target.value)} />
            </div>
            <div>
              <RequiredLabel optional htmlFor="amc_amount">AMC amount</RequiredLabel>
              <Input id="amc_amount" type="number" min="0" step="0.01" value={form.amc_amount} onChange={(e) => set('amc_amount', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="amc_start">AMC start</Label>
              <Input id="amc_start" type="date" value={form.amc_start} onChange={(e) => set('amc_start', e.target.value)} />
            </div>
            <div>
              <Label htmlFor="amc_end">AMC end</Label>
              <Input id="amc_end" type="date" value={form.amc_end} onChange={(e) => set('amc_end', e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="billing_notes">Billing notes</Label>
              <Input id="billing_notes" value={form.billing_notes} onChange={(e) => set('billing_notes', e.target.value)} />
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={saving}>
            {saving ? 'Creating…' : 'Create trust & admin'}
          </Button>
          <Button type="button" variant="outline" asChild>
            <Link to="/platform">Cancel</Link>
          </Button>
        </div>
      </form>
    </div>
  )
}
