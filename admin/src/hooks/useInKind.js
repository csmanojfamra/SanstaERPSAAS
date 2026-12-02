import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { useAuthStore } from '@/store/useAuthStore'

export function useStockItems(includeInactive = false) {
  return useQuery({
    queryKey: ['inkind-items', includeInactive],
    queryFn: async () => {
      const { data } = await api.get('/inkind/items', {
        params: includeInactive ? { include_inactive: '1' } : undefined,
      })
      return data
    },
  })
}

export function useInKindReceipt(id) {
  return useQuery({
    queryKey: ['inkind-receipt', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const { data } = await api.get(`/inkind/receipts/${id}`)
      return data.receipt
    },
  })
}

export function useInKindReceipts(params) {
  return useQuery({
    queryKey: ['inkind-receipts', params],
    queryFn: async () => {
      const { data } = await api.get('/inkind/receipts', { params })
      return data
    },
  })
}

export function useStockReport() {
  return useQuery({
    queryKey: ['inkind-stock-report'],
    queryFn: async () => {
      const { data } = await api.get('/inkind/stock-report')
      return data
    },
  })
}

export function useStockMovements(params, options = {}) {
  return useQuery({
    queryKey: ['inkind-movements', params],
    enabled: options.enabled !== false,
    queryFn: async () => {
      const { data } = await api.get('/inkind/movements', { params })
      return data
    },
  })
}

export async function downloadInKindReceipt(id, receiptNumber) {
  const token = useAuthStore.getState().token
  const response = await fetch(`/api/v1/inkind/receipts/${id}/pdf`, {
    headers: {
      Authorization: token ? `Bearer ${token}` : '',
      Accept: 'application/pdf',
    },
  })
  if (!response.ok) {
    let message = 'Could not download receipt'
    const contentType = response.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      try {
        const body = await response.json()
        message = body.message || message
      } catch {
        /* ignore */
      }
    }
    throw new Error(message)
  }
  const buffer = await response.arrayBuffer()
  const blob = new Blob([buffer], { type: 'application/pdf' })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${(receiptNumber || 'inkind-receipt').replace(/\//g, '-')}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.URL.revokeObjectURL(url)
}

export function useCreateStockItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await api.post('/inkind/items', payload)
      return data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inkind-items'] })
      qc.invalidateQueries({ queryKey: ['inkind-stock-report'] })
    },
  })
}

export function useCreateInKindReceipt() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await api.post('/inkind/receipts', payload)
      return data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inkind-receipts'] })
      qc.invalidateQueries({ queryKey: ['inkind-items'] })
      qc.invalidateQueries({ queryKey: ['inkind-stock-report'] })
      qc.invalidateQueries({ queryKey: ['inkind-movements'] })
    },
  })
}

export function useUtiliseStock() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (payload) => {
      const { data } = await api.post('/inkind/utilise', payload)
      return data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inkind-items'] })
      qc.invalidateQueries({ queryKey: ['inkind-stock-report'] })
      qc.invalidateQueries({ queryKey: ['inkind-movements'] })
    },
  })
}
