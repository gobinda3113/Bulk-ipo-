import { useState } from 'react'
import { RefreshCw, Trash2, CheckCircle, XCircle, AlertCircle, Clock, Pencil, Check } from 'lucide-react'
import { cn } from '../lib/cn'
import type { BoidRecord } from '../lib/storage'

type RowStatus = BoidRecord['status'] | 'checking'

function displayStatus(
  row: BoidRecord,
  isActiveRow: boolean,
  isChecking: boolean
): RowStatus {
  if (isActiveRow && isChecking) return 'checking'
  return row.status
}

function StatusIcon({ status }: { status: RowStatus }) {
  switch (status) {
    case 'checking':
      return <RefreshCw size={18} className="animate-spin text-violet-400" />
    case 'allotted':
      return <CheckCircle size={18} className="text-emerald-400" />
    case 'not_allotted':
      return <XCircle size={18} className="text-red-400" />
    case 'error':
      return <AlertCircle size={18} className="text-orange-400" />
    default:
      return <Clock size={18} className="text-zinc-500" />
  }
}

function statusLabel(status: RowStatus): string {
  if (status === 'not_allotted') return 'not allotted'
  return status
}

export interface BoidTableProps {
  boids: BoidRecord[]
  currentBoid: string | null
  isChecking: boolean
  onRemove: (boid: string) => void
  onEditBoid: (oldBoid: string, newBoid: string, newName: string) => void
  onCheckAll: () => void
  checkAllDisabled: boolean
}

function EditableRow({
  item,
  active,
  isChecking,
  onRemove,
  onEditBoid,
}: {
  item: BoidRecord
  active: boolean
  isChecking: boolean
  onRemove: (boid: string) => void
  onEditBoid: (oldBoid: string, newBoid: string, newName: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState(item.name)
  const [editBoid, setEditBoid] = useState(item.boid)
  const [expanded, setExpanded] = useState(false)

  const st = displayStatus(item, active, isChecking)
  const message = item.lastMessage ?? '—'
  const isLongMessage = message.length > 60

  const handleSave = () => {
    const cleanBoid = editBoid.replace(/\D/g, '')
    if (cleanBoid.length === 16) {
      onEditBoid(item.boid, cleanBoid, editName.trim() || 'Unnamed')
      setEditing(false)
    }
  }

  const handleCancel = () => {
    setEditName(item.name)
    setEditBoid(item.boid)
    setEditing(false)
  }

  return (
    <tr
      className={cn(
        'border-b border-zinc-800/50 transition-colors last:border-0 hover:bg-zinc-800/25',
        active && isChecking && 'bg-violet-950/30'
      )}
    >
      <td className="px-5 py-3 sm:px-6">
        {editing ? (
          <div className="flex flex-col gap-1.5">
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Name"
              maxLength={30}
              className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-2 py-1 text-sm text-zinc-100 outline-none focus:border-violet-500/60"
            />
            <input
              type="text"
              value={editBoid}
              onChange={(e) => setEditBoid(e.target.value.replace(/\D/g, ''))}
              placeholder="16-digit BOID"
              maxLength={16}
              className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-300 outline-none focus:border-violet-500/60"
            />
            {editBoid.replace(/\D/g, '').length !== 16 && (
              <span className="text-[11px] text-red-400">Must be 16 digits</span>
            )}
          </div>
        ) : (
          <>
            <div className="font-medium text-zinc-100">{item.name}</div>
            <div className="mt-0.5 font-mono text-xs text-zinc-500">{item.boid}</div>
          </>
        )}
      </td>
      <td className="px-5 py-3 sm:px-6">
        <div className="flex items-center gap-2">
          <StatusIcon status={st} />
          <span className="capitalize text-zinc-300">{statusLabel(st)}</span>
        </div>
      </td>
      <td className="px-5 py-3 font-mono text-zinc-400 sm:px-6">{item.attempts}</td>
      <td
        className={cn(
          'px-5 py-3 sm:px-6',
          item.status === 'allotted' ? 'font-medium text-emerald-400' : 'text-zinc-500'
        )}
      >
        {isLongMessage && !expanded ? (
          <div>
            <span>{message.slice(0, 60)}…</span>
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="ml-1 text-xs text-violet-400 hover:text-violet-300 underline"
            >
              show more
            </button>
          </div>
        ) : isLongMessage && expanded ? (
          <div className="whitespace-pre-wrap break-words">
            <span>{message}</span>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="ml-1 text-xs text-violet-400 hover:text-violet-300 underline"
            >
              show less
            </button>
          </div>
        ) : (
          <span>{message}</span>
        )}
      </td>
      <td className="px-5 py-3 sm:px-6">
        <div className="flex items-center justify-center gap-1">
          {editing ? (
            <>
              <button
                type="button"
                onClick={handleSave}
                disabled={editBoid.replace(/\D/g, '').length !== 16}
                className="rounded-lg p-1.5 text-emerald-500 transition-colors hover:bg-emerald-950/40 hover:text-emerald-400 disabled:opacity-30"
                aria-label="Save"
                title="Save"
              >
                <Check size={16} />
              </button>
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
                aria-label="Cancel"
                title="Cancel"
              >
                <XCircle size={16} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditName(item.name)
                  setEditBoid(item.boid)
                  setEditing(true)
                }}
                disabled={isChecking}
                className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-violet-950/40 hover:text-violet-400 disabled:opacity-30"
                aria-label={`Edit ${item.boid}`}
                title="Edit"
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                onClick={() => onRemove(item.boid)}
                disabled={isChecking}
                className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-red-950/40 hover:text-red-400 disabled:opacity-30"
                aria-label={`Remove ${item.boid}`}
                title="Remove"
              >
                <Trash2 size={16} />
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  )
}

export function BoidTable({
  boids,
  currentBoid,
  isChecking,
  onRemove,
  onEditBoid,
  onCheckAll,
  checkAllDisabled,
}: BoidTableProps) {
  return (
    <div className="glass-panel flex flex-col overflow-hidden rounded-2xl border border-zinc-800/80 md:col-span-2">
      <div className="flex flex-col gap-3 border-b border-zinc-800/80 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-zinc-100">
          Check list{' '}
          <span className="rounded-full border border-zinc-700 bg-zinc-800/80 px-2.5 py-0.5 text-xs font-medium text-violet-300">
            {boids.length} total
          </span>
        </h2>

        <button
          type="button"
          onClick={onCheckAll}
          disabled={checkAllDisabled}
          className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-glow-sm transition hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 disabled:shadow-none"
        >
          Check all
        </button>
      </div>

      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-800/80 bg-zinc-950/40 text-zinc-500">
              <th className="px-5 py-3 font-medium sm:px-6">Name & BOID</th>
              <th className="px-5 py-3 font-medium sm:px-6">Status</th>
              <th className="px-5 py-3 font-medium sm:px-6">Attempts</th>
              <th className="px-5 py-3 font-medium sm:px-6">Message</th>
              <th className="w-24 px-5 py-3 text-center font-medium sm:px-6">Action</th>
            </tr>
          </thead>
          <tbody>
            {boids.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-zinc-500">
                  No BOIDs yet. Add at least one 16-digit BOID.
                </td>
              </tr>
            ) : (
              boids.map((item) => (
                <EditableRow
                  key={item.boid}
                  item={item}
                  active={currentBoid === item.boid}
                  isChecking={isChecking}
                  onRemove={onRemove}
                  onEditBoid={onEditBoid}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
