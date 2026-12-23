<template>
  <DialogWrapper
    v-model="isOpen"
    :title="$t('deprecatedWarningsTitle')"
    box-class="max-w-lg"
  >
    <div class="flex flex-col gap-3 text-sm">
      <div class="divide-base-content/10 bg-base-200/40 divide-y rounded-xl">
        <div
          v-for="(warning, index) in singboxDeprecatedWarnings"
          :key="index"
          class="flex flex-col gap-1 p-3"
        >
          <div class="text-warning flex items-start gap-2">
            <ExclamationTriangleIcon class="mt-0.5 h-4 w-4 shrink-0" />
            <span class="min-w-0 break-words">{{ warning.message }}</span>
          </div>
          <a
            v-if="warning.migrationLink"
            :href="warning.migrationLink"
            target="_blank"
            rel="noreferrer"
            class="link link-primary pl-6 text-xs break-all"
          >
            {{ warning.migrationLink }}
          </a>
        </div>
      </div>

      <label class="flex cursor-pointer items-center justify-between gap-2 pt-1 text-xs">
        <span class="text-base-content/70">{{ $t('disableDeprecatedWarnings') }}</span>
        <input
          v-model="disableDeprecatedWarnings"
          type="checkbox"
          class="toggle toggle-sm"
        />
      </label>

      <div class="flex justify-end">
        <button
          class="btn btn-primary btn-sm"
          @click="dismissDeprecatedWarnings"
        >
          {{ $t('close') }}
        </button>
      </div>
    </div>
  </DialogWrapper>
</template>

<script setup lang="ts">
import {
  deprecatedWarningsDismissed,
  disableDeprecatedWarnings,
  dismissDeprecatedWarnings,
  singboxDeprecatedWarnings,
} from '@/assembly/session'
import DialogWrapper from '@/components/common/DialogWrapper.vue'
import { activeBackend } from '@/store/setup'
import { ExclamationTriangleIcon } from '@heroicons/vue/24/outline'
import { computed } from 'vue'

const isOpen = computed({
  get: () =>
    activeBackend.value?.type === 'singbox' &&
    !disableDeprecatedWarnings.value &&
    !deprecatedWarningsDismissed.value &&
    singboxDeprecatedWarnings.value.length > 0,
  set: (value: boolean) => {
    if (!value) dismissDeprecatedWarnings()
  },
})
</script>
