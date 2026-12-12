import type { Shaped } from 'claude-code'

export type CacheInfo = { at: number; ttlMs: number }

export type PlanStatus = 'pending' | 'in_progress' | 'completed'
export type PlanItem = { id: string; text: string; status: PlanStatus }

export type BgTask = { id: string; label: string; startedAt: number }

export type Turn = { startedAt: number; tools: number; isRunning: boolean; endedAt: number; planned?: boolean }

declare module 'claude-code' {
  interface PluginState {
    'progresso-cache': {
      last: Shaped<CacheInfo | null>
      now: number
      plan: Shaped<PlanItem[]>
      turn: Shaped<Turn | null>
      bg: Shaped<BgTask[]>
      agents: number
    }
  }
}
