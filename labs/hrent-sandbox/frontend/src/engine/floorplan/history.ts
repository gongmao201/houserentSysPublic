export interface HistoryEntry<T> {
  state: T
  label: string
  at: number
}

export interface HistoryTransition<T> {
  state: T
  label: string
}

function cloneSnapshot<T>(value: T): T {
  try {
    return structuredClone(value)
  } catch {
    // Vue 的 reactive Proxy 不能被 structuredClone 克隆；
    // 历史快照都是纯 JSON 数据，回退到 JSON 序列化即可。
    return JSON.parse(JSON.stringify(value)) as T
  }
}

/**
 * 轻量快照历史。户型数据量很小，快照比命令逆操作更不容易出现级联删除遗漏。
 */
export class SnapshotHistory<T> {
  private undoStack: HistoryEntry<T>[] = []
  private redoStack: HistoryEntry<T>[] = []

  constructor(
    private readonly limit = 60,
    private readonly clone: (value: T) => T = cloneSnapshot,
  ) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  get undoLabel(): string | null {
    return this.undoStack.at(-1)?.label ?? null
  }

  get redoLabel(): string | null {
    return this.redoStack.at(-1)?.label ?? null
  }

  get size(): number {
    return this.undoStack.length
  }

  push(current: T, label: string): void {
    this.undoStack.push({ state: this.clone(current), label, at: Date.now() })
    if (this.undoStack.length > this.limit) this.undoStack.shift()
    this.redoStack = []
  }

  undo(current: T): HistoryTransition<T> | null {
    const entry = this.undoStack.pop()
    if (!entry) return null
    this.redoStack.push({ state: this.clone(current), label: entry.label, at: Date.now() })
    return { state: entry.state, label: entry.label }
  }

  redo(current: T): HistoryTransition<T> | null {
    const entry = this.redoStack.pop()
    if (!entry) return null
    this.undoStack.push({ state: this.clone(current), label: entry.label, at: Date.now() })
    return { state: entry.state, label: entry.label }
  }

  clear(): void {
    this.undoStack = []
    this.redoStack = []
  }
}
