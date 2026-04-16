import { useState, useCallback, type Dispatch, type SetStateAction } from 'react'
import axios, { type AxiosError } from 'axios'
import toast from 'react-hot-toast'
import type { BoidRecord, PersistedBoidStatus } from '../lib/storage'

export interface CompanyOption {
  id: string
  name: string
}

const apiBase = () => import.meta.env.VITE_API_URL ?? 'http://localhost:3001/api'

// Create an axios instance with defaults
const api = axios.create({
  baseURL: apiBase(),
  timeout: 60_000,
  headers: { 'Content-Type': 'application/json' },
})

interface CheckSingleResponse {
  success?: boolean
  message?: string
  error?: string
  isCaptchaError?: boolean
  captchaBase64?: string
  boid?: string
}

/**
 * Orchestrates GET /init, sequential POST /check-single, and captcha refresh.
 * BOID rows (status, attempts) are updated via setBoids — persisted in App + localStorage.
 */
export function useQueueManager(
  boids: BoidRecord[],
  setBoids: Dispatch<SetStateAction<BoidRecord[]>>,
  selectedCompanyId: string,
  listenCaptchaNetwork = false
) {
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [companies, setCompanies] = useState<CompanyOption[]>([])
  const [listenActive, setListenActive] = useState(false)
  const [isSessionLoading, setIsSessionLoading] = useState(false)
  const [captchaBase64, setCaptchaBase64] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [captchaError, setCaptchaError] = useState('')
  const [isChecking, setIsChecking] = useState(false)
  const [currentIndex, setCurrentIndex] = useState(-1)

  const refreshCaptcha = useCallback(async (sid: string) => {
    setCaptchaBase64('')
    try {
      const { data } = await api.post('/refresh-captcha', { sessionId: sid })
      if (data.captchaBase64) setCaptchaBase64(data.captchaBase64)
    } catch (e) {
      const msg = (e as AxiosError<{ error?: string }>)?.response?.data?.error || 'Refresh failed'
      console.error('[refreshCaptcha]', msg)
      toast.error('Captcha refresh failed')
    }
  }, [])

  const initSession = useCallback(async () => {
    setIsSessionLoading(true)
    const loadingToast = toast.loading('Starting CDSC session…')
    try {
      const q = listenCaptchaNetwork ? '?listenCaptcha=1' : ''
      const { data } = await api.get(`/init${q}`)
      if (!data.sessionId) {
        throw new Error(data.error || data.message || 'Init failed')
      }
      setSessionId(data.sessionId)
      setListenActive(Boolean(data.listenCaptchaNetwork))
      setCaptchaBase64(data.captchaBase64 ?? '')
      setCompanies(Array.isArray(data.companies) ? data.companies : [])
      toast.success(`Session ready — ${(data.companies || []).length} companies loaded`, { id: loadingToast })
    } catch (e) {
      const msg = (e as AxiosError<{ error?: string; message?: string }>)?.response?.data?.error
        || (e instanceof Error ? e.message : 'Could not reach the API')
      console.error('[initSession]', msg)
      toast.error(msg, { id: loadingToast })
    } finally {
      setIsSessionLoading(false)
    }
  }, [listenCaptchaNetwork])

  const effectiveCompanyId =
    selectedCompanyId || companies[0]?.id || ''

  const openBulkCheck = useCallback(() => {
    if (!sessionId || boids.length === 0 || !effectiveCompanyId) return
    setBoids((prev) =>
      prev.map((b) => ({
        ...b,
        status: 'pending' as PersistedBoidStatus,
        lastMessage: undefined,
      }))
    )
    setCurrentIndex(0)
    setCaptchaError('')
    setIsModalOpen(true)
    void refreshCaptcha(sessionId)
  }, [sessionId, boids.length, effectiveCompanyId, refreshCaptcha, setBoids])

  const closeModal = useCallback(() => {
    setIsModalOpen(false)
    setCaptchaError('')
    setCurrentIndex(-1)
  }, [])

  const submitCaptcha = useCallback(
    async (code: string) => {
      const sid = sessionId
      if (!sid) return
      const idx = currentIndex
      if (idx < 0 || idx >= boids.length) return
      const item = boids[idx]

      setIsChecking(true)
      setCaptchaError('')

      setBoids((prev) =>
        prev.map((b) => (b.boid === item.boid ? { ...b, attempts: b.attempts + 1 } : b))
      )

      const patchBoid = (status: PersistedBoidStatus, message: string) => {
        setBoids((prev) =>
          prev.map((b) =>
            b.boid === item.boid ? { ...b, status, lastMessage: message } : b
          )
        )
      }

      const advanceOrClose = async () => {
        const nextIdx = idx + 1
        if (nextIdx < boids.length) {
          setCurrentIndex(nextIdx)
          setCaptchaError('')
          await refreshCaptcha(sid)
        } else {
          setIsModalOpen(false)
          setCurrentIndex(-1)
          setCaptchaError('')
          toast.success('All BOIDs checked!')
        }
      }

      try {
        const { data } = await api.post<CheckSingleResponse>('/check-single', {
          sessionId: sid,
          companyShareId: effectiveCompanyId,
          boid: item.boid,
          captcha: code,
        })

        if (data.captchaBase64) setCaptchaBase64(data.captchaBase64)

        if (data.isCaptchaError) {
          patchBoid('pending', data.message || 'Wrong captcha')
          setCaptchaError('Incorrect captcha, try again.')
          if (!data.captchaBase64) await refreshCaptcha(sid)
          return
        }

        if (data.success) {
          patchBoid('allotted', data.message || 'Allotted')
          toast.success(`${item.name}: Allotted! 🎉`)
          await advanceOrClose()
          return
        }

        const msg = (data.message || data.error || '').toLowerCase()
        if (msg.includes('not allotted')) {
          patchBoid('not_allotted', data.message || data.error || 'Not allotted')
          toast(`${item.name}: Not allotted`, { icon: '❌' })
          await advanceOrClose()
          return
        }

        patchBoid('error', data.message || data.error || 'Check failed')
        toast.error(`${item.name}: ${data.message || 'Check failed'}`)
        await advanceOrClose()
      } catch {
        setCaptchaError('Network error. Try again when the connection is stable.')
        toast.error('Network error during check')
        setBoids((prev) =>
          prev.map((b) =>
            b.boid === item.boid ? { ...b, lastMessage: 'Network error' } : b
          )
        )
      } finally {
        setIsChecking(false)
      }
    },
    [
      sessionId,
      currentIndex,
      boids,
      effectiveCompanyId,
      refreshCaptcha,
      setBoids,
    ]
  )

  const modalHeadline =
    currentIndex >= 0 && currentIndex < boids.length
      ? `Checking BOID: ${boids[currentIndex].name} (${boids[currentIndex].boid}) — Progress: ${currentIndex + 1}/${boids.length}`
      : ''

  return {
    sessionId,
    companies,
    listenCaptchaNetworkActive: listenActive,
    isSessionLoading,
    captchaBase64,
    isModalOpen,
    captchaError,
    isChecking,
    currentIndex,
    modalHeadline,
    initSession,
    openBulkCheck,
    closeModal,
    submitCaptcha,
    onRefreshCaptcha: () => {
      if (sessionId) void refreshCaptcha(sessionId)
    },
  }
}
