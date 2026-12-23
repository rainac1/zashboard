<template>
  <div
    v-if="visibleOutages.length"
    class="z-20 flex shrink-0 flex-col gap-1 px-3 pt-2"
  >
    <div
      v-for="outage in visibleOutages"
      :key="outage.id"
      class="alert py-2 text-xs shadow-sm"
      :class="outage.terminal ? 'alert-warning' : 'alert-error'"
    >
      <ExclamationTriangleIcon class="h-4 w-4 shrink-0" />
      <span class="min-w-0 truncate">
        {{ formatOutage(outage) }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { streamOutages, type StreamOutage } from '@/assembly/session'
import { activeBackend } from '@/store/setup'
import { Code } from '@connectrpc/connect'
import { ExclamationTriangleIcon } from '@heroicons/vue/24/outline'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const visibleOutages = computed<StreamOutage[]>(() => {
  if (activeBackend.value?.type !== 'singbox') return []
  return Object.values(streamOutages).filter((item): item is StreamOutage => Boolean(item))
})

const formatOutage = (outage: StreamOutage) => {
  if (outage.id === 'connections' && outage.code === Code.Unimplemented) {
    return t('connectionsRequiresClashApi')
  }
  return t('streamDisconnected', {
    stream: outage.id,
    message: outage.message,
  })
}
</script>
