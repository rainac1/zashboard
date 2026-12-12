<template>
  <div class="mx-auto flex max-w-2xl flex-col p-2 sm:p-4">
    <template
      v-for="endpoint in endpoints"
      :key="endpoint.endpointTag"
    >
      <!-- Endpoint header -->
      <div class="settings-section-label flex items-center justify-between gap-2 normal-case">
        <span class="flex items-center gap-2 tracking-normal">
          <span class="text-base-content/90 text-sm font-semibold">
            {{ endpoint.endpointTag || 'OpenConnect' }}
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

      <!-- Tunnel info -->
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

      <!-- Authentication challenge -->
      <template v-if="activeChallenge(endpoint)">
        <div class="settings-section-label">{{ $t('ovpnAuthentication') }}</div>
        <div class="settings-grid p-3">
          <blockquote
            v-if="activeChallenge(endpoint)!.banner"
            class="border-base-content/20 bg-base-200/40 text-base-content/75 mb-2 rounded-lg border-l-2 px-3 py-2 text-xs whitespace-pre-wrap"
          >
            {{ activeChallenge(endpoint)!.banner }}
          </blockquote>

          <p
            v-if="activeChallenge(endpoint)!.message"
            class="text-base-content/70 pb-2 text-sm"
          >
            {{ activeChallenge(endpoint)!.message }}
          </p>

          <p
            v-if="activeChallenge(endpoint)!.error"
            class="text-error pb-2 text-xs"
          >
            {{ activeChallenge(endpoint)!.error }}
          </p>

          <!-- browser SSO (desktop-only) -->
          <template v-if="activeChallenge(endpoint)!.challenge.case === 'browser'">
            <p class="text-base-content/60 pb-2 text-sm">
              {{ $t('openconnectBrowserSSORequiresDesktop') }}
            </p>
            <div class="flex items-center gap-2">
              <button
                class="btn btn-ghost btn-sm"
                @click="cancelChallenge(endpoint.endpointTag, activeChallenge(endpoint)!.id)"
              >
                {{ $t('ovpnCancel') }}
              </button>
            </div>
          </template>

          <!-- form challenge -->
          <OpenConnectAuthForm
            v-else-if="activeForm(endpoint)"
            :key="activeChallenge(endpoint)!.id"
            :endpoint-tag="endpoint.endpointTag"
            :challenge="activeChallenge(endpoint)!"
            :form="activeForm(endpoint)!"
          />

          <!-- verifying -->
          <div
            v-else
            class="text-base-content/60 flex items-center gap-2 py-2 text-sm"
            role="status"
          >
            <span class="loading loading-spinner loading-xs" />
            {{ $t('ovpnVerifying') }}
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { getSingboxClient } from '@/assembly/tools'
import OpenConnectAuthForm from '@/components/tools/OpenConnectAuthForm.vue'
import type {
  OpenConnectAuthChallenge,
  OpenConnectAuthForm as OpenConnectAuthFormModel,
  OpenConnectEndpointStatus,
  OpenConnectTunnelInfo,
} from '@/gen/daemon/started_service_pb'
import { showNotification } from '@/helper/notification'
import { getRequestErrorMessage } from '@/helper/request-error'
import { fromNow } from '@/helper/utils'
import { useNow } from '@vueuse/core'
import { useI18n } from 'vue-i18n'

defineProps<{ endpoints: OpenConnectEndpointStatus[] }>()

const { t } = useI18n()
const now = useNow({ interval: 30_000 })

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

const activeChallenge = (
  endpoint: OpenConnectEndpointStatus,
): OpenConnectAuthChallenge | undefined =>
  endpoint.state === 'auth-pending' ? endpoint.authChallenge : undefined

const activeForm = (endpoint: OpenConnectEndpointStatus): OpenConnectAuthFormModel | undefined => {
  const challenge = activeChallenge(endpoint)?.challenge
  return challenge?.case === 'form' ? challenge.value : undefined
}

const tunnelLines = (
  info: OpenConnectTunnelInfo,
): { label: string; value: string; mono?: boolean }[] => {
  void now.value
  const lines: { label: string; value: string; mono?: boolean }[] = []
  const push = (label: string, value: string, mono = false) => {
    if (value) lines.push({ label, value, mono })
  }
  push(t('ovpnServer'), info.server, true)
  push(t('ocFlavor'), info.flavor, true)
  push(t('ocTransport'), info.transport, true)
  push(t('ovpnIPv4'), info.ipv4.filter(Boolean).join(', '), true)
  push(t('ovpnIPv6'), info.ipv6.filter(Boolean).join(', '), true)
  push(t('ovpnDNS'), info.dns.filter(Boolean).join(', '), true)
  if (info.mtu > 0) push(t('ovpnMTU'), String(info.mtu), true)
  if (info.connectedSince > 0n) {
    push(t('ovpnConnected'), fromNow(Number(info.connectedSince) * 1000))
  }
  return lines
}

const cancelChallenge = (endpointTag: string, challengeID: string) => {
  getSingboxClient()
    ?.client.cancelOpenConnectAuthChallenge({ endpointTag, challengeID })
    .catch((error: unknown) => {
      showNotification({ content: getRequestErrorMessage(error), type: 'alert-error' })
    })
}
</script>
