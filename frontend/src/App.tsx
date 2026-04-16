import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Plus } from 'lucide-react'
import { CaptchaModal } from './components/CaptchaModal'
import { BoidTable } from './components/BoidTable'
import { useQueueManager } from './hooks/useQueueManager'
import { loadBoids, saveBoids, type BoidRecord } from './lib/storage'
import { cn } from './lib/cn'

function App() {
  const [boids, setBoids] = useState<BoidRecord[]>(() => loadBoids())
  const [newBoid, setNewBoid] = useState('')
  const [newName, setNewName] = useState('')
  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [listenCaptchaNetwork, setListenCaptchaNetwork] = useState(false)

  const queue = useQueueManager(boids, setBoids, selectedCompanyId, listenCaptchaNetwork)

  useEffect(() => {
    saveBoids(boids)
  }, [boids])

  const companySelectValue =
    selectedCompanyId || queue.companies[0]?.id || ''

  const addBoid = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = newBoid.replace(/\D/g, '')
    if (clean.length === 16 && !boids.some((b) => b.boid === clean)) {
      setBoids((prev) => [
        ...prev,
        { boid: clean, name: newName.trim() || 'Unnamed', status: 'pending', attempts: 0 },
      ])
      setNewBoid('')
      setNewName('')
    }
  }

  const removeBoid = (boid: string) => {
    setBoids((prev) => prev.filter((b) => b.boid !== boid))
  }

  const editBoid = (oldBoid: string, newBoid: string, newName: string) => {
    setBoids((prev) =>
      prev.map((b) =>
        b.boid === oldBoid
          ? { ...b, boid: newBoid, name: newName }
          : b
      )
    )
  }

  const currentBoid =
    queue.currentIndex >= 0 && queue.currentIndex < boids.length
      ? boids[queue.currentIndex].boid
      : null

  const checkAllDisabled =
    boids.length === 0 || !queue.sessionId || !companySelectValue || queue.isChecking

  return (
    <motion.div
      className="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
    >
      <header className="mb-4 mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="bg-gradient-to-r from-violet-300 via-indigo-300 to-cyan-300 bg-clip-text text-3xl font-bold tracking-tight text-transparent">
            Bulk IPO Result Checker
          </h1>
          <p className="mt-2 border-l-2 border-violet-500/40 pl-3 text-sm text-zinc-400">
            Nepal CDSC — one captcha per BOID (see BULK_IPO_PROMPT_AND_PLAN.md)
          </p>
        </div>

        <div className="flex flex-col items-stretch gap-3 sm:items-end">
          {!queue.sessionId ? (
            <>
              <label className="flex cursor-pointer items-center gap-2 text-left text-xs text-zinc-400 sm:text-right">
                <input
                  type="checkbox"
                  checked={listenCaptchaNetwork}
                  onChange={(e) => setListenCaptchaNetwork(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 text-violet-600 focus:ring-violet-500/40"
                />
                <span>
                  Listen for captcha on CDSC network (sniff image responses; same bytes the site loads)
                </span>
              </label>
              <button
                type="button"
                onClick={() => void queue.initSession()}
                disabled={queue.isSessionLoading}
                className="flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-medium text-white shadow-glow-sm transition hover:bg-violet-500 disabled:opacity-50 sm:self-end"
              >
                <Plus size={18} />
                {queue.isSessionLoading ? 'Starting session…' : 'Start session'}
              </button>
            </>
          ) : (
            <div className="flex flex-col items-end gap-1">
              <div className="flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-950/40 px-4 py-2.5 text-sm text-emerald-400">
                <span className="relative flex h-3 w-3">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-500" />
                </span>
                Session active (10 min idle TTL)
              </div>
              {queue.listenCaptchaNetworkActive ? (
                <span className="text-[11px] text-cyan-400/90">CDSC captcha network listen: on</span>
              ) : null}
            </div>
          )}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="glass-panel flex flex-col gap-6 rounded-2xl border border-zinc-800/80 p-6 md:col-span-1">
          <div>
            <h2 className="mb-4 text-lg font-semibold tracking-tight text-zinc-100">Configuration</h2>
            <div className="space-y-4">
              <div>
                <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
                  Company
                </label>
                <select
                  value={companySelectValue}
                  onChange={(e) => setSelectedCompanyId(e.target.value)}
                  disabled={queue.companies.length === 0}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 transition-colors focus:border-violet-500/60 focus:outline-none focus:ring-2 focus:ring-violet-500/20 disabled:opacity-50"
                >
                  {queue.companies.length === 0 && (
                    <option value="">Start session to load companies…</option>
                  )}
                  {queue.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="border-t border-zinc-800/80 pt-6">
            <h2 className="mb-4 text-lg font-semibold tracking-tight text-zinc-100">Add BOID</h2>
            <form onSubmit={addBoid} className="flex flex-col gap-3">
              <input
                type="text"
                placeholder="Display name (optional)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 transition-colors placeholder:text-zinc-600 focus:border-violet-500/60 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                maxLength={30}
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="16-digit BOID"
                  value={newBoid}
                  onChange={(e) => setNewBoid(e.target.value.replace(/\D/g, ''))}
                  maxLength={16}
                  className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 font-mono text-sm text-zinc-100 transition-colors placeholder:text-zinc-600 focus:border-violet-500/60 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
                <button
                  type="submit"
                  disabled={newBoid.length !== 16}
                  className={cn(
                    'rounded-xl border border-zinc-700 bg-zinc-800 p-2.5 transition-colors hover:bg-zinc-700',
                    newBoid.length !== 16 && 'opacity-30'
                  )}
                >
                  <Plus size={18} className="text-violet-400" />
                </button>
              </div>
            </form>
          </div>
        </div>

        <BoidTable
          boids={boids}
          currentBoid={currentBoid}
          isChecking={queue.isChecking}
          onRemove={removeBoid}
          onEditBoid={editBoid}
          onCheckAll={() => {
            if (boids.length === 0) {
              alert('Add BOIDs first.')
              return
            }
            if (!queue.sessionId) {
              alert('Start a session first.')
              return
            }
            if (!companySelectValue) {
              alert('Select a company.')
              return
            }
            queue.openBulkCheck()
          }}
          checkAllDisabled={checkAllDisabled}
        />
      </div>

      <CaptchaModal
        key={queue.isModalOpen ? String(queue.currentIndex) : 'closed'}
        isOpen={queue.isModalOpen}
        onClose={queue.closeModal}
        headline={queue.modalHeadline}
        captchaBase64={queue.captchaBase64}
        isChecking={queue.isChecking}
        errorMessage={queue.captchaError}
        onSubmit={(code) => void queue.submitCaptcha(code)}
        onRefresh={() => queue.onRefreshCaptcha()}
      />
    </motion.div>
  )
}

export default App
