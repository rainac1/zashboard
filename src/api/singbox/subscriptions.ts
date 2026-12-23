// sing-box 常驻订阅流的统一入口。
//
// 订阅走 WebSocket 承载(见 serverStream.ts),不占用浏览器对单 host 的
// HTTP/1.1 并发连接配额,因此每个 tab 直接各自起流即可,无需跨 tab 共享。
// 每次订阅都新开一条流,天然拿到服务端下发的全量初始快照。
import {
  StartedService,
  type ClashMode,
  type ConnectionEvents,
  type Groups,
  type Log,
  type OutboundList,
  type ServiceStatus,
  type Status,
} from '@/gen/daemon/started_service_pb'
import { ConnectError } from '@connectrpc/connect'
import { reactive } from 'vue'
import { serverStream } from './serverStream'
import { runStream, type StreamHandle } from './streams'

export interface SubscriptionPayloadMap {
  logs: Log
  connections: ConnectionEvents
  status: Status
  groups: Groups
  outbounds: OutboundList
  clashMode: ClashMode
  serviceStatus: ServiceStatus
}

export type SubscriptionId = keyof SubscriptionPayloadMap

export interface StreamOutage {
  id: SubscriptionId
  message: string
  code?: ConnectError['code']
  terminal: boolean
}

export const RECONNECT_GRACE_MS = 6500

// 仅在持续断流超过 grace 时间或遇到终端错误时暴露给 UI 横幅。
export const streamOutages = reactive<Partial<Record<SubscriptionId, StreamOutage>>>({})
const graceTimers = new Map<SubscriptionId, ReturnType<typeof setTimeout>>()

const clearOutage = (id: SubscriptionId) => {
  const timer = graceTimers.get(id)
  if (timer) {
    clearTimeout(timer)
    graceTimers.delete(id)
  }
  delete streamOutages[id]
}

const reportOutage = (id: SubscriptionId, err: unknown, terminal: boolean) => {
  const code = err instanceof ConnectError ? err.code : undefined
  const message =
    err instanceof ConnectError
      ? err.rawMessage
      : err instanceof Error
        ? err.message
        : String(err)
  const outage: StreamOutage = { id, message, code, terminal }

  if (terminal) {
    clearOutage(id)
    streamOutages[id] = outage
    return
  }

  if (streamOutages[id]) {
    streamOutages[id] = outage
    return
  }

  if (!graceTimers.has(id)) {
    const timer = setTimeout(() => {
      graceTimers.delete(id)
      streamOutages[id] = outage
    }, RECONNECT_GRACE_MS)
    graceTimers.set(id, timer)
  }
}

export const clearAllStreamOutages = () => {
  for (const timer of graceTimers.values()) clearTimeout(timer)
  graceTimers.clear()
  for (const key of Object.keys(streamOutages) as SubscriptionId[]) {
    delete streamOutages[key]
  }
}

// SubscribeStatus / SubscribeConnections 的上报间隔(1s in ns)。
const INTERVAL = 1_000_000_000n

const { method } = StartedService
const factories: Record<SubscriptionId, (signal: AbortSignal) => AsyncIterable<unknown>> = {
  logs: (signal) => serverStream(method.subscribeLog, {}, signal),
  connections: (signal) =>
    serverStream(method.subscribeConnections, { interval: INTERVAL }, signal),
  status: (signal) => serverStream(method.subscribeStatus, { interval: INTERVAL }, signal),
  groups: (signal) => serverStream(method.subscribeGroups, {}, signal),
  outbounds: (signal) => serverStream(method.subscribeOutbounds, {}, signal),
  clashMode: (signal) => serverStream(method.subscribeClashMode, {}, signal),
  serviceStatus: (signal) => serverStream(method.subscribeServiceStatus, {}, signal),
}

export const subscribeStream = <K extends SubscriptionId>(
  id: K,
  onMessage: (msg: SubscriptionPayloadMap[K]) => void,
  onRecover?: () => void,
): StreamHandle => {
  let active = true
  let hadError = false
  const handle = runStream(
    factories[id],
    (msg) => {
      if (!active) return
      if (hadError) {
        hadError = false
        onRecover?.()
      }
      clearOutage(id)
      onMessage(msg as SubscriptionPayloadMap[K])
    },
    {
      onError: (err, terminal) => {
        if (!active) return
        hadError = true
        reportOutage(id, err, terminal)
      },
    },
  )

  return {
    close: () => {
      active = false
      clearOutage(id)
      handle.close()
    },
    retryNow: handle.retryNow,
  }
}
