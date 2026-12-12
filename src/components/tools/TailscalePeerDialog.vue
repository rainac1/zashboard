<template>
  <DialogWrapper
    v-model="isOpen"
    :title="peerDisplayName(peer)"
  >
    <template #title-right>
      <span
        class="ml-2 rounded-full px-2 py-0.5 text-[0.65rem]"
        :class="
          peer.online ? 'bg-success/15 text-success' : 'bg-base-content/10 text-base-content/60'
        "
      >
        {{ peer.online ? $t('connected') : $t('notConnected') }}
      </span>
    </template>

    <div class="flex flex-col gap-4 text-sm">
      <!-- Network & self auth actions -->
      <template v-if="isSelf && (endpoint.networkName || interactiveAuth)">
        <section
          v-if="endpoint.networkName"
          class="flex flex-col gap-1"
        >
          <div class="text-base-content/45 px-1 text-xs">{{ $t('networkLabel') }}</div>
          <div class="divide-base-content/8 bg-base-200/40 divide-y overflow-hidden rounded-xl">
            <DataRow :label="$t('networkLabel')">{{ endpoint.networkName }}</DataRow>
          </div>
        </section>

        <div
          v-if="interactiveAuth && !confirmingLogout"
          class="flex flex-wrap justify-end gap-2"
        >
          <button
            v-if="reauthenticateSupported"
            class="btn btn-sm rounded-lg"
            @click="reauthenticate"
          >
            <KeyIcon class="h-4 w-4" />
            {{ $t('reauthenticate') }}
          </button>
          <button
            class="btn btn-error btn-soft btn-sm rounded-lg"
            @click="confirmingLogout = true"
          >
            <ArrowRightOnRectangleIcon class="h-4 w-4" />
            {{ $t('logout') }}
          </button>
        </div>

        <div
          v-if="interactiveAuth && confirmingLogout"
          class="bg-error/10 border-error/25 flex flex-col gap-3 rounded-xl border p-3"
        >
          <p class="text-base-content/85 text-sm">{{ $t('tailscaleLogoutConfirm') }}</p>
          <div class="flex justify-end gap-2">
            <button
              class="btn btn-sm rounded-lg"
              @click="confirmingLogout = false"
            >
              {{ $t('cancel') }}
            </button>
            <button
              class="btn btn-error btn-sm rounded-lg"
              @click="logout"
            >
              {{ $t('logout') }}
            </button>
          </div>
        </div>
      </template>

      <!-- Addresses -->
      <section class="flex flex-col gap-1">
        <div class="text-base-content/45 px-1 text-xs">{{ $t('addresses') }}</div>
        <div class="divide-base-content/8 bg-base-200/40 divide-y overflow-hidden rounded-xl">
          <CopyLine
            v-if="magicDNS"
            label="MagicDNS"
            :value="magicDNS"
          />
          <CopyLine
            :label="$t('hostnameLabel')"
            :value="peer.hostName"
          />
          <CopyLine
            v-if="ipv4"
            label="IPv4"
            :value="ipv4"
          />
          <CopyLine
            v-if="ipv6"
            label="IPv6"
            :value="ipv6"
          />
        </div>
      </section>

      <!-- Ping -->
      <section
        v-if="!isSelf && peer.online"
        class="flex flex-col gap-1"
      >
        <div class="flex items-center justify-between">
          <span class="text-base-content/45 px-1 text-xs">{{ $t('ping') }}</span>
          <button
            class="btn btn-ghost btn-xs"
            @click="pingRunning ? stopPing() : startPing()"
          >
            <component
              :is="pingRunning ? StopIcon : PlayIcon"
              class="h-4 w-4"
            />
          </button>
        </div>
        <div
          v-if="pingError"
          class="text-error py-1"
        >
          {{ pingError }}
        </div>
        <template v-if="pingLatest">
          <div class="divide-base-content/8 bg-base-200/40 divide-y overflow-hidden rounded-xl">
            <DataRow :label="pingConnectionLabel">
              {{ pingLatest.latencyMs.toFixed(1) }} ms
            </DataRow>
            <DataRow
              v-if="!pingLatest.isDirect && pingLatest.peerRelay"
              :label="$t('peerRelay')"
            >
              {{ pingLatest.peerRelay }}
            </DataRow>
            <DataRow
              v-if="!pingLatest.isDirect && !pingLatest.peerRelay && pingLatest.derpRegionCode"
              :label="$t('derpRegion')"
            >
              {{ pingLatest.derpRegionCode }}
            </DataRow>
            <DataRow
              v-if="pingLatest.isDirect && pingLatest.endpoint"
              :label="$t('endpointLabel')"
            >
              {{ pingLatest.endpoint }}
            </DataRow>
          </div>
          <PingSparkline
            :data="pingHistory"
            :color="pingLatest.isDirect ? 'var(--color-success)' : 'var(--color-info)'"
            class="text-primary mt-1"
          />
        </template>
        <div
          v-else-if="pingRunning"
          class="py-1 opacity-60"
        >
          {{ $t('connecting') }}
        </div>
        <div
          v-else
          class="py-1 opacity-60"
        >
          {{ $t('noData') }}
        </div>
      </section>

      <!-- Details -->
      <section class="flex flex-col gap-1">
        <div class="text-base-content/45 px-1 text-xs">{{ $t('detailsLabel') }}</div>
        <div class="divide-base-content/8 bg-base-200/40 divide-y overflow-hidden rounded-xl">
          <DataRow
            v-if="peer.os"
            :label="$t('osLabel')"
          >
            {{ peer.os }}
          </DataRow>
          <DataRow :label="$t('keyExpiry')">{{ keyExpiryText }}</DataRow>
          <DataRow
            v-if="!peer.online && peer.lastSeen > 0n"
            :label="$t('lastSeen')"
          >
            {{ lastSeenText }}
          </DataRow>
          <DataRow
            v-if="peer.exitNodeOption"
            :label="$t('exitNode')"
          >
            {{ peer.exitNode ? $t('activeLabel') : $t('availableLabel') }}
          </DataRow>
          <DataRow
            v-if="peer.shareeNode"
            :label="$t('sharedIn')"
          >
            {{ $t('yes') }}
          </DataRow>
        </div>
      </section>

      <!-- Taildrop -->
      <section
        v-if="canSendFiles"
        class="flex flex-col gap-1"
      >
        <div class="text-base-content/45 px-1 text-xs">Taildrop</div>
        <button
          class="border-base-content/15 text-base-content/60 hover:border-primary hover:text-primary flex min-h-16 w-full items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-3 text-center text-sm transition-colors"
          :class="dropActive && 'border-primary text-primary bg-primary/10'"
          @click="emit('pickFiles')"
          @dragover="onDragOver"
          @dragleave="onDragLeave"
          @drop="onDrop"
        >
          <ArrowUpTrayIcon class="h-5 w-5 shrink-0" />
          {{ $t('taildropDropHint') }}
        </button>
      </section>

      <!-- SSH actions -->
      <div
        v-if="sshAvailable"
        class="flex justify-end gap-2 pt-1"
      >
        <button
          v-if="sshRemembered"
          class="btn btn-sm rounded-lg"
          @click="emit('editSsh')"
        >
          {{ $t('editSSHConfiguration') }}
        </button>
        <button
          class="btn btn-primary btn-sm rounded-lg"
          @click="emit('connectSsh')"
        >
          <CommandLineIcon class="h-4 w-4" />
          {{ $t('connectViaSSH') }}
        </button>
      </div>
    </div>
  </DialogWrapper>
</template>

<script setup lang="ts">
import { can } from '@/assembly/backend'
import { getSingboxClient } from '@/assembly/tools'
import DialogWrapper from '@/components/common/DialogWrapper.vue'
import PingSparkline from '@/components/tools/PingSparkline.vue'
import { peerDisplayName, sshPrefs } from '@/composables/tailscaleSSH'
import type {
  TailscaleEndpointStatus,
  TailscalePeer,
  TailscalePingResponse,
} from '@/gen/daemon/started_service_pb'
import { showNotification } from '@/helper/notification'
import { getRequestErrorMessage } from '@/helper/request-error'
import {
  ArrowRightOnRectangleIcon,
  ArrowUpTrayIcon,
  CommandLineIcon,
  DocumentDuplicateIcon,
  KeyIcon,
  PlayIcon,
  StopIcon,
} from '@heroicons/vue/24/outline'
import { useClipboard, useNow } from '@vueuse/core'
import dayjs from 'dayjs'
import { computed, defineComponent, h, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  endpoint: TailscaleEndpointStatus
  peer: TailscalePeer
  isSelf: boolean
  canSendFiles?: boolean
}>()
const isOpen = defineModel<boolean>()
const emit = defineEmits<{
  connectSsh: []
  editSsh: []
  pickFiles: []
  sendFiles: [files: File[]]
}>()

const { t } = useI18n()
const { copy } = useClipboard()
const now = useNow({ interval: 30_000 })

const reportError = (error: unknown) => {
  showNotification({ content: getRequestErrorMessage(error), type: 'alert-error' })
}

const interactiveAuth = computed(() => props.isSelf && !props.endpoint.keyAuth)
const reauthenticateSupported = computed(() => can('tailscaleReauthenticate'))
const confirmingLogout = ref(false)

const reauthenticate = () => {
  getSingboxClient()
    ?.client.tailscaleReauthenticate({ endpointTag: props.endpoint.endpointTag })
    .catch(reportError)
  isOpen.value = false
}

const logout = () => {
  confirmingLogout.value = false
  getSingboxClient()
    ?.client.tailscaleLogout({ endpointTag: props.endpoint.endpointTag })
    .catch(reportError)
  isOpen.value = false
}

const DataRow = defineComponent({
  props: { label: String },
  setup:
    (rowProps, { slots }) =>
    () =>
      h('div', { class: 'flex min-h-11 items-center justify-between gap-3 px-4 py-2' }, [
        h('span', { class: 'text-base-content/55' }, rowProps.label),
        h('span', { class: 'text-right break-all' }, slots.default?.()),
      ]),
})

const copyValue = (value?: string) => {
  if (!value) return
  copy(value)
  showNotification({ content: 'copySuccess', type: 'alert-success', timeout: 2000 })
}

const CopyLine = defineComponent({
  props: { label: String, value: String },
  setup: (lineProps) => () =>
    h('div', { class: 'flex min-h-11 items-center justify-between gap-3 px-4 py-2' }, [
      h('span', { class: 'text-base-content/55' }, lineProps.label),
      h('div', { class: 'flex items-center gap-2' }, [
        h('span', { class: 'text-right break-all' }, lineProps.value),
        h(
          'button',
          {
            class: 'btn btn-ghost btn-xs btn-circle shrink-0',
            onClick: () => copyValue(lineProps.value),
            title: t('copy'),
            'aria-label': t('copy'),
          },
          h(DocumentDuplicateIcon, { class: 'h-4 w-4' }),
        ),
      ]),
    ]),
})

const magicDNS = computed(() => props.peer.dnsName.replace(/\.$/, ''))
const ipv4 = computed(() => props.peer.tailscaleIPs.find((a) => !a.includes(':')))
const ipv6 = computed(() => props.peer.tailscaleIPs.find((a) => a.includes(':')))

const fromNow = (epochSeconds: bigint) => {
  void now.value
  return dayjs(Number(epochSeconds) * 1000).fromNow()
}
const keyExpiryText = computed(() => {
  if (props.peer.expired) return t('expired')
  if (props.peer.keyExpiry > 0n) return fromNow(props.peer.keyExpiry)
  return t('disabledLabel')
})
const lastSeenText = computed(() => fromNow(props.peer.lastSeen))

const sshAvailable = computed(
  () => !props.isSelf && props.peer.online && props.peer.sshHostKeys.length > 0,
)
const sshRemembered = computed(() => sshPrefs.value[props.peer.stableID]?.remember ?? false)

// --- Taildrop drop zone ---
const dropActive = ref(false)

const onDragOver = (event: DragEvent) => {
  if (!event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'copy'
  dropActive.value = true
}

const onDragLeave = (event: DragEvent) => {
  const related = event.relatedTarget
  if (related instanceof Node && (event.currentTarget as HTMLElement).contains(related)) return
  dropActive.value = false
}

const onDrop = (event: DragEvent) => {
  event.preventDefault()
  dropActive.value = false
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (files.length > 0) emit('sendFiles', files)
}

// --- Ping ---
const pingRunning = ref(false)
const pingError = ref('')
const pingLatest = ref<TailscalePingResponse>()
const pingHistory = ref<number[]>([])
let pingController: AbortController | null = null

const pingConnectionLabel = computed(() => {
  if (!pingLatest.value) return ''
  if (pingLatest.value.isDirect) return t('directConnection')
  if (pingLatest.value.peerRelay) return t('peerRelayConnection')
  return t('derpRelayed')
})

const startPing = async () => {
  const c = getSingboxClient()
  if (!c) return
  pingRunning.value = true
  pingError.value = ''
  pingLatest.value = undefined
  pingHistory.value = []
  pingController = new AbortController()
  try {
    for await (const res of c.client.startTailscalePing(
      { endpointTag: props.endpoint.endpointTag, peerIP: props.peer.tailscaleIPs[0] ?? '' },
      { signal: pingController.signal },
    )) {
      if (res.error) {
        pingError.value = res.error
        continue
      }
      pingLatest.value = res
      const next = pingHistory.value.concat(res.latencyMs)
      pingHistory.value = next.length > 30 ? next.slice(next.length - 30) : next
    }
  } catch (e) {
    if (!pingController.signal.aborted) pingError.value = getRequestErrorMessage(e)
  } finally {
    pingRunning.value = false
  }
}

const stopPing = () => {
  pingController?.abort()
  pingRunning.value = false
}

const resetPing = () => {
  stopPing()
  pingError.value = ''
  pingLatest.value = undefined
  pingHistory.value = []
}

// Stop pinging and clear stale results whenever the dialog closes or the
// dialog instance is reused for a different peer.
watch(isOpen, (open) => {
  if (!open) {
    resetPing()
    confirmingLogout.value = false
  }
})

watch(
  () => props.peer.stableID,
  () => {
    resetPing()
    confirmingLogout.value = false
  },
)

onBeforeUnmount(stopPing)
</script>
