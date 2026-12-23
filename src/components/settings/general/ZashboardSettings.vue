<template>
  <div class="relative flex flex-col text-sm">
    <div class="flex items-center gap-2 px-1">
      <div class="indicator">
        <span
          v-if="isUIUpdateAvailable"
          class="indicator-item top-1 -right-1 flex"
        >
          <span class="bg-secondary absolute h-2 w-2 animate-ping rounded-full"></span>
          <span class="bg-secondary h-2 w-2 rounded-full"></span>
        </span>
        <a
          href="https://github.com/Zephyruso/zashboard"
          target="_blank"
          class="text-lg font-semibold"
        >
          zashboard
          <span class="text-sm font-normal opacity-50">
            {{ zashboardVersion }}
            <span
              v-if="commitId"
              class="text-xs"
            >
              {{ commitId }}
            </span>
          </span>
        </a>
      </div>
    </div>

    <StyleSettings />
    <GeneralSettings />

    <div
      v-if="activeBackend?.type === 'singbox'"
      class="mt-3"
    >
      <div class="settings-section-label">{{ $t('terminal') }}</div>
      <div class="settings-grid">
        <div class="setting-item">
          <div class="setting-item-label">{{ $t('terminalSettings') }}</div>
          <button
            class="btn btn-sm"
            @click="terminalSettingsOpen = true"
          >
            {{ $t('customize') }}
          </button>
        </div>
      </div>
      <TerminalSettingsDialog v-model="terminalSettingsOpen" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { isUIUpdateAvailable, zashboardVersion } from '@/assembly/version'
import TerminalSettingsDialog from '@/components/tools/TerminalSettingsDialog.vue'
import { activeBackend } from '@/store/setup'
import { ref } from 'vue'
import GeneralSettings from './GeneralSettings.vue'
import StyleSettings from './StyleSettings.vue'

const commitId = __COMMIT_ID__
const terminalSettingsOpen = ref(false)
</script>
