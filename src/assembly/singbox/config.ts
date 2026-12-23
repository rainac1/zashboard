// sing-box 后端的 config 组装:仅暴露 clash-mode,其余配置项保持默认。
// 通过 SubscribeClashMode 保持模式与外部客户端实时同步。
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

const ensureClashModeStream = () => {
  const backend = activeBackend.value
  if (!backend || backend.type !== 'singbox') {
    resetConfig()
    return
  }
  if (clashModeHandle && clashModeKey === backend.uuid) return
  resetConfig()
  clashModeKey = backend.uuid
  clashModeHandle = subscribeStream<ClashModeStatus>('clashMode', (status) => {
    if (activeBackend.value?.uuid !== clashModeKey) {
      resetConfig()
      return
    }
    configs.value = toConfig(status)
  })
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
