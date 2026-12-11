import type {
  GameMessage,
  GameThread,
  RepairTicket,
  Tenant,
  ThreadExportPayload,
} from '@/types'

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonicalize(item)]),
    )
  }
  return value
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value))
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function cleanMessage(message: GameMessage): Omit<GameMessage, 'delivery'> {
  const { delivery: _delivery, ...rest } = message
  return rest
}

export async function buildLocalThreadExport(
  tenant: Tenant,
  thread: GameThread,
  repairs: RepairTicket[],
): Promise<ThreadExportPayload> {
  const exportedAt = new Date().toISOString()
  const statuses: Record<string, number> = { PENDING: 0, IN_PROGRESS: 0, RESOLVED: 0 }
  for (const repair of repairs) statuses[repair.status] = (statuses[repair.status] ?? 0) + 1
  const cleanThread: GameThread = {
    ...thread,
    messages: thread.messages.map(cleanMessage),
  }
  const base = {
    schemaVersion: 1,
    exportedAt,
    tenant,
    thread: cleanThread,
    repairs,
    summary: {
      messageCount: thread.messages.length,
      flaggedMessageCount: thread.messages.filter((message) => message.flags.length > 0).length,
      repairCount: repairs.length,
      repairStatuses: statuses,
      checksumScope: 'canonical-json-excluding-integrity',
    },
  }
  const digest = await sha256Hex(canonicalJson(base))
  return {
    ...base,
    integrity: { algorithm: 'SHA-256', digest },
  }
}

export function exportFileName(threadId: string): string {
  const safe = threadId.replace(/[^A-Za-z0-9_-]/g, '_')
  return `thread-${safe}-export.json`
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
