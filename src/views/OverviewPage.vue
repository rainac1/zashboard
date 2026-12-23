<template>
  <div
    class="h-full overflow-x-hidden overflow-y-auto"
    :style="padding"
  >
    <OverviewCtrl />
    <div
      v-if="serviceNotice"
      class="px-3 pt-3"
    >
      <div
        class="alert text-sm"
        :class="serviceNotice.alertClass"
      >
        <span
          v-if="serviceNotice.spinner"
          class="loading loading-spinner loading-xs"
        />
        <span>{{ serviceNotice.text }}</span>
      </div>
    </div>
    <div class="flex flex-col gap-3 p-3">
      <component
        v-for="item in visibleCards"
        :key="item"
        :is="cardComponents[item.card]"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { singboxServiceStatus } from '@/assembly/session'
import OverviewCtrl from '@/components/controls/OverviewCtrl.vue'
import ChartsCard from '@/components/overview/ChartsCard.vue'
import ConnectionHistory from '@/components/overview/ConnectionHistory.vue'
import HonkStatsCard from '@/components/overview/HonkStatsCard.vue'
import NetworkCard from '@/components/overview/NetworkCard.vue'
import ProviderTrafficOverview from '@/components/overview/ProviderTrafficOverview.vue'
import RuleHitCountCard from '@/components/overview/RuleHitCountCard.vue'
import TopologyCharts from '@/components/overview/TopologyCharts.vue'
import { usePaddingForViews } from '@/composables/use-padding-for-views'
import { ServiceStatus_Type } from '@/gen/daemon/started_service_pb'
import { overviewCardOrder } from '@/store/settings'
import { activeBackend } from '@/store/setup'
import type { Component } from 'vue'
import { computed, defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const { padding } = usePaddingForViews({
  offsetTop: 0,
  offsetBottom: 0,
})
const visibleCards = computed(() => {
  return overviewCardOrder.value.filter((card) => card.visible)
})

const serviceNotice = computed(() => {
  if (activeBackend.value?.type !== 'singbox') return null
  const status = singboxServiceStatus.value
  if (!status || status.status === ServiceStatus_Type.STARTED) return null
  switch (status.status) {
    case ServiceStatus_Type.STARTING:
      return { text: t('serviceStarting'), alertClass: 'alert-info', spinner: true }
    case ServiceStatus_Type.STOPPING:
      return { text: t('serviceStopping'), alertClass: 'alert-warning', spinner: true }
    case ServiceStatus_Type.FATAL:
      return {
        text: status.errorMessage || t('serviceFatal'),
        alertClass: 'alert-error',
        spinner: false,
      }
    case ServiceStatus_Type.IDLE:
      return { text: t('serviceStopped'), alertClass: 'alert-warning', spinner: false }
    default:
      return null
  }
})

const cardComponents: Record<string, Component> = {
  ChartsCard,
  NetworkCard,
  ProviderTrafficOverview,
  TopologyCharts,
  EarthGlobeCard: defineAsyncComponent(() => import('@/components/overview/EarthGlobeCard.vue')),
  ConnectionHistory,
  RuleHitCountCard,
  HonkStatsCard,
}
</script>
