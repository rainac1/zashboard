<template>
  <div class="mx-auto flex max-w-2xl flex-col p-2 sm:p-4">
    <template
      v-for="endpoint in endpoints"
      :key="`${endpoint.endpointType}:${endpoint.endpointTag}`"
    >
      <div class="settings-section-label flex items-center justify-between gap-2 normal-case">
        <span class="flex items-center gap-2 tracking-normal">
          <span class="text-base-content/90 text-sm font-semibold">
            {{ endpoint.endpointTag || endpoint.protocolName || 'VPN' }}
          </span>
          <span
            v-if="endpoint.protocolName && endpoint.endpointTag"
            class="text-base-content/45 text-xs"
          >
            {{ endpoint.protocolName }}
          </span>
          <span
            class="rounded-full px-2 py-0.5 text-[0.65rem] tracking-normal"
            :class="statePill(endpoint.state)"
          >
            {{ endpoint.stateText || endpoint.state || $t('unknown') }}
          </span>
        </span>
      </div>

      <div
        v-if="endpoint.error"
        class="text-error/90 px-1 pb-1 text-xs"
      >
        {{ endpoint.error }}
      </div>

      <div
        v-if="endpoint.state === 'connected' && endpoint.tunnelInfo"
        class="settings-grid"
      >
        <div
          v-for="line in tunnelLines(endpoint.tunnelInfo)"
          :key="line.label"
          class="setting-item"
        >
          <span class="setting-item-label shrink-0">{{ line.label }}</span>
          <span
            class="text-base-content/50 truncate text-sm"
            :class="line.mono && 'font-mono'"
            >{{ line.value }}</span
          >
        </div>
      </div>

      <template v-if="endpoint.state === 'auth-pending' && endpoint.authChallenge">
        <div class="settings-section-label">{{ $t('ovpnAuthentication') }}</div>
        <div class="settings-grid p-3">
          <blockquote
            v-if="endpoint.authChallenge.banner"
            class="border-base-content/20 bg-base-200/40 text-base-content/75 mb-2 rounded-lg border-l-2 px-3 py-2 text-xs whitespace-pre-wrap"
          >
            {{ endpoint.authChallenge.banner }}
          </blockquote>

          <p
            v-if="endpoint.authChallenge.message"
            class="text-base-content/70 pb-2 text-sm"
          >
            {{ endpoint.authChallenge.message }}
          </p>

          <p
            v-if="endpoint.authChallenge.error"
            class="text-error pb-2 text-xs"
          >
            {{ endpoint.authChallenge.error }}
          </p>

          <template v-if="endpoint.authChallenge.challenge.case === 'browser'">
            <p class="text-base-content/60 pb-2 text-sm">
              {{ $t('openconnectBrowserSSORequiresDesktop') }}
            </p>
            <button
              class="btn btn-ghost btn-sm"
              @click="cancelChallenge(endpoint.endpointTag, endpoint.authChallenge.id)"
            >
              {{ $t('ovpnCancel') }}
            </button>
          </template>

          <template v-else-if="endpoint.authChallenge.challenge.case === 'openURL'">
            <div class="flex flex-wrap items-center gap-2">
              <a
                v-if="isHttpUrl(endpoint.authChallenge.challenge.value)"
                :href="endpoint.authChallenge.challenge.value"
                target="_blank"
                rel="noreferrer"
                class="btn btn-primary btn-sm"
              >
                {{ $t('ovpnOpenAuthURL') }}
              </a>
              <button
                class="btn btn-ghost btn-sm"
                @click="openQR(endpoint.authChallenge.challenge.value)"
              >
                <QrCodeIcon class="h-4 w-4" />
                {{ $t('showAuthQR') }}
              </button>
              <button
                class="btn btn-ghost btn-sm"
                @click="cancelChallenge(endpoint.endpointTag, endpoint.authChallenge.id)"
              >
                {{ $t('ovpnCancel') }}
              </button>
            </div>
          </template>

          <div
            v-if="challengePhase(endpoint) === 'submitted'"
            class="text-base-content/60 flex items-center gap-2 py-2 text-sm"
            role="status"
          >
            <span class="loading loading-spinner loading-xs" />
            {{ $t('ovpnVerifying') }}
          </div>

          <form
            v-else-if="endpoint.authChallenge.challenge.case === 'form'"
            class="flex flex-col gap-3"
            @submit.prevent="submitForm(endpoint)"
          >
            <div
              v-if="Number(endpoint.authChallenge.deadline) > 0"
              class="font-mono text-sm tabular-nums"
              :class="isExpired(endpoint) ? 'text-error' : 'text-base-content/60'"
            >
              {{ formatCountdown(endpoint) }}
            </div>
            <label
              v-for="field in endpoint.authChallenge.challenge.value.fields"
              :key="field.submissionKey"
              class="flex flex-col gap-1"
            >
              <span class="text-base-content/60 text-xs">{{ field.label || field.name }}</span>
              <select
                v-if="field.kind === 'select'"
                v-model="getFormValues(endpoint)[field.submissionKey]"
                class="select select-sm select-bordered w-full"
                :disabled="isFormDisabled(endpoint)"
              >
                <option
                  v-for="option in field.options"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select>
              <input
                v-else
                v-model="getFormValues(endpoint)[field.submissionKey]"
                class="input input-sm input-bordered w-full"
                :type="field.kind === 'password' ? 'password' : 'text'"
                autocomplete="off"
                :disabled="isFormDisabled(endpoint)"
              />
            </label>
            <div class="flex items-center gap-2">
              <button
                type="submit"
                class="btn btn-primary btn-sm"
                :disabled="isFormDisabled(endpoint)"
              >
                <span
                  v-if="challengePhase(endpoint) === 'submitting'"
                  class="loading loading-spinner loading-xs"
                />
                {{
                  endpoint.authChallenge.challenge.value.fields.length === 0
                    ? $t('ocContinue')
                    : $t('ovpnSubmit')
                }}
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="challengePhase(endpoint) === 'submitting'"
                @click="cancelChallenge(endpoint.endpointTag, endpoint.authChallenge.id)"
              >
                {{ $t('ovpnCancel') }}
              </button>
            </div>
          </form>
        </div>
      </template>
    </template>

    <DialogWrapper
      v-model="qrOpen"
      :title="$t('authURL')"
    >
      <div
        v-if="qrUrl"
        class="flex flex-col items-center gap-3"
      >
        <QRCodeView :value="qrUrl" />
        <div class="flex w-full items-center justify-center gap-2">
          <a
            v-if="isHttpUrl(qrUrl)"
            :href="qrUrl"
            target="_blank"
            rel="noreferrer"
            class="link link-primary text-xs break-all"
            >{{ qrUrl }}</a
          >
          <span
            v-else
            class="text-base-content/70 text-xs break-all"
            >{{ qrUrl }}</span
          >
          <button
            class="btn btn-ghost btn-xs btn-circle shrink-0"
            :title="$t('copy')"
            @click="copyQrUrl(qrUrl)"
          >
            <DocumentDuplicateIcon class="h-4 w-4" />
          </button>
        </div>
      </div>
    </DialogWrapper>
  </div>
</template>

<script setup lang="ts">
import { getSingboxClient } from '@/assembly/tools'
import DialogWrapper from '@/components/common/DialogWrapper.vue'
import QRCodeView from '@/components/tools/QRCodeView.vue'
import type { VPNEndpointStatus, VPNTunnelInfo } from '@/gen/daemon/started_service_pb'
import { showNotification } from '@/helper/notification'
import { getRequestErrorMessage } from '@/helper/request-error'
import { fromNow } from '@/helper/utils'
import { DocumentDuplicateIcon, QrCodeIcon } from '@heroicons/vue/24/outline'
import { useClipboard, useNow } from '@vueuse/core'
import { reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'

defineProps<{ endpoints: VPNEndpointStatus[] }>()

const { t } = useI18n()
const { copy } = useClipboard()
const now = useNow({ interval: 1000 })
const formState = reactive<Record<string, Record<string, string>>>({})
const phaseState = reactive<Record<string, 'idle' | 'submitting' | 'submitted'>>({})
const qrOpen = ref(false)
const qrUrl = ref('')

const challengeKey = (endpoint: VPNEndpointStatus) =>
  `${endpoint.endpointTag}:${endpoint.authChallenge?.id ?? ''}`

const challengePhase = (endpoint: VPNEndpointStatus) =>
  phaseState[challengeKey(endpoint)] ?? 'idle'

const remainingSeconds = (endpoint: VPNEndpointStatus) => {
  const deadline = Number(endpoint.authChallenge?.deadline ?? 0n) * 1000
  if (deadline <= 0) return -1
  return Math.max(0, Math.ceil((deadline - now.value.getTime()) / 1000))
}

const isExpired = (endpoint: VPNEndpointStatus) => {
  const deadline = Number(endpoint.authChallenge?.deadline ?? 0n)
  return deadline > 0 && remainingSeconds(endpoint) === 0
}

const isFormDisabled = (endpoint: VPNEndpointStatus) =>
  challengePhase(endpoint) !== 'idle' || isExpired(endpoint)

const formatCountdown = (endpoint: VPNEndpointStatus) => {
  const s = Math.max(0, remainingSeconds(endpoint))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const isHttpUrl = (url: string) => /^https?:\/\//i.test(url)

const statePill = (state: string): string => {
  switch (state) {
    case 'connected':
      return 'bg-success/15 text-success'
    case 'connecting':
      return 'bg-warning/15 text-warning'
    case 'auth-pending':
    case 'error':
      return 'bg-error/15 text-error'
    default:
      return 'bg-base-content/10 text-base-content/60'
  }
}

const tunnelLines = (info: VPNTunnelInfo): { label: string; value: string; mono?: boolean }[] => {
  void now.value
  const lines: { label: string; value: string; mono?: boolean }[] = []
  const push = (label: string, value: string, mono = false) => {
    if (value) lines.push({ label, value, mono })
  }
  push(t('ovpnServer'), info.server, true)
  push(t('ocFlavor'), info.flavor, true)
  push(t('ocTransport'), info.transport, true)
  push(t('ovpnNetwork'), info.network, true)
  push(t('ovpnCipher'), info.cipher, true)
  push(t('ovpnIPv4'), info.ipv4.filter(Boolean).join(', '), true)
  push(t('ovpnIPv6'), info.ipv6.filter(Boolean).join(', '), true)
  push(t('ovpnDNS'), info.dns.filter(Boolean).join(', '), true)
  if (info.mtu > 0) push(t('ovpnMTU'), String(info.mtu), true)
  if (info.connectedSince > 0n) {
    push(t('ovpnConnected'), fromNow(Number(info.connectedSince) * 1000))
  }
  return lines
}

const getFormValues = (endpoint: VPNEndpointStatus): Record<string, string> => {
  const key = `${endpoint.endpointTag}:${endpoint.authChallenge?.id ?? ''}`
  if (!formState[key]) {
    const challenge = endpoint.authChallenge?.challenge
    const init: Record<string, string> = {}
    if (challenge?.case === 'form') {
      for (const field of challenge.value.fields) {
        init[field.submissionKey] =
          field.kind === 'select'
            ? field.options.some((opt) => opt.value === field.value)
              ? field.value
              : (field.options[0]?.value ?? '')
            : field.value
      }
    }
    formState[key] = init
  }
  return formState[key]
}

const reportError = (error: unknown) => {
  showNotification({ content: getRequestErrorMessage(error), type: 'alert-error' })
}

const submitForm = (endpoint: VPNEndpointStatus) => {
  const challenge = endpoint.authChallenge
  const client = getSingboxClient()
  if (!challenge || !client || isFormDisabled(endpoint)) return
  const key = challengeKey(endpoint)
  const values = { ...getFormValues(endpoint) }
  phaseState[key] = 'submitting'
  client.client
    .submitVPNAuthResponse({
      endpointTag: endpoint.endpointTag,
      challengeID: challenge.id,
      response: { case: 'form', value: { values } },
    })
    .then(() => {
      phaseState[key] = 'submitted'
    })
    .catch((error: unknown) => {
      phaseState[key] = 'idle'
      reportError(error)
    })
}

const cancelChallenge = (endpointTag: string, challengeID: string) => {
  getSingboxClient()
    ?.client.cancelVPNAuthChallenge({ endpointTag, challengeID })
    .catch(reportError)
}

const openQR = (url: string) => {
  qrUrl.value = url
  qrOpen.value = true
}

const copyQrUrl = (url: string) => {
  copy(url)
  showNotification({ content: 'copySuccess', type: 'alert-success', timeout: 2000 })
}
</script>
