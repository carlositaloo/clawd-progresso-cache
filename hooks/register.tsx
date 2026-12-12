import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { BgTask, CacheInfo, PlanItem, PlanStatus, Turn } from '../types'

const HOUR = 3_600_000
const FIVE_MIN = 300_000

const GREEN = '#5FA86A'
const DONE = GREEN
const ORANGE = '#f39c12'
const CLAY = '#D97757'

const last = atom({ plugin: 'progresso-cache', key: 'last' } as const, null, { shape: 'last-1' })
const now = atom({ plugin: 'progresso-cache', key: 'now' } as const, 0)
const plan = atom({ plugin: 'progresso-cache', key: 'plan' } as const, [], { shape: 'plan-1' })
const turn = atom({ plugin: 'progresso-cache', key: 'turn' } as const, null, { shape: 'turn-1' })
// Work left running after the turn: background shells, async subagents, workflows, monitors.
const bg = atom({ plugin: 'progresso-cache', key: 'bg' } as const, [], { shape: 'bg-1' })
// A task the end of which was never heard of stops counting after this long.
const BG_MAX_MS = 3 * HOUR
// Subagents at work right now (pending or running), polled with the clock.
const agents = atom({ plugin: 'progresso-cache', key: 'agents' } as const, 0)

const ENDED = /<task-id>([^<]+)<\/task-id>[\s\S]*?<status>(completed|failed|killed|stopped|timed_out|error)/g

type Loose = Record<string, unknown>

const isStatus = (s: unknown): s is PlanStatus =>
  s === 'pending' || s === 'in_progress' || s === 'completed'

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

// The desktop app's task list (update_plan): a whole list, or a step move.
const applyPlan = (list: PlanItem[], e: Loose): PlanItem[] => {
  if (Array.isArray(e.items)) {
    return e.items.map((raw, i) => {
      const it = (raw ?? {}) as Loose
      return { id: String(i + 1), text: str(it.content), status: isStatus(it.status) ? it.status : 'pending' }
    })
  }
  let out = list.map(x => ({ ...x }))
  if (e.advance === true) {
    const cur = out.findIndex(x => x.status === 'in_progress')
    if (cur >= 0) out[cur]!.status = 'completed'
    const nxt = out.findIndex(x => x.status === 'pending')
    if (nxt >= 0) out[nxt]!.status = 'in_progress'
  }
  if (Array.isArray(e.done)) {
    for (const n of e.done) if (typeof n === 'number' && out[n - 1]) out[n - 1]!.status = 'completed'
  }
  if (typeof e.start === 'number' && out[e.start - 1]) {
    out = out.map(x => (x.status === 'in_progress' ? { ...x, status: 'completed' as const } : x))
    out[e.start - 1]!.status = 'in_progress'
  }
  return out
}

const fmtTime = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return `${m}m${String(s % 60).padStart(2, '0')}s`
}

const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + '…' : s)


// ---------------------------------------------------------------------------
// Desktop card: one SVG (the desktop wraps sibling elements onto new lines).

const H = 30
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif"

const xml = (s: string): string =>
  s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)

const charEm = (ch: string): number =>
  /[\s.,:;'|!il1()[\]]/.test(ch) ? 0.3 : /[A-ZmwM@%]/.test(ch) ? 0.72 : 0.56

const textW = (s: string, size: number): number => [...s].reduce((w, ch) => w + charEm(ch) * size, 0)

const fit = (s: string, size: number, maxW: number): string => {
  if (textW(s, size) <= maxW) return s
  let out = ''
  for (const ch of s) {
    if (textW(out + ch + '…', size) > maxW) break
    out += ch
  }
  return out + '…'
}

const noise = (x: number, y: number): number => {
  const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return v - Math.floor(v)
}

// Claw'd, Claude Code's pixel crab, as fan art: 12 x 7 cells, with light,
// shade, eye shine, and legs and arms that move with the mood.
type Mood = 'work' | 'done' | 'sleep'
const CP1 = 3.1
// The light over the bar with no plan: a full cycle, and the time it takes to cross.
const WAVE_MS = 2600
const WAVE_TRAVEL = 1800
const OUTLINE = '#1E1A17'
const clawd = (x: number, mood: Mood, color: string, phase: string, CP = CP1, yTop?: number, outline?: string): string => {
  const r = (k: number, row: number, w: number, h: number, extra = '') =>
    `<rect x="${(k * CP).toFixed(2)}" y="${(row * CP).toFixed(2)}" width="${(w * CP + 0.3).toFixed(2)}" height="${(h * CP + 0.3).toFixed(2)}"${extra}/>`
  // Each cell drawn apart, so the grid of bits shows.
  const g = CP * 0.08
  const cells = (k: number, row: number, w: number, h: number, extra = '') => {
    let out = ''
    for (let i = 0; i < w; i++)
      for (let j = 0; j < h; j++)
        out += `<rect x="${((k + i) * CP + g).toFixed(2)}" y="${((row + j) * CP + g).toFixed(2)}" width="${(CP - 2 * g).toFixed(2)}" height="${(CP - 2 * g).toFixed(2)}" rx="${(g * 1.2).toFixed(2)}"${extra}/>`
    return out
  }
  // In a crowd, a solid dark shape under each part hides the crab behind it.
  const sil = (k: number, row: number, w: number, h: number) =>
    outline
      ? `<rect x="${(k * CP - 0.7).toFixed(2)}" y="${(row * CP - 0.7).toFixed(2)}" width="${(w * CP + 1.4).toFixed(2)}" height="${(h * CP + 1.4).toFixed(2)}" rx="0.8" fill="${outline}"/>`
      : ''
  const body = sil(2, 0, 8, 5) + cells(2, 0, 8, 5)
  const armL = `<g class="arm l">${sil(0, 2, 2, 2)}${cells(0, 2, 2, 2)}</g>`
  const armR = `<g class="arm r">${sil(10, 2, 2, 2)}${cells(10, 2, 2, 2)}</g>`
  const legsA = `<g class="leg a">${sil(2, 5, 1, 2)}${sil(7, 5, 1, 2)}${cells(2, 5, 1, 2)}${cells(7, 5, 1, 2)}</g>`
  const legsB = `<g class="leg b">${sil(4, 5, 1, 2)}${sil(9, 5, 1, 2)}${cells(4, 5, 1, 2)}${cells(9, 5, 1, 2)}</g>`
  const light = cells(2, 0, 8, 1, ' fill="#ffffff" fill-opacity=".2"')
  const shade = cells(2, 4, 8, 1, ' fill="#000000" fill-opacity=".14"')
  const eye = (k: number) => {
    if (mood === 'sleep') return r(k, 1.45, 1, 0.3, ' class="eye"')
    if (mood === 'done') {
      // > <  : squeezed-shut happy eyes, left one points right, right one left
      const isLeft = k < 6
      const back = (isLeft ? k - 0.15 : k + 1.15) * CP
      const tip = (isLeft ? k + 1.05 : k - 0.05) * CP
      return `<path d="M${back.toFixed(2)} ${(0.45 * CP).toFixed(2)} L${tip.toFixed(2)} ${(1.25 * CP).toFixed(2)} L${back.toFixed(2)} ${(2.05 * CP).toFixed(2)}" fill="none" stroke="#2B1D17" stroke-width="1.25" stroke-linecap="square" stroke-linejoin="miter"/>`
    }
    return `<g class="look">${r(k, 1, 1, 1, ' class="eye"')}${r(k + 0.15, 1.1, 0.3, 0.3, ' class="shine"')}</g>`
  }
  const blush = mood === 'done' ? r(2.3, 2.3, 0.9, 0.45, ' class="blush"') + r(8.8, 2.3, 0.9, 0.45, ' class="blush"') : ''
  const zzz =
    mood === 'sleep'
      ? `<text class="z" x="${12 * CP - 2}" y="5" font-family="${FONT}" font-size="8" font-weight="700">z</text>`
      : ''
  // Feet on one line whatever the size.
  const y = yTop ?? (H + 7 * CP1) / 2 - 7 * CP
  return `<g transform="translate(${x},${y.toFixed(2)})"><g class="crab ${mood}" style="animation-delay:${phase}"><g fill="${color}">${legsA}${legsB}${armL}${armR}${body}</g>${light}${shade}${eye(3)}${eye(8)}${blush}</g>${zzz}</g>`
}

type Card = {
  W: number
  t: number
  title: string
  pill: string
  ratio: number | null
  ticks: number
  color: string
  meta: string
  cacheText: string
  cacheColor: string
  mood: Mood
  agents: number
}

const cardSvg = (c: Card): string => {
  const { W } = c
  const BAR_H = 16
  // One crab for Claude; with subagents at work, a little crowd of up to 6
  // smaller crabs, 2 abreast and up to 3 rows deep: each row further back is
  // higher, dimmer and half a step aside, partly hidden by the one before it.
  const n = c.agents || 0
  const crowd = Math.min(6, Math.max(1, n))
  const rowSizes: number[] = []
  for (let left = crowd; left > 0; left -= 2) rowSizes.push(Math.min(2, left))
  const BOX_W = 12 * CP1
  const BOX_H = 7 * CP1
  const cp = crowd === 1 ? CP1 : rowSizes.length === 1 ? 2.3 : rowSizes.length === 2 ? 2.0 : 1.8
  const step = 12 * cp * 0.72
  const lift = 7 * cp * 0.4
  const crowdW = 12 * cp + (crowd > 1 ? step : 0) + (rowSizes.length > 1 ? step / 2 : 0)
  const areaW = Math.max(BOX_W, crowdW)
  const countText = n >= 1 ? `${n}×` : ''
  const countW = countText ? Math.round(textW(countText, 11.5) + 6) : 0
  const MASCOT_W = countW + areaW + 8
  const cacheW = Math.round(textW(c.cacheText, 11) + 26)
  const metaW = c.meta ? Math.round(textW(c.meta, 11.5) + 10) : 0
  const title = fit(c.title, 13, Math.max(50, W * 0.28))
  const titleW = textW(title, 13)
  const BAR_X = Math.round(18 + titleW + 12)
  const BAR_W = Math.max(70, W - BAR_X - metaW - cacheW - MASCOT_W - 14)
  const y0 = (H - BAR_H) / 2
  const CELL = 3
  const rows = Math.floor(BAR_H / CELL)
  const dots: string[] = []
  // Animations restart on every redraw: a negative delay from the clock keeps them in phase.

  let fillW = 0
  if (c.ratio !== null) {
    fillW = Math.round(BAR_W * c.ratio)
    const cols = Math.floor(fillW / CELL)
    for (let k = 0; k < cols; k++) {
      const density = 0.35 + 0.6 * Math.pow(k / Math.max(1, cols), 1.2)
      for (let r = 0; r < rows; r++) {
        if (noise(k, r) < density) dots.push(`<rect class="t${Math.floor(noise(r, k) * 4)}" x="${k * CELL + 1}" y="${r * CELL + 1}" width="2" height="2"/>`)
      }
    }
  } else {
    // No plan: the pixels stay put along the whole bar, dim, and a light
    // passes over them from start to end, then starts again. Columns go in
    // bands of 4, each band lit a little after the one before it.
    const cols = Math.floor(BAR_W / CELL)
    const BAND = 4
    for (let start = 0; start < cols; start += BAND) {
      const x = start * CELL
      const at = (((c.t - (x / BAR_W) * WAVE_TRAVEL) % WAVE_MS) + WAVE_MS) % WAVE_MS
      let band = ''
      for (let k = start; k < Math.min(cols, start + BAND); k++)
        for (let r = 0; r < rows; r++)
          if (noise(k + 3, r + 9) < 0.55) band += `<rect x="${k * CELL + 1}" y="${r * CELL + 1}" width="2" height="2"/>`
      if (band) dots.push(`<g class="wv" style="animation-delay:-${(at / 1000).toFixed(2)}s">${band}</g>`)
    }
  }
  const ticks: string[] = []
  for (let i = 1; i < c.ticks; i++) {
    const x = Math.round((BAR_W * i) / c.ticks)
    if (x > fillW + 4) ticks.push(`<rect x="${x}" y="${BAR_H / 2 - 4}" width="1.5" height="8" rx="0.75"/>`)
  }

  const pillW = Math.round(textW(c.pill, 11) + 20)
  const pillX = c.ratio === null ? 0 : Math.max(0, Math.min(BAR_W - pillW, fillW - pillW))
  const sweep =
    c.ratio === null
      ? `<g fill="${c.color}">${dots.join('')}</g>`
      : `<g fill="${c.color}">${dots.join('')}</g>`

  const metaX = BAR_X + BAR_W + 10
  const cacheX = metaX + metaW
  const mascotX = W - MASCOT_W + 2 + countW

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>
.t{fill:#1f1f1f}.m{fill:#8a8a8a}.k{fill:#ECE6DC}.tk{fill:#b4b4b0}.white{fill:#F0EEE6}.eye{fill:#2B1D17}.blush{fill:#ff8fb1;fill-opacity:.8}.shine{fill:#F0EEE6}.z{fill:#9a9a9a}
@media (prefers-color-scheme: dark){.t{fill:#ececec}.m{fill:#9a9a9a}.k{fill:#33302B}.tk{fill:#5E5850}}
.t0,.t1,.t2,.t3{animation:tw 2.2s ease-in-out infinite}
.t1{animation-duration:2.8s;animation-delay:-.7s}.t2{animation-duration:1.9s;animation-delay:-1.3s}.t3{animation-duration:3.3s;animation-delay:-.4s}
@keyframes tw{0%,100%{opacity:1}50%{opacity:.35}}
.wv{opacity:.14;animation:wv ${WAVE_MS / 1000}s linear infinite}
@keyframes wv{0%{opacity:.14}6%{opacity:1}22%{opacity:.14}100%{opacity:.14}}
.crab,.arm,.leg{transform-box:fill-box}
.crab{transform-origin:50% 100%}
.crab.work{animation:bob .5s ease-in-out infinite}
@keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-1.5px)}}
.crab.work .leg.a{animation:step .5s steps(1) infinite}
.crab.work .leg.b{animation:step .5s steps(1) infinite;animation-delay:-.25s}
@keyframes step{0%{transform:translateY(0)}50%{transform:translateY(-2px)}}
.crab.work .arm{animation:wig .5s ease-in-out infinite}
.crab.work .arm.r{animation-delay:-.25s}
@keyframes wig{0%,100%{transform:translateY(0)}50%{transform:translateY(-1.5px)}}
.crab.work .look{animation:look 2.4s steps(1) infinite}
@keyframes look{0%,100%{transform:translateX(0)}30%{transform:translateX(-1.5px)}60%{transform:translateX(1px)}}
.crab.done{animation:joy 1.6s ease-in-out infinite}
@keyframes joy{0%,60%,100%{transform:translateY(0)}75%{transform:translateY(-4px)}90%{transform:translateY(0)}}
.crab.done .arm{animation:cheer 1.6s ease-in-out infinite}
@keyframes cheer{0%,60%,100%{transform:translateY(0)}75%{transform:translateY(-5px)}}
.crab.sleep{transform-origin:50% 100%;animation:breath 3s ease-in-out infinite}
@keyframes breath{0%,100%{transform:scale(1,1)}50%{transform:scale(1.03,.96)}}
.z{animation:zz 3s ease-in-out infinite}
@keyframes zz{0%{opacity:0;transform:translate(0,4px)}50%{opacity:1}100%{opacity:0;transform:translate(3px,-3px)}}
@media (prefers-reduced-motion: reduce){.t0,.t1,.t2,.t3,.wv,.crab,.arm,.leg,.look,.z{animation:none}}
</style>
<defs><clipPath id="c"><rect x="0" y="0" width="${BAR_W}" height="${BAR_H}" rx="${BAR_H / 2}"/></clipPath></defs>
<circle cx="6" cy="${H / 2}" r="4" fill="${c.color}"/>
<text class="t" x="18" y="${H / 2 + 4.5}" font-family="${FONT}" font-size="13" font-weight="600">${xml(title)}</text>
<g transform="translate(${BAR_X},${y0})">
<rect class="k" width="${BAR_W}" height="${BAR_H}" rx="${BAR_H / 2}"/>
<g clip-path="url(#c)">${sweep}<g class="tk">${ticks.join('')}</g></g>
<rect x="${pillX}" width="${pillW}" height="${BAR_H}" rx="${BAR_H / 2}" fill="${c.color}"/>
<text x="${pillX + pillW / 2}" y="${BAR_H / 2 + 4}" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="600" fill="#ffffff">${xml(c.pill)}</text>
</g>
${c.meta ? `<text class="m" x="${metaX}" y="${H / 2 + 4.5}" font-family="${FONT}" font-size="11.5" font-variant-numeric="tabular-nums">${xml(c.meta)}</text>` : ''}
<g transform="translate(${cacheX},${y0})">
<rect width="${cacheW}" height="${BAR_H}" rx="${BAR_H / 2}" fill="${c.cacheColor}" fill-opacity="0.18" stroke="${c.cacheColor}" stroke-width="1"/>
<circle cx="9" cy="${BAR_H / 2}" r="3" fill="${c.cacheColor}"/>
<text x="16" y="${BAR_H / 2 + 4}" font-family="${FONT}" font-size="11" font-weight="600" fill="${c.cacheColor}">${xml(c.cacheText)}</text>
</g>
${countText ? `<text class="t" x="${mascotX - 4}" y="${H / 2 + 4.5}" text-anchor="end" font-family="${FONT}" font-size="11.5" font-weight="700">${countText}</text>` : ''}
${(() => {
  const yBottom = (H + BOX_H) / 2
  const mood: Mood = n >= 1 ? 'work' : c.mood
  const at = (i: number) => `-${((c.t + i * 170) % 600) / 1000}s`
  const left = mascotX + (areaW - crowdW) / 2
  let out = ''
  // Back rows first, so the rows before them cover them.
  let k = crowd
  for (let r = rowSizes.length - 1; r >= 0; r--) {
    const size = rowSizes[r] ?? 0
    k -= size
    for (let i = 0; i < size; i++) {
      const crab = clawd(left + (r % 2) * (step / 2) + i * step, mood, c.color, at(k + i), cp, yBottom - 7 * cp - r * lift, crowd > 1 ? OUTLINE : undefined)
      out += r === 0 ? crab : `<g opacity="${(1 - r * 0.2).toFixed(2)}">${crab}</g>`
    }
  }
  return out
})()}
</svg>`
}

export const register: Register = on => {
  let ticking = false
  let taskSeq = 0

  on('session.start', async ($, e, next) => {
    if (!ticking) {
      ticking = true
      const t = await $.clock.now()
      await update($, now, () => t)
      let n = 0
      $.clock.every(1000, async () => {
        n += 1
        const tr = await read($, turn)
        const list = await $.agent.list().catch(() => [])
        const active = list.filter(a => a.status === 'running' || a.status === 'pending').length
        if (active !== (await read($, agents))) await update($, agents, () => active)
        const waiting = (await read($, bg)).length > 0 || active > 0
        if (tr?.isRunning || waiting || n % 15 === 0) {
          const c = await $.clock.now()
          await update($, now, () => c)
        }
      })
    }
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const t = await $.clock.now()
    const ended = new Set<string>()
    for (const m of e.text.matchAll(ENDED)) if (m[1]) ended.add(m[1].trim())
    await update($, bg, (list): BgTask[] =>
      list.filter(x => !ended.has(x.id) && t - x.startedAt < BG_MAX_MS),
    )
    // A notification of background work is no new task of the person's: keep the plan and the clock.
    if (e.isMeta && ended.size > 0) {
      await update($, turn, tr => (tr ? { ...tr, isRunning: true, endedAt: 0 } : tr))
      await update($, now, () => t)
      return next(e)
    }
    await update($, turn, () => ({ startedAt: t, tools: 0, isRunning: true, endedAt: 0 }))
    await update($, plan, list => (list.length > 0 && list.every(x => x.status === 'completed') ? [] : list))
    await update($, now, () => t)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId) {
      const t = await $.clock.now()
      const tr = await read($, turn)
      await update($, turn, x => (x ? { ...x, isRunning: false, endedAt: t } : x))
      // A list left over from an earlier turn that this one never touched is stale: drop it.
      // Otherwise the app checks the last step off when the turn ends, with no tool call.
      await update($, plan, list =>
        tr && tr.planned !== true
          ? []
          : list.some(x => x.status === 'pending') ? list : list.map(x => (x.status === 'in_progress' ? { ...x, status: 'completed' as const } : x)),
      )
      await update($, now, () => t)
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId) return next(e)
    await update($, turn, tr => (tr ? { ...tr, tools: tr.tools + 1 } : tr))
    const name = e.tool
    const input = e as unknown as Loose

    const isPlanTool = name.endsWith('update_plan') || name === 'TodoWrite' || name === 'TaskCreate' || name === 'TaskUpdate'
    if (isPlanTool) await update($, turn, tr => (tr ? { ...tr, planned: true } : tr))
    if (name.endsWith('update_plan')) {
      await update($, plan, list => applyPlan(list, input))
    } else if (name === 'TodoWrite' && Array.isArray(input.todos)) {
      await update($, plan, () => applyPlan([], { items: input.todos }))
    } else if (name === 'TaskCreate') {
      taskSeq += 1
      const id = String(taskSeq)
      await update($, plan, (list): PlanItem[] => [...list, { id, text: str(input.subject), status: 'pending' }])
    } else if (name === 'TaskUpdate') {
      const id = str(input.taskId)
      const st = input.status
      await update($, plan, list =>
        st === 'deleted'
          ? list.filter(x => x.id !== id)
          : list.map(x => (x.id === id && isStatus(st) ? { ...x, status: st } : x)),
      )
    }
    const ran = await next(e)
    const r = (ran.result ?? null) as Loose | null
    if (r && typeof r === 'object') {
      const id =
        str(r.backgroundTaskId) ||
        (r.status === 'async_launched' || r.status === 'remote_launched' ? str(r.agentId) || str(r.taskId) : '') ||
        (name === 'Monitor' && r.persistent !== true ? str(r.taskId) : '')
      if (id) {
        const label = str(input.description) || str(r.description) || str(input.command).slice(0, 60) || name
        const at = await $.clock.now()
        await update($, bg, (list): BgTask[] => [...list.filter(x => x.id !== id), { id, label, startedAt: at }])
      }
    }
    if (name === 'TaskStop') {
      const id = str(input.task_id) || str(input.shell_id)
      if (id) await update($, bg, list => list.filter(x => x.id !== id))
    }
    return ran
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId) return yield* next(e)
    const at = await $.clock.now()
    const result = yield* next(e)
    const u = result?.usage
    if (u && (u.cache_read_input_tokens > 0 || u.cache_creation_input_tokens > 0)) {
      const prev = await read($, last)
      let ttlMs = prev?.ttlMs ?? FIVE_MIN
      if ((u.ephemeral_1h_input_tokens ?? 0) > 0) ttlMs = HOUR
      else if ((u.ephemeral_5m_input_tokens ?? 0) > 0) ttlMs = FIVE_MIN
      const info: CacheInfo = { at, ttlMs }
      await update($, last, () => info)
    }
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const info = await read($, last)
    const t = await read($, now)
    const items = await read($, plan)
    const tr: Turn | null = await read($, turn)
    const { Box, Text, Progress } = $.ui.resolve(e)
    const width = e.props.bodyColumns

    // Cache chip
    const leftMs = info ? info.at + info.ttlMs - t : -1
    const isHot = leftMs > 0
    const min = Math.ceil(leftMs / 60_000)
    const cacheColor = isHot ? GREEN : ORANGE
    const cacheText = !info
      ? 'Cache frio · sem requisição'
      : isHot
        ? `Cache quente · ${min} min`
        : 'Cache frio · expirou'

    // Progress
    const total = items.length
    const done = items.filter(x => x.status === 'completed').length
    const current = items.find(x => x.status === 'in_progress')
    const pending = await read($, bg)
    const busy = await read($, agents)
    const isWaiting = tr?.isRunning !== true && pending.length > 0
    // While background work runs Claude is not done: show it as still working.
    const isRunning = tr?.isRunning === true || isWaiting
    const elapsed = tr ? (isRunning ? t - tr.startedAt : tr.endedAt - tr.startedAt) : 0
    const isFinished = total > 0 && done === total
    // The turn ended with the list half done: Claude stopped, or was stopped, partway.
    const isStopped = !isRunning && tr !== null && total > 0 && !isFinished
    const stopAt = current ?? items.find(x => x.status === 'pending')

    let label: string
    let labelColor = CLAY
    let detail = ''
    if (isWaiting) {
      label = `Esperando ${pending.length} em 2º plano`
      detail = pending[pending.length - 1]?.label ?? ''
    } else if (total > 0) {
      label = isFinished ? `✓ Concluído ${done}/${total}` : isStopped ? `Parou em ${done}/${total}` : `Tarefas ${done}/${total}`
      if (isFinished) labelColor = DONE
      if (isStopped) labelColor = 'gray'
      detail = current ? current.text : isFinished ? '' : isRunning ? 'trabalhando…' : 'pausado'
    } else if (isRunning) {
      label = 'Trabalhando'
    } else if (tr) {
      label = '✓ Pronto'
      labelColor = DONE
    } else {
      label = 'Aguardando'
      labelColor = 'gray'
    }
    const meta = tr ? `${fmtTime(elapsed)} · ${tr.tools} ${tr.tools === 1 ? 'ferramenta' : 'ferramentas'}` : ''
    const showBar = total > 0 || isRunning
    const detailMax = Math.max(10, Math.floor(width * 0.3))

    // Keep the other mods' bands under this one; never nest the engine's placeholder.
    const drawn = await Promise.resolve(next(e)).catch(() => null)
    const below = drawn && typeof drawn === 'object' && (drawn as { type?: string }).type !== 'engine' ? drawn : null

    const ui = $.ui.resolve(e)
    if (e.surface !== 'terminal' && 'Svg' in ui) {
      const { Svg } = ui
      const W = Math.max(260, Math.min(1600, (width || 100) * 8 - 24))
      const bgWord = pending.length === 1 ? '1 em 2º plano' : `${pending.length} em 2º plano`
      const color = isWaiting ? CLAY : isStopped ? '#A39E94' : isFinished || (!isRunning && tr) ? DONE : !tr && total === 0 ? '#A39E94' : CLAY
      const pill = isWaiting ? bgWord : total > 0 ? `${done}/${total}` : isRunning ? 'trabalhando' : tr ? 'pronto' : 'parado'
      const title = isWaiting
        ? `Esperando: ${pending[pending.length - 1]?.label ?? 'tarefa'}`
        : isStopped ? `Parou: ${stopAt?.text ?? 'tarefas'}`
        : total > 0 ? (current?.text || (isFinished ? 'Tudo concluído' : 'Tarefas')) : isRunning ? 'Claude trabalhando' : tr ? 'Resposta pronta' : 'Claude'
      const mood: Mood = isRunning ? 'work' : isStopped ? 'sleep' : tr ? 'done' : 'sleep'
      const ratio = isWaiting ? null : total > 0 ? done / total : isRunning ? null : tr ? 1 : 0
      const cacheShort = !info ? 'cache frio' : isHot ? `cache ${min} min` : 'cache frio'
      const src = cardSvg({
        W, t, title, pill, ratio, ticks: total, color,
        meta: tr ? `${fmtTime(elapsed)} · ${tr.tools} ferr.` : '',
        cacheText: cacheShort, cacheColor, mood, agents: busy,
      })
      const alt = `${title}: ${pill}. ${meta}. ${cacheText}`
      return (
        <Box flexDirection="column">
          <Svg source={src} alt={alt} width={W} height={H} />
          {below}
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        <Box
          borderStyle="round"
          borderColor={isRunning ? CLAY : cacheColor}
          paddingX={1}
          flexDirection="row"
          gap={2}
          alignItems="center"
        >
          <Text bold color={labelColor} wrap="truncate-end">
            {isRunning ? '◆ ' : '◇ '}
            {label}
          </Text>
          {showBar && (
            <Box flexGrow={1} minWidth={10}>
              <Progress
                label={total > 0 ? 'Progresso das tarefas' : 'Trabalhando'}
                value={total > 0 ? done : undefined}
                max={total > 0 ? total : undefined}
                valueText={total > 0 ? `${Math.round((done / total) * 100)}%` : undefined}
                color={isFinished && !isWaiting ? DONE : CLAY}
              />
            </Box>
          )}
          {!showBar && <Box flexGrow={1} />}
          {detail !== '' && (
            <Text dimColor wrap="truncate-end">
              {cut(detail, detailMax)}
            </Text>
          )}
          {meta !== '' && <Text dimColor>{meta}</Text>}
          <Text color={cacheColor} bold>
            ● {cacheText}
          </Text>
        </Box>
        {below}
      </Box>
    )
  })
}
