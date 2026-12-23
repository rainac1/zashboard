// sing-box 后端的日志订阅:拿到原始 gRPC Log,保留 ANSI 颜色码、
// 按选定的级别过滤并映射级别。使用 50ms 批处理窗口降低高频日志渲染抖动。
import { getSingboxClient } from '@/api/singbox/client'
import { createBatcher } from '@/api/singbox/streams'
import { subscribeStream } from '@/api/singbox/subscriptions'
import { LOG_LEVEL } from '@/constant'
import { LogLevel as PbLogLevel, type Log as PbLog } from '@/gen/daemon/started_service_pb'
import type { Log } from '@/types'
import { ref } from 'vue'
import type { LogsDriver } from '../driver/types'

export const singboxDefaultLogLevel = ref<Log['type'] | null>(null)

const logLevelToType = (level: PbLogLevel): Log['type'] => {
  switch (level) {
    case PbLogLevel.PANIC:
      return LOG_LEVEL.Panic
    case PbLogLevel.FATAL:
      return LOG_LEVEL.Fatal
    case PbLogLevel.ERROR:
      return LOG_LEVEL.Error
    case PbLogLevel.WARN:
      return LOG_LEVEL.Warning
    case PbLogLevel.DEBUG:
      return LOG_LEVEL.Debug
    case PbLogLevel.TRACE:
      return LOG_LEVEL.Trace
    default:
      return LOG_LEVEL.Info
  }
}

const logLevelFilterFromParam = (level?: string): PbLogLevel | null | undefined => {
  switch (level?.toLowerCase()) {
    case 'panic':
      return PbLogLevel.PANIC
    case 'fatal':
      return PbLogLevel.FATAL
    case 'error':
      return PbLogLevel.ERROR
    case 'warning':
    case 'warn':
      return PbLogLevel.WARN
    case 'info':
      return PbLogLevel.INFO
    case 'debug':
      return PbLogLevel.DEBUG
    case 'trace':
      return PbLogLevel.TRACE
    case 'silent':
      return null
    default:
      return undefined
  }
}

export const logsDriver: LogsDriver = {
  subscribe: (level, onBatch, onReset) => {
    const levelFilter = logLevelFilterFromParam(level)
    const batcher = createBatcher<PbLog>((messages) => {
      const batch: Log[] = []
      let shouldReset = false
      for (const msg of messages) {
        if (msg.reset) {
          shouldReset = true
          batch.length = 0
        }
        if (msg.defaultLevel !== undefined) {
          singboxDefaultLogLevel.value = logLevelToType(msg.defaultLevel)
        }
        for (const m of msg.messages) {
          if (levelFilter === null || (levelFilter !== undefined && m.level > levelFilter)) continue
          batch.push({ type: logLevelToType(m.level), payload: m.message })
        }
      }
      if (shouldReset) onReset?.()
      if (batch.length) onBatch(batch)
    })

    const handle = subscribeStream<PbLog>('logs', (msg) => {
      batcher.push(msg)
    })

    return {
      close: () => {
        batcher.clear()
        handle.close()
      },
    }
  },
  clear: async () => {
    const client = getSingboxClient()?.client
    if (!client) return
    await client.clearLogs({})
  },
}
