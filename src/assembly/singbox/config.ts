// sing-box 后端的 config 组装:仅暴露 clash-mode,其余配置项保持默认。
// 通过 SubscribeClashMode(stream ClashMode)保持当前模式实时同步，
// modeList 仍由 GetClashModeStatus 提供(并在重连恢复时刷新)。
import { getSingboxClient } from '@/api/singbox/client'
import type { StreamHandle } from '@/api/singbox/streams'
import { subscribeStream } from '@/api/singbox/subscriptions'
import type { ClashModeStatus } from '@/gen/daemon/started_service_pb'
import { activeBackend } from '@/store/setup'
import type { Config, DNSQuery } from '@/types'
import { configs, defaultConfig } from '../config'
import type { ConfigDriver } from '../driver/types'

let clashModeHandle: StreamHandle | null = null
let clashModeKey = ''

const toConfig = (status: ClashModeStatus): Config => ({
  ...defaultConfig,
  mode: status.currentMode,
  'mode-list': status.modeList,
  modes: status.modeList,
})

const refreshModeStatus = async (sessionKey: string) => {
  const client = getSingboxClient()?.client
  if (!client || activeBackend.value?.uuid !== sessionKey) return
  try {
    const status = await client.getClashModeStatus({})
    if (activeBackend.value?.uuid === sessionKey) {
      configs.value = toConfig(status)
    }
  } catch {
    // 订阅流随后仍会重试
  }
}

const ensureClashModeStream = () => {
  const backend = activeBackend.value
  if (!backend || backend.type !== 'singbox') {
    resetConfig()
    return
  }
  if (clashModeHandle && clashModeKey === backend.uuid) return
  resetConfig()
  const sessionKey = backend.uuid
  clashModeKey = sessionKey
  clashModeHandle = subscribeStream(
    'clashMode',
    (msg) => {
      if (activeBackend.value?.uuid !== sessionKey) {
        resetConfig()
        return
      }
      configs.value = {
        ...configs.value,
        mode: msg.mode,
      }
    },
    () => {
      void refreshModeStatus(sessionKey)
    },
  )
}

export const resetConfig = () => {
  clashModeHandle?.close()
  clashModeHandle = null
  clashModeKey = ''
}

const fetchConfig = async (): Promise<Config> => {
  const client = getSingboxClient()?.client
  if (!client) return { ...defaultConfig }

  ensureClashModeStream()
  const status = await client.getClashModeStatus({})
  return toConfig(status)
}

const unsupported = (what: string) => () =>
  Promise.reject(new Error(`sing-box API does not support ${what}`))

export const configDriver: ConfigDriver = {
  fetch: fetchConfig,
  patch: async (cfg) => {
    if (typeof cfg.mode !== 'string') return
    const client = getSingboxClient()?.client
    if (!client) return
    await client.setClashMode({ mode: cfg.mode })
  },
  reload: unsupported('reloading config'),
  load: unsupported('loading config'),
  updateGeoData: unsupported('updating geo data'),
  flushFakeIP: unsupported('flushing fake IP'),
  flushDNSCache: unsupported('flushing DNS cache'),
  queryDNS: unsupported('DNS query') as () => Promise<DNSQuery>,
}
