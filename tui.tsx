// @ts-ignore - OpenCode resolves @opencode/plugin/tui at runtime
import { Plugin } from "@opencode/plugin/tui"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { homedir } from "node:os"

export interface WatchlistItem {
  id: string
  label: string
}

export interface OpenRouterDealsOptions {
  watchlist?: WatchlistItem[]
  maxIn?: number
  maxOut?: number
  checkIntervalMinutes?: number
  showBalance?: boolean
}

const DEFAULT_WATCHLIST: WatchlistItem[] = [
  { id: "deepseek/deepseek-v4.1-flash-1214", label: "DeepSeek V4.1 Flash" },
  { id: "tencent/hy4.1-flash", label: "Tencent Hy4.1 Flash" },
  { id: "z-ai/glm-5.3-flash", label: "GLM 5.3 Flash" },
  { id: "openai/gpt-6-luna", label: "GPT-6 Luna" },
]

const DEFAULT_MAX_IN = 0.12
const DEFAULT_MAX_OUT = 0.30
const ONE_HOUR_MS = 3_600_000

type ModelResult = {
  status: "OK" | "OVER" | "ERR" | "EMPTY"
  text: string
  cost: number
}

async function resolveOpenRouterKey(): Promise<{ key: string; isMgmt: boolean } | null> {
  if (process.env.OPENROUTER_MGMT_KEY) {
    return { key: process.env.OPENROUTER_MGMT_KEY, isMgmt: true }
  }
  if (process.env.OPENROUTER_API_KEY) {
    return { key: process.env.OPENROUTER_API_KEY, isMgmt: false }
  }

  // Fallback: legge la chiave già salvata localmente da OpenCode in auth.json
  try {
    const authPath =
      process.platform === "win32" && process.env.LOCALAPPDATA
        ? join(process.env.LOCALAPPDATA, "opencode", "auth.json")
        : join(homedir(), ".local", "share", "opencode", "auth.json")

    const raw = await readFile(authPath, "utf-8")
    const auth = JSON.parse(raw)
    const key = auth?.openrouter?.key || auth?.openrouter?.apiKey
    if (typeof key === "string" && key.startsWith("sk-or-")) {
      return { key, isMgmt: false }
    }
  } catch {
    // Silenzioso se il file non esiste o non è leggibile
  }

  return null
}

async function fetchOpenRouterBalance(): Promise<string | null> {
  const resolved = await resolveOpenRouterKey()
  if (!resolved) return null

  const base = "https://openrouter.ai"
  const endpoint = resolved.isMgmt
    ? `${base}/api/v1/credits`
    : `${base}/api/v1/key`

  try {
    const res = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${resolved.key}` },
    })
    if (!res.ok) return null

    const { data } = await res.json()

    if (resolved.isMgmt) {
      const credits = Number(data?.total_credits)
      const usage = Number(data?.total_usage)
      if (!Number.isNaN(credits) && !Number.isNaN(usage)) {
        const remaining = (credits - usage).toFixed(2)
        const spent = usage.toFixed(2)
        return `BAL: $${remaining} | USED: $${spent}`
      }
      return null
    }

    const remaining = Number(data?.limit_remaining)
    const usage = Number(data?.usage)
    if (!Number.isNaN(remaining)) {
      return !Number.isNaN(usage)
        ? `BAL: $${remaining.toFixed(2)} | USED: $${usage.toFixed(2)}`
        : `BAL: $${remaining.toFixed(2)}`
    }
    return null
  } catch {
    return null
  }
}

async function getModelFloor(
  item: WatchlistItem,
  maxIn: number,
  maxOut: number
): Promise<ModelResult> {
  const base = "https://openrouter.ai"
  const baseUrl = `${base}/api/v1/models/${item.id}/endpoints`
  const res = await fetch(baseUrl)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json = await res.json()
  const endpoints: any[] = json.data?.endpoints || []

  const validEndpoints = endpoints.filter(
    (ep) => parseFloat(ep.pricing?.prompt || "-1") >= 0
  )

  if (validEndpoints.length === 0) {
    return {
      status: "EMPTY",
      text: `⚪ ${item.label}: no active endpoints`,
      cost: Number.MAX_SAFE_INTEGER,
    }
  }

  const getCombinedCost = (ep: any) =>
    parseFloat(ep.pricing?.prompt || "999") +
    parseFloat(ep.pricing?.completion || "999")

  const withinBudget = validEndpoints.filter((ep) => {
    const inp = parseFloat(ep.pricing?.prompt || "999") * 1_000_000
    const out = parseFloat(ep.pricing?.completion || "999") * 1_000_000
    return inp <= maxIn && out <= maxOut
  })

  const pool = withinBudget.length > 0 ? withinBudget : validEndpoints
  const sorted = [...pool].sort((a, b) => getCombinedCost(a) - getCombinedCost(b))

  const best = sorted[0]
  const inp = parseFloat(best.pricing?.prompt || "0") * 1_000_000
  const out = parseFloat(best.pricing?.completion || "0") * 1_000_000
  const isOk = inp <= maxIn && out <= maxOut
  const badge = isOk ? "🟢" : "🔴"
  const providerName = best.provider_name || best.name || "floor"

  return {
    status: isOk ? "OK" : "OVER",
    text: `${badge} ${item.label}: $${inp.toFixed(3)} / $${out.toFixed(3)} (${providerName})`,
    cost: inp + out,
  }
}

async function fetchMyFloors(
  watchlist: WatchlistItem[],
  maxIn: number,
  maxOut: number
): Promise<ModelResult[]> {
  const results = await Promise.all(
    watchlist.map((item) =>
      getModelFloor(item, maxIn, maxOut).catch(() => ({
        status: "ERR" as const,
        text: `⚠️ ${item.label}: network error`,
        cost: Number.MAX_SAFE_INTEGER,
      }))
    )
  )

  return results.sort((a, b) => a.cost - b.cost)
}

export default Plugin.define({
  id: "opencode-openrouter-deals",
  async setup(context: any, options?: OpenRouterDealsOptions) {
    const watchlist = options?.watchlist?.length ? options.watchlist : DEFAULT_WATCHLIST
    const maxIn = options?.maxIn ?? DEFAULT_MAX_IN
    const maxOut = options?.maxOut ?? DEFAULT_MAX_OUT
    const intervalMs = (options?.checkIntervalMinutes ?? 10) * 60 * 1000
    const showBalance = options?.showBalance ?? true

    let lastSnapshot = ""

    const checkAndShow = async (
      mode: "startup" | "manual" | "background"
    ) => {
      if (mode === "manual") {
        context.ui?.toast?.show?.({
          message: "Fetching live OpenRouter floor prices...",
          variant: "info",
          duration: 3000,
        })
      }

      try {
        const [results, balance] = await Promise.all([
          fetchMyFloors(watchlist, maxIn, maxOut),
          showBalance ? fetchOpenRouterBalance() : Promise.resolve(null),
        ])

        const snapshot = results.map((r) => r.text).join("\n")

        if (mode === "background") {
          if (snapshot === lastSnapshot || results.some((r) => r.status === "ERR")) {
            return
          }
        }

        const isPriceChange = mode === "background" && lastSnapshot !== ""
        lastSnapshot = snapshot

        const hasOver = results.some((r) => r.status === "OVER" || r.status === "ERR")
        const baseTitle = isPriceChange
          ? "FLOOR PRICE CHANGE DETECTED"
          : "WATCHLIST FLOOR PRICES"
        const header = balance
          ? `--- ${baseTitle} | ${balance} ---`
          : `--- ${baseTitle} ---`

        context.ui?.toast?.show?.({
          message: `${header}\n${snapshot}`,
          variant: hasOver ? "error" : "success",
          duration: ONE_HOUR_MS,
        })
      } catch (err: any) {
        if (mode !== "background") {
          context.ui?.toast?.show?.({
            message: `OpenRouter error: ${err?.message || "unknown"}`,
            variant: "error",
            duration: ONE_HOUR_MS,
          })
        }
      }
    }

    // 1. Initial check on OpenCode startup
    await checkAndShow("startup")

    // 2. Silent background check at configured interval
    setInterval(() => {
      checkAndShow("background")
    }, intervalMs)

    // 3. Manual refresh via slash command (/prices or /deals)
    const runManualRefresh = () => {
      void checkAndShow("manual")
    }

    const KeymapRegistrar = () => {
      context.keymap?.layer?.(() => ({
        mode: "global",
        priority: 10,
        commands: [
          {
            id: "openrouter.prices",
            title: "OpenRouter Live :floor Prices",
            group: "OpenRouter",
            palette: true,
            slash: { name: "prices", aliases: ["deals", "prezzi"] },
            run: runManualRefresh,
          },
        ],
        bindings: [],
      }))
      return null
    }

    if (context.slots?.register) {
      context.slots.register({
        app: {
          append: KeymapRegistrar,
        },
      })
    } else if (context.keymap?.layer) {
      KeymapRegistrar()
    }
  },
})
