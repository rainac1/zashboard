<template>
  <div class="charts-card base-container w-full p-4">
    <div class="charts-card-grid grid grid-cols-2 gap-3">
      <div class="bg-base-200/30 flex flex-col gap-1.5 rounded-xl p-4">
        <div class="text-base-content/60 text-xs font-semibold tracking-wider uppercase">
          {{ $t('upload') }}
        </div>
        <div class="flex items-baseline gap-1.5">
          <template v-if="trafficAvailable">
            <span class="text-3xl font-extralight tabular-nums">{{ ulSpeedParts.value }}</span>
            <span class="text-base-content/60 text-sm">{{ ulSpeedParts.unit }}/s</span>
          </template>
          <span
            v-else
            class="text-base-content/50 text-3xl font-extralight"
            >...</span
          >
        </div>
        <div class="mt-1 h-14">
          <SparklineChart
            :data="uploadSpeedHistory"
            :y-axis-floor="60000"
            :window-seconds="timeSaved"
            color="secondary"
            :name="t('upload')"
            :label-formatter="speedLabelFormatter"
            :tooltip-formatter="speedTooltipFormatter"
          />
        </div>
        <div class="text-base-content/50 text-xs">{{ $t('total') }} {{ ulTotalStr }}</div>
      </div>

      <div class="bg-base-200/30 flex flex-col gap-1.5 rounded-xl p-4">
        <div class="text-base-content/60 text-xs font-semibold tracking-wider uppercase">
          {{ $t('download') }}
        </div>
        <div class="flex items-baseline gap-1.5">
          <template v-if="trafficAvailable">
            <span class="text-3xl font-extralight tabular-nums">{{ dlSpeedParts.value }}</span>
            <span class="text-base-content/60 text-sm">{{ dlSpeedParts.unit }}/s</span>
          </template>
          <span
            v-else
            class="text-base-content/50 text-3xl font-extralight"
            >...</span
          >
        </div>
        <div class="mt-1 h-14">
          <SparklineChart
            :data="downloadSpeedHistory"
            :y-axis-floor="60000"
            :window-seconds="timeSaved"
            :name="t('download')"
            :label-formatter="speedLabelFormatter"
            :tooltip-formatter="speedTooltipFormatter"
          />
        </div>
        <div class="text-base-content/50 text-xs">{{ $t('total') }} {{ dlTotalStr }}</div>
      </div>

      <div
        class="charts-card-connections bg-base-200/30 col-span-2 flex flex-col gap-1.5 rounded-xl p-4"
      >
        <div class="text-base-content/60 text-xs font-semibold tracking-wider uppercase">
          {{ $t('connections') }}
        </div>
        <div class="flex items-baseline justify-between gap-2">
          <span class="text-3xl font-extralight tabular-nums">
            {{ connectionCount }}
          </span>
          <span
            v-if="connectionsIn !== null || connectionsOut !== null"
            class="text-base-content/50 text-xs tabular-nums"
          >
            {{ $t('inboundShort') }} {{ connectionsIn ?? 0 }} / {{ $t('outboundShort') }}
            {{ connectionsOut ?? 0 }}
          </span>
        </div>
        <div class="mt-1 h-14">
          <SparklineChart
            :data="connectionsHistory"
            :y-axis-floor="10"
            :window-seconds="timeSaved"
            :name="t('connections')"
            :label-formatter="connLabelFormatter"
            :tooltip-formatter="connTooltipFormatter"
          />
        </div>
        <div class="text-base-content/50 flex items-center justify-between gap-2 text-xs">
          <span>{{ $t('memoryUsage') }} {{ memoryStr }}</span>
          <span v-if="can('goroutines')">{{ $t('goroutines') }} {{ goroutines }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { can } from '@/assembly/backend'
import { activeConnections, downloadTotal, uploadTotal } from '@/assembly/connections'
import {
  connectionsHistory,
  connectionsIn,
  connectionsOut,
  downloadSpeed,
  downloadSpeedHistory,
  goroutines,
  memory,
  timeSaved,
  trafficAvailable,
  uploadSpeed,
  uploadSpeedHistory,
} from '@/assembly/overview'
import SparklineChart from '@/components/charts/SparklineChart.vue'
import {
  formatHistoryTooltipParam,
  formatTimeSeriesTooltipParam,
} from '@/components/charts/chart-tooltip'
import type { ChartTooltipParam } from '@/components/charts/chart-types'
import { prettyBytesHelper } from '@/helper/utils'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const splitBytes = (bytes: number) => {
  const str = prettyBytesHelper(bytes, { binary: false })
  const match = str.match(/^([\d.]+)\s*(.*)$/)
  return match ? { value: match[1], unit: match[2] } : { value: str, unit: '' }
}

const ulSpeedParts = computed(() => splitBytes(uploadSpeed.value))
const dlSpeedParts = computed(() => splitBytes(downloadSpeed.value))
const ulTotalStr = computed(() => prettyBytesHelper(uploadTotal.value))
const dlTotalStr = computed(() => prettyBytesHelper(downloadTotal.value))
const connectionCount = computed(() =>
  connectionsIn.value !== null || connectionsOut.value !== null
    ? (connectionsIn.value ?? 0) + (connectionsOut.value ?? 0)
    : activeConnections.value.length,
)
const memoryStr = computed(() => prettyBytesHelper(memory.value, { binary: true }))

const speedLabelFormatter = (value: number) => {
  return `${prettyBytesHelper(value, { maximumFractionDigits: 0, binary: false })}/s`
}

const speedTooltipFormatter = (value: ChartTooltipParam[]) => {
  return value
    .map((item) => formatHistoryTooltipParam(item, { binary: false, suffix: '/s' }))
    .join('')
}

const connLabelFormatter = (value: number) => {
  return `${value}`
}

const connTooltipFormatter = (value: ChartTooltipParam[]) => {
  return value.map((item) => formatTimeSeriesTooltipParam(item, String)).join('\n')
}
</script>

<style scoped>
.charts-card {
  container-type: inline-size;
}

@container (min-width: 768px) {
  .charts-card-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .charts-card-connections {
    grid-column: span 1 / span 1;
  }
}
</style>
