// sing-box 后端的系统能力:连通性探测、版本(含 API 版本)、启动时刻与 gRPC 专属动作。
// 存储同步 / 内核升级 / 面板升级等 mihomo 扩展在 sing-box 上没有对应端点,
// 能力表不会点亮这些入口,这里给出明确的拒绝以避免静默跑偏。
import { getSingboxClient, probeSingboxChannel } from '@/api/singbox/client'
import type { StreamHandle } from '@/api/singbox/streams'
import { subscribeStream } from '@/api/singbox/subscriptions'
import {
  ServiceStatus_Type,
  type DeprecatedWarning,
  type ServiceStatus,
} from '@/gen/daemon/started_service_pb'
import { useStorage } from '@/composables/use-storage'
import { activeBackend } from '@/store/setup'
import { computed, ref } from 'vue'
import { apiVersion } from '../backend'
import type { SystemDriver } from '../driver/types'

const unsupported = (what: string) => () =>
  Promise.reject(new Error(`sing-box API does not support ${what}`))

export const singboxServiceStatus = ref<ServiceStatus | null>(null)
export const singboxServiceStarted = computed(
  () =>
    activeBackend.value?.type !== 'singbox' ||
    singboxServiceStatus.value === null ||
    singboxServiceStatus.value.status === ServiceStatus_Type.STARTED,
)

export const singboxDeprecatedWarnings = ref<DeprecatedWarning[]>([])
export const disableDeprecatedWarnings = useStorage<boolean>(
  'config/singbox-disable-deprecated-warnings',
  false,
)
export const deprecatedWarningsDismissed = ref(false)

let serviceStatusHandle: StreamHandle | null = null
let lastWarningsFetchedKey = ''

export const fetchDeprecatedWarnings = async (force = false) => {
  const backend = activeBackend.value
  const client = getSingboxClient()?.client
  if (!backend || backend.type !== 'singbox' || !client || disableDeprecatedWarnings.value) {
    singboxDeprecatedWarnings.value = []
    return
  }
  const key = backend.uuid
  if (!force && lastWarningsFetchedKey === key) return
  lastWarningsFetchedKey = key
  try {
    const res = await client.getDeprecatedWarnings({})
    if (activeBackend.value?.uuid === key) {
      singboxDeprecatedWarnings.value = res.warnings
    }
  } catch {
    lastWarningsFetchedKey = ''
  }
}

export const dismissDeprecatedWarnings = () => {
  deprecatedWarningsDismissed.value = true
}

export const startSingboxServiceStatus = () => {
  stopSingboxServiceStatus()
  if (activeBackend.value?.type !== 'singbox') return

  const sessionUuid = activeBackend.value.uuid
  serviceStatusHandle = subscribeStream<ServiceStatus>('serviceStatus', (status) => {
    if (activeBackend.value?.uuid !== sessionUuid) return
    const prev = singboxServiceStatus.value?.status
    singboxServiceStatus.value = status
    if (status.status === ServiceStatus_Type.STARTED && prev !== ServiceStatus_Type.STARTED) {
      deprecatedWarningsDismissed.value = false
      void fetchDeprecatedWarnings(true)
    } else if (
      status.status !== ServiceStatus_Type.STARTED &&
      status.status !== ServiceStatus_Type.STARTING
    ) {
      singboxDeprecatedWarnings.value = []
    }
  })
}

export const stopSingboxServiceStatus = () => {
  serviceStatusHandle?.close()
  serviceStatusHandle = null
  singboxServiceStatus.value = null
  singboxDeprecatedWarnings.value = []
  deprecatedWarningsDismissed.value = false
  lastWarningsFetchedKey = ''
}

export const systemDriver: SystemDriver = {
  probe: (backend, timeout, signal) => probeSingboxChannel(backend, timeout, signal),

  fetchVersion: async () => {
    const client = getSingboxClient()?.client
    if (!client) return ''

    const res = await client.getVersion({})

    apiVersion.value = res.apiVersion

    return res.version.includes('sing-box') ? res.version : `sing-box ${res.version}`
  },

  startedAt: async () => {
    const client = getSingboxClient()?.client
    if (!client) return 0

    try {
      const res = await client.getStartedAt({})

      return Number(res.startedAt)
    } catch {
      return 0
    }
  },

  upgradeCore: unsupported('upgrading core'),
  restartCore: unsupported('restarting core'),
  upgradeUI: unsupported('upgrading dashboard'),
  getStorage: unsupported('settings sync') as () => Promise<Record<string, unknown>>,
  setStorage: unsupported('settings sync'),
  deleteStorage: unsupported('settings sync'),
}
