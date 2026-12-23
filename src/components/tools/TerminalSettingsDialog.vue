<template>
  <DialogWrapper
    v-model="isOpen"
    :title="$t('terminalSettings')"
    box-class="max-w-lg"
  >
    <div class="flex flex-col gap-3 text-sm">
      <div class="flex flex-col gap-1.5">
        <div class="flex items-center justify-between gap-2">
          <span>{{ $t('terminalThemeLight') }}</span>
          <div class="flex items-center gap-1">
            <span
              v-for="(color, idx) in previewSwatches(false)"
              :key="idx"
              class="border-base-content/15 h-3.5 w-3.5 rounded-sm border"
              :style="{ backgroundColor: color }"
            />
          </div>
        </div>
        <input
          v-model="lightSearch"
          class="input input-xs input-bordered"
          :placeholder="$t('search')"
        />
        <SelectInput
          class="select select-sm select-bordered"
          v-model="terminalConfig.lightThemeName"
          :options="filteredLightThemes.map(({ name }) => ({ value: name, label: name }))"
        />
        <textarea
          v-model="terminalConfig.lightThemeCustom"
          class="textarea textarea-xs textarea-bordered font-mono"
          rows="2"
          :placeholder="$t('terminalCustomThemePlaceholder')"
        />
        <span
          v-if="lightCustomInvalid"
          class="text-error text-xs"
        >
          {{ $t('terminalCustomThemeInvalid') }}
        </span>
      </div>

      <div class="flex flex-col gap-1.5">
        <div class="flex items-center justify-between gap-2">
          <span>{{ $t('terminalThemeDark') }}</span>
          <div class="flex items-center gap-1">
            <span
              v-for="(color, idx) in previewSwatches(true)"
              :key="idx"
              class="border-base-content/15 h-3.5 w-3.5 rounded-sm border"
              :style="{ backgroundColor: color }"
            />
          </div>
        </div>
        <input
          v-model="darkSearch"
          class="input input-xs input-bordered"
          :placeholder="$t('search')"
        />
        <SelectInput
          class="select select-sm select-bordered"
          v-model="terminalConfig.darkThemeName"
          :options="filteredDarkThemes.map(({ name }) => ({ value: name, label: name }))"
        />
        <textarea
          v-model="terminalConfig.darkThemeCustom"
          class="textarea textarea-xs textarea-bordered font-mono"
          rows="2"
          :placeholder="$t('terminalCustomThemePlaceholder')"
        />
        <span
          v-if="darkCustomInvalid"
          class="text-error text-xs"
        >
          {{ $t('terminalCustomThemeInvalid') }}
        </span>
      </div>

      <label class="flex flex-col gap-1">
        <span>{{ $t('fontFamily') }}</span>
        <SelectInput
          class="select select-sm select-bordered"
          v-model="terminalConfig.fontFamily"
          :options="[
            { value: '', label: $t('defaultFont') },
            ...FONT_FAMILIES.map((value) => ({ value, label: value })),
          ]"
        />
      </label>

      <label class="flex flex-col gap-1">
        <span>{{ $t('fontSize') }}</span>
        <SelectInput
          class="select select-sm select-bordered"
          v-model="terminalConfig.fontSize"
          :options="FONT_SIZES.map((value) => ({ value, label: String(value) }))"
        />
      </label>

      <label class="flex cursor-pointer items-center justify-between gap-2 pt-1">
        <span>{{ $t('terminalAlwaysShowSymbolBar') }}</span>
        <input
          type="checkbox"
          class="toggle toggle-sm"
          v-model="terminalConfig.symbolBarAlwaysShow"
        />
      </label>
    </div>
  </DialogWrapper>
</template>

<script setup lang="ts">
import DialogWrapper from '@/components/common/DialogWrapper.vue'
import SelectInput from '@/components/common/SelectInput.vue'
import { FONT_FAMILIES, FONT_SIZES, terminalConfig } from '@/composables/terminalConfig'
import { parseCustomTheme, resolveTheme, themesForScheme } from '@/composables/terminalThemes'
import { computed, ref } from 'vue'

const isOpen = defineModel<boolean>()

const lightThemes = themesForScheme(false)
const darkThemes = themesForScheme(true)
const lightSearch = ref('')
const darkSearch = ref('')

const filteredLightThemes = computed(() => {
  const q = lightSearch.value.trim().toLowerCase()
  const filtered = q ? lightThemes.filter((t) => t.name.toLowerCase().includes(q)) : lightThemes
  return filtered.length ? filtered : lightThemes
})

const filteredDarkThemes = computed(() => {
  const q = darkSearch.value.trim().toLowerCase()
  const filtered = q ? darkThemes.filter((t) => t.name.toLowerCase().includes(q)) : darkThemes
  return filtered.length ? filtered : darkThemes
})

const lightCustomInvalid = computed(
  () =>
    Boolean(terminalConfig.value.lightThemeCustom?.trim()) &&
    parseCustomTheme(terminalConfig.value.lightThemeCustom) === null,
)
const darkCustomInvalid = computed(
  () =>
    Boolean(terminalConfig.value.darkThemeCustom?.trim()) &&
    parseCustomTheme(terminalConfig.value.darkThemeCustom) === null,
)

const previewSwatches = (isDark: boolean) => {
  const theme = resolveTheme(terminalConfig.value, isDark)
  return [theme.background, theme.foreground, theme.red, theme.green, theme.yellow, theme.blue].filter(
    (c): c is string => Boolean(c),
  )
}
</script>
