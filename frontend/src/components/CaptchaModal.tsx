import { useState, useRef, useEffect, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { RefreshCw, X, Send, AlertTriangle, Volume2 } from 'lucide-react'
import { cn } from '../lib/cn'

import Tesseract from 'tesseract.js'

export interface CaptchaModalProps {
  isOpen: boolean
  onClose: () => void
  headline: string
  captchaBase64: string
  onSubmit: (code: string) => void
  onRefresh: () => void
  isChecking: boolean
  errorMessage: string
}

export function CaptchaModal({
  isOpen,
  onClose,
  headline,
  captchaBase64,
  onSubmit,
  onRefresh,
  isChecking,
  errorMessage,
}: CaptchaModalProps) {
  const [captchaCode, setCaptchaCode] = useState('')
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [speakHint, setSpeakHint] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const speakDigits = useCallback((digits: string) => {
    window.speechSynthesis.cancel()
    // Read each digit individually with pauses 
    const spokenText = digits.split('').join('. ')
    const utterance = new SpeechSynthesisUtterance(spokenText)
    utterance.rate = 0.6
    utterance.volume = 1
    utterance.onstart = () => setIsSpeaking(true)
    utterance.onend = () => setIsSpeaking(false)
    utterance.onerror = () => {
      setIsSpeaking(false)
      setSpeakHint('Could not play audio. Check your volume.')
    }
    // Chrome bug: speechSynthesis can pause indefinitely. Resume it.
    window.speechSynthesis.speak(utterance)
    const keepAlive = setInterval(() => {
      if (!window.speechSynthesis.speaking) { clearInterval(keepAlive); return }
      window.speechSynthesis.resume()
    }, 200)
    utterance.onend = () => { clearInterval(keepAlive); setIsSpeaking(false) }
  }, [])

  const preprocessAndOCR = useCallback(async (base64: string): Promise<string | null> => {
    return new Promise((resolve) => {
      const img = new Image()
      img.onload = async () => {
        try {
          // Draw to canvas and preprocess for better OCR
          const canvas = document.createElement('canvas')
          canvas.width = img.width * 3  // upscale 3x
          canvas.height = img.height * 3
          const ctx = canvas.getContext('2d')!
          
          // Upscale with sharp rendering
          ctx.imageSmoothingEnabled = false
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          
          // Convert to grayscale + high contrast threshold
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const data = imageData.data
          for (let i = 0; i < data.length; i += 4) {
            const gray = data[i] * 0.299 + data[i+1] * 0.587 + data[i+2] * 0.114
            // Strong threshold: anything below 140 becomes black, rest white
            const val = gray < 140 ? 0 : 255
            data[i] = val; data[i+1] = val; data[i+2] = val
          }
          ctx.putImageData(imageData, 0, 0)
          
          const processedDataUrl = canvas.toDataURL('image/png')
          const result = await Tesseract.recognize(processedDataUrl, 'eng', {
            tessedit_char_whitelist: '0123456789',
            tessedit_pageseg_mode: '7', // single line
          } as any)
          const digits = result.data.text.replace(/\D/g, '').slice(0, 5)
          resolve(digits.length >= 4 ? digits : null)
        } catch {
          resolve(null)
        }
      }
      img.onerror = () => resolve(null)
      img.src = `data:image/png;base64,${base64}`
    })
  }, [])

  const speakCaptcha = useCallback(async () => {
    if (!('speechSynthesis' in window)) {
      setSpeakHint('Speech synthesis not available in this browser.')
      return
    }

    setSpeakHint('')
    window.speechSynthesis.cancel()

    // Always try OCR on the captcha image first
    if (captchaBase64) {
      setIsAnalyzing(true)
      setSpeakHint('Reading captcha image...')
      const ocrDigits = await preprocessAndOCR(captchaBase64)
      setIsAnalyzing(false)
      
      if (ocrDigits) {
        setCaptchaCode(ocrDigits)
        setSpeakHint(`Detected: ${ocrDigits}`)
        speakDigits(ocrDigits)
        return
      }
    }

    // Fallback: read what the user typed
    if (captchaCode && captchaCode.length > 0) {
      setSpeakHint(`Reading your input: ${captchaCode}`)
      speakDigits(captchaCode)
      return
    }

    setSpeakHint('Could not read captcha. Type the digits manually.')
  }, [captchaCode, captchaBase64, preprocessAndOCR, speakDigits])

  const stopSpeaking = useCallback(() => {
    window.speechSynthesis?.cancel()
    setIsSpeaking(false)
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const t = window.setTimeout(() => inputRef.current?.focus(), 100)
    return () => window.clearTimeout(t)
  }, [isOpen, captchaBase64, isChecking])

  useEffect(() => {
    if (isOpen && !isChecking && inputRef.current) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 100)
      return () => window.clearTimeout(t)
    }
  }, [isChecking, isOpen])

  useEffect(() => {
    if (!isOpen) {
      stopSpeaking()
      setSpeakHint('')
    }
    return () => stopSpeaking()
  }, [isOpen, stopSpeaking])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (captchaCode.length === 5 && !isChecking) {
      onSubmit(captchaCode)
      setCaptchaCode('')
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-50 flex min-h-[100dvh] flex-col items-center justify-center p-4 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <motion.div
            role="presentation"
            className="absolute inset-0 bg-zinc-950/95 bg-grid-fade backdrop-blur-md"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={isChecking ? undefined : onClose}
          />

          <motion.div
            className="relative z-10 flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-700/50 bg-zinc-900/90 shadow-glow"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          >
            <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-4 sm:px-6">
              <div className="min-w-0 pr-2">
                <h3 className="text-base font-semibold tracking-tight text-white sm:text-lg">
                  Enter captcha
                </h3>
                <p className="mt-1 break-words text-xs leading-relaxed text-zinc-400 sm:text-sm">
                  {headline}
                </p>
              </div>
              {!isChecking && (
                <button
                  type="button"
                  onClick={onClose}
                  className="shrink-0 rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
                  aria-label="Close"
                >
                  <X size={20} />
                </button>
              )}
            </div>

            <div className="px-5 py-5 sm:px-6 sm:py-6">
              <AnimatePresence mode="wait">
                {errorMessage ? (
                  <motion.div
                    key="err"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mb-4 overflow-hidden"
                  >
                    <div className="flex items-start gap-3 rounded-xl border border-red-500/25 bg-red-950/40 p-3">
                      <AlertTriangle size={20} className="mt-0.5 shrink-0 text-red-400" />
                      <p className="text-left text-sm text-red-200">{errorMessage}</p>
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>

              <form onSubmit={handleSubmit}>
                <div className="flex flex-col items-center space-y-5">
                  <div className="relative rounded-xl border border-zinc-700/60 bg-zinc-950/50 p-3">
                    {captchaBase64 ? (
                      <motion.img
                        key={captchaBase64.slice(0, 32)}
                        src={`data:image/png;base64,${captchaBase64}`}
                        alt="CDSC captcha"
                        className="h-[52px] rounded-md object-cover"
                        initial={{ opacity: 0.5, filter: 'blur(4px)' }}
                        animate={{ opacity: 1, filter: 'blur(0px)' }}
                        transition={{ duration: 0.25 }}
                      />
                    ) : (
                      <div className="flex h-[52px] w-[140px] items-center justify-center text-sm text-zinc-500">
                        <RefreshCw size={18} className="mr-2 animate-spin" />
                        Loading…
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => onRefresh()}
                      disabled={isChecking}
                      className="absolute -right-2 -top-2 rounded-full border border-zinc-600 bg-zinc-800 p-2 shadow-lg transition-colors hover:bg-zinc-700 disabled:opacity-50"
                      title="Refresh captcha"
                    >
                      <RefreshCw
                        size={16}
                        className={cn('text-white', isChecking && 'animate-spin')}
                      />
                    </button>
                  </div>

                  <div className="flex w-full gap-2">
                    <input
                      ref={inputRef}
                      type="text"
                      inputMode="numeric"
                      maxLength={5}
                      value={captchaCode}
                      onChange={(e) => setCaptchaCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="5-digit code"
                      disabled={isChecking}
                      className="min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-950 py-3.5 text-center font-mono text-2xl tracking-[0.35em] text-white outline-none transition-[box-shadow,border-color] placeholder:text-zinc-600 focus:border-violet-500/60 focus:ring-2 focus:ring-violet-500/30 disabled:opacity-50"
                      autoComplete="off"
                    />
                      <button
                      type="button"
                      title={captchaCode ? "Listen to the digits you typed" : "Auto-detect and read aloud"}
                      onClick={() => (isSpeaking ? stopSpeaking() : speakCaptcha())}
                      disabled={isChecking || isAnalyzing}
                      className={cn(
                        'shrink-0 flex items-center justify-center w-[46px] rounded-xl border transition-colors disabled:opacity-50',
                        isSpeaking || isAnalyzing
                          ? 'border-cyan-500/50 bg-cyan-950/60 text-cyan-300'
                          : 'border-zinc-600 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                      )}
                    >
                      {isAnalyzing ? (
                        <RefreshCw size={22} className="animate-spin" />
                      ) : (
                        <Volume2 size={22} className={cn(isSpeaking && 'animate-pulse')} />
                      )}
                    </button>
                  </div>
                  {speakHint ? (
                    <p className="text-center text-xs text-amber-200/90">{speakHint}</p>
                  ) : null}

                  <button
                    type="submit"
                    disabled={captchaCode.length !== 5 || isChecking}
                    className={cn(
                      'flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-semibold text-white transition-all',
                      'bg-gradient-to-r from-violet-600 to-indigo-600 shadow-glow-sm hover:from-violet-500 hover:to-indigo-500',
                      'disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:bg-none disabled:text-zinc-500 disabled:shadow-none'
                    )}
                  >
                    <span>{isChecking ? 'Checking…' : 'Submit'}</span>
                    {isChecking ? (
                      <RefreshCw size={18} className="animate-spin" />
                    ) : (
                      <Send size={18} />
                    )}
                  </button>
                </div>
              </form>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
