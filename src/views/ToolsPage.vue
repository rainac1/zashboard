<template>
  <div class="relative flex h-full min-h-0 flex-col">
    <CtrlsBar>
      <div class="flex items-center gap-2 p-2">
        <SegmentedControl
          v-model="activeTab"
          :options="tabOptions"
        />
      </div>
    </CtrlsBar>

    <div
      class="min-h-0 flex-1 overflow-y-auto"
      :style="padding"
    >
      <KeepAlive>
        <NetworkToolsPanel v-if="activeTab === TOOLS_TAB_TYPE.network" />
        <UsbipPanel
          v-else-if="activeTab === TOOLS_TAB_TYPE.usbip"
          :servers="usbipServers"
        />
        <OpenVPNPanel
          v-else-if="activeTab === TOOLS_TAB_TYPE.openvpn"
          :endpoints="openvpnEndpoints"
        />
        <OpenConnectPanel
          v-else-if="activeTab === TOOLS_TAB_TYPE.openconnect"
          :endpoints="openconnectEndpoints"
        />
        <VPNPanel
          v-else-if="activeTab === TOOLS_TAB_TYPE.vpn"
          :endpoints="vpnEndpoints"
        />
        <TailscalePanel
          v-else
          :endpoints="tailscaleEndpoints"
          @ssh="openSSH"
        />
      </KeepAlive>
    </div>

    <!-- SSH terminal overlay: only reachable by connecting to a Tailscale peer.
         While open, TerminalPanel tracks the visual viewport (useViewportHeight),
         so this content area already shrinks above the soft keyboard. -->
    <div
      v-if="sshSession"
      class="absolute inset-0 z-200"
    >
      <TerminalPanel
        :launch="sshSession"
        :endpoints="tailscaleEndpoints"
        @close="sshSession = undefined"
      />
    </div>

    <DialogWrapper
      v-model="leaveDialogOpen"
      :title="$t('usbipStopSharingTitle')"
    >
      <div class="flex flex-col gap-4">
        <p class="text-base-content/80 text-sm">{{ $t('usbipStopSharingMessage') }}</p>
        <div class="flex justify-end gap-2">
          <button
            class="btn btn-sm rounded-lg"
            @click="cancelLeave"
          >
            {{ $t('cancel') }}
          </button>
          <button
            class="btn btn-primary btn-sm rounded-lg"
            @click="confirmLeave"
          >
            {{ $t('leave') }}
          </button>
        </div>
      </div>
    </DialogWrapper>
  </div>
</template>

<script setup lang="ts">
import { can } from '@/assembly/backend'
import { singboxServiceStarted } from '@/assembly/session'
import { getSingboxClient, runStream, serverStream } from '@/assembly/tools'
import CtrlsBar from '@/components/common/CtrlsBar.vue'
import DialogWrapper from '@/components/common/DialogWrapper.vue'
import SegmentedControl, { type SegmentOption } from '@/components/common/SegmentedControl.vue'
import NetworkToolsPanel from '@/components/tools/NetworkToolsPanel.vue'
import OpenConnectPanel from '@/components/tools/OpenConnectPanel.vue'
import OpenVPNPanel from '@/components/tools/OpenVPNPanel.vue'
import TailscalePanel from '@/components/tools/TailscalePanel.vue'
import TerminalPanel from '@/components/tools/TerminalPanel.vue'
import UsbipPanel from '@/components/tools/UsbipPanel.vue'
import VPNPanel from '@/components/tools/VPNPanel.vue'
import { taildropSendSessions } from '@/composables/taildropSend'
import type { SSHSessionOptions } from '@/composables/tailscaleSSH'
import { usePaddingForViews } from '@/composables/use-padding-for-views'
import { hasActiveUsbipSharing } from '@/composables/usbipProvider'
import {
  StartedService,
  type OpenConnectEndpointStatus,
  type OpenVPNEndpointStatus,
  type TailscaleEndpointStatus,
  type USBIPServerStatus,
  type VPNEndpointStatus,
} from '@/gen/daemon/started_service_pb'
import { Code, ConnectError } from '@connectrpc/connect'
import { language } from '@/store/settings'
import { activeUuid } from '@/store/setup'
import {
  CpuChipIcon,
  GlobeAltIcon,
  ShareIcon,
  ShieldCheckIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/vue/24/outline'
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave, useRouter, type RouteLocationNormalized } from 'vue-router'

enum TOOLS_TAB_TYPE {
  network = 'tools',
  usbip = 'usbip',
  vpn = 'vpn',
  openvpn = 'openvpn',
  openconnect = 'openconnect',
  tailscale = 'tailscale',
}

const { t } = useI18n()
const router = useRouter()

const activeTab = ref<string>(TOOLS_TAB_TYPE.network)

const usbipSupported = computed(() => can('usbip'))
const openvpnSupported = computed(() => can('openvpn'))
const openconnectSupported = computed(() => can('openconnect'))
const taildropSupported = computed(() => can('taildrop'))

const tailscaleEndpoints = ref<TailscaleEndpointStatus[]>([])
const vpnEndpoints = ref<VPNEndpointStatus[]>([])
const vpnLegacyFallback = ref(false)
const openvpnEndpoints = ref<OpenVPNEndpointStatus[]>([])
const openconnectEndpoints = ref<OpenConnectEndpointStatus[]>([])
const usbipServers = ref<USBIPServerStatus[]>([])

// Keep the status subscriptions at page level: the service tabs cannot mount
// first to discover whether they should be visible. Each effect also restarts
// its stream when the active sing-box backend or UI language changes (so
// server-localized stateText updates immediately).
watchEffect((onCleanup) => {
  void language.value
  tailscaleEndpoints.value = []
  if (!singboxServiceStarted.value || !getSingboxClient()) return

  const handle = runStream(
    (signal) => serverStream(StartedService.method.subscribeTailscaleStatus, {}, signal),
    (message) => (tailscaleEndpoints.value = message.endpoints),
  )
  onCleanup(handle.close)
})

watch(activeUuid, () => {
  vpnLegacyFallback.value = false
})

watchEffect((onCleanup) => {
  void language.value
  vpnEndpoints.value = []
  if (
    vpnLegacyFallback.value ||
    !singboxServiceStarted.value ||
    !openvpnSupported.value ||
    !getSingboxClient()
  ) {
    return
  }

  const handle = runStream(
    (signal) => serverStream(StartedService.method.subscribeVPNStatus, {}, signal),
    (message) => {
      vpnEndpoints.value = message.endpoints
      vpnLegacyFallback.value = false
    },
    {
      onError: (err, terminal) => {
        if (terminal && err instanceof ConnectError && err.code === Code.Unimplemented) {
          vpnLegacyFallback.value = true
        }
      },
    },
  )
  onCleanup(handle.close)
})

watchEffect((onCleanup) => {
  void language.value
  openvpnEndpoints.value = []
  if (
    !vpnLegacyFallback.value ||
    !singboxServiceStarted.value ||
    !openvpnSupported.value ||
    !getSingboxClient()
  ) {
    return
  }

  const handle = runStream(
    (signal) => serverStream(StartedService.method.subscribeOpenVPNStatus, {}, signal),
    (message) => (openvpnEndpoints.value = message.endpoints),
  )
  onCleanup(handle.close)
})

watchEffect((onCleanup) => {
  void language.value
  openconnectEndpoints.value = []
  if (
    !vpnLegacyFallback.value ||
    !singboxServiceStarted.value ||
    !openconnectSupported.value ||
    !getSingboxClient()
  ) {
    return
  }

  const handle = runStream(
    (signal) => serverStream(StartedService.method.subscribeOpenConnectStatus, {}, signal),
    (message) => (openconnectEndpoints.value = message.endpoints),
  )
  onCleanup(handle.close)
})

watchEffect((onCleanup) => {
  usbipServers.value = []
  if (!singboxServiceStarted.value || !usbipSupported.value || !getSingboxClient()) return

  const handle = runStream(
    (signal) => serverStream(StartedService.method.subscribeUSBIPServerStatus, {}, signal),
    (message) => (usbipServers.value = message.servers),
  )
  onCleanup(handle.close)
})

const tailscaleTabCount = computed<string | number | undefined>(() => {
  const needsAttention = tailscaleEndpoints.value.some(
    (endpoint) =>
      endpoint.backendState === 'NeedsLogin' ||
      endpoint.backendState === 'NeedsMachineAuth' ||
      taildropSendSessions(endpoint.endpointTag).some((session) => session.error !== ''),
  )
  if (needsAttention) return '!'
  if (!taildropSupported.value) return undefined
  const unread = tailscaleEndpoints.value.reduce(
    (total, endpoint) => total + endpoint.unreadFileCount,
    0,
  )
  return unread > 0 ? unread : undefined
})

const openvpnTabCount = computed<string | undefined>(() =>
  openvpnEndpoints.value.some(
    (endpoint) => endpoint.state === 'auth-pending' || endpoint.state === 'error',
  )
    ? '!'
    : undefined,
)

const openconnectTabCount = computed<string | undefined>(() =>
  openconnectEndpoints.value.some(
    (endpoint) => endpoint.state === 'auth-pending' || endpoint.state === 'error',
  )
    ? '!'
    : undefined,
)

const vpnTabCount = computed<string | undefined>(() =>
  vpnEndpoints.value.some(
    (endpoint) => endpoint.state === 'auth-pending' || endpoint.state === 'error',
  )
    ? '!'
    : undefined,
)

const tabOptions = computed<SegmentOption[]>(() => [
  { value: TOOLS_TAB_TYPE.network, label: t(TOOLS_TAB_TYPE.network), icon: WrenchScrewdriverIcon },
  ...(tailscaleEndpoints.value.length > 0
    ? [
        {
          value: TOOLS_TAB_TYPE.tailscale,
          label: t(TOOLS_TAB_TYPE.tailscale),
          icon: ShareIcon,
          count: tailscaleTabCount.value,
        },
      ]
    : []),
  ...(vpnEndpoints.value.length > 0
    ? [
        {
          value: TOOLS_TAB_TYPE.vpn,
          label: t(TOOLS_TAB_TYPE.vpn),
          icon: ShieldCheckIcon,
          count: vpnTabCount.value,
        },
      ]
    : []),
  ...(vpnLegacyFallback.value && openvpnSupported.value && openvpnEndpoints.value.length > 0
    ? [
        {
          value: TOOLS_TAB_TYPE.openvpn,
          label: t(TOOLS_TAB_TYPE.openvpn),
          icon: ShieldCheckIcon,
          count: openvpnTabCount.value,
        },
      ]
    : []),
  ...(vpnLegacyFallback.value && openconnectSupported.value && openconnectEndpoints.value.length > 0
    ? [
        {
          value: TOOLS_TAB_TYPE.openconnect,
          label: t(TOOLS_TAB_TYPE.openconnect),
          icon: GlobeAltIcon,
          count: openconnectTabCount.value,
        },
      ]
    : []),
  ...(usbipSupported.value && usbipServers.value.length > 0
    ? [{ value: TOOLS_TAB_TYPE.usbip, label: t(TOOLS_TAB_TYPE.usbip), icon: CpuChipIcon }]
    : []),
])

// A service may disappear after a reload or backend switch. Never leave the
// segmented control pointing at a tab that is no longer rendered.
watch(tabOptions, (options) => {
  if (!options.some((option) => option.value === activeTab.value)) {
    activeTab.value = TOOLS_TAB_TYPE.network
  }
})

// Warn before leaving the Tools page while WebUSB devices are being shared,
// since unmounting tears down the ProvideUSBDevices stream.
const leaveDialogOpen = ref(false)
let pendingRoute: RouteLocationNormalized | null = null
let allowNextLeave = false

onBeforeRouteLeave((to) => {
  if (allowNextLeave || !hasActiveUsbipSharing.value) {
    allowNextLeave = false
    return true
  }
  pendingRoute = to
  leaveDialogOpen.value = true
  return false
})

const cancelLeave = () => {
  leaveDialogOpen.value = false
  pendingRoute = null
}

const confirmLeave = () => {
  const target = pendingRoute
  leaveDialogOpen.value = false
  pendingRoute = null
  if (!target) return
  allowNextLeave = true
  void router.push(target)
}

const onBeforeUnload = (event: BeforeUnloadEvent) => {
  if (!hasActiveUsbipSharing.value) return
  event.preventDefault()
}

onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))

// On mobile the CtrlsBar floats fixed over the top, so the scroll area needs
// padding to keep its content clear of the bar.
const { padding } = usePaddingForViews({
  offsetTop: 0,
  offsetBottom: 8,
})

// The terminal is reachable only by launching SSH from a Tailscale peer; it
// opens as an overlay over the tools page and closing it returns here. The
// `seq` re-mounts the terminal even when connecting to the same peer again.
const sshSession = ref<SSHSessionOptions & { seq: number }>()
const openSSH = (session: SSHSessionOptions) => {
  sshSession.value = { ...session, seq: (sshSession.value?.seq ?? 0) + 1 }
}
</script>
