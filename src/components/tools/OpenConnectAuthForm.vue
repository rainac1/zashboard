<template>
  <div
    v-if="phase === 'submitted'"
    class="text-base-content/60 flex items-center gap-2 py-2 text-sm"
    role="status"
  >
    <span class="loading loading-spinner loading-xs" />
    {{ $t('ovpnVerifying') }}
  </div>

  <form
    v-else
    class="flex flex-col gap-3"
    @submit.prevent="submit"
  >
    <label
      v-for="(field, index) in form.fields"
      :key="field.submissionKey"
      class="flex flex-col gap-1"
    >
      <span class="text-base-content/60 text-xs">{{ field.label || field.name }}</span>
      <select
        v-if="field.kind === 'select'"
        :ref="(el) => setFieldRef(index, el)"
        v-model="values[field.submissionKey]"
        class="select select-sm select-bordered w-full"
        :disabled="phase === 'submitting'"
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
        :ref="(el) => setFieldRef(index, el)"
        v-model="values[field.submissionKey]"
        class="input input-sm input-bordered w-full"
        :type="field.kind === 'password' ? 'password' : 'text'"
        autocomplete="off"
        :disabled="phase === 'submitting'"
      />
    </label>

    <div class="flex items-center gap-2">
      <button
        type="submit"
        class="btn btn-primary btn-sm"
        :disabled="phase === 'submitting'"
      >
        <span
          v-if="phase === 'submitting'"
          class="loading loading-spinner loading-xs"
        />
        {{ form.fields.length === 0 ? $t('ocContinue') : $t('ovpnSubmit') }}
      </button>
      <button
        type="button"
        class="btn btn-ghost btn-sm"
        :disabled="phase === 'submitting'"
        @click="cancel"
      >
        {{ $t('ovpnCancel') }}
      </button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { getSingboxClient } from '@/assembly/tools'
import type {
  OpenConnectAuthChallenge,
  OpenConnectAuthForm,
  OpenConnectAuthFormField,
} from '@/gen/daemon/started_service_pb'
import { showNotification } from '@/helper/notification'
import { getRequestErrorMessage } from '@/helper/request-error'
import { nextTick, onMounted, reactive, ref, type ComponentPublicInstance } from 'vue'

const props = defineProps<{
  endpointTag: string
  challenge: OpenConnectAuthChallenge
  form: OpenConnectAuthForm
}>()

const initialFieldValue = (field: OpenConnectAuthFormField): string => {
  if (field.kind !== 'select') return field.value
  return field.options.some((option) => option.value === field.value)
    ? field.value
    : (field.options[0]?.value ?? '')
}

const values = reactive<Record<string, string>>(
  Object.fromEntries(props.form.fields.map((field) => [field.submissionKey, initialFieldValue(field)])),
)
const phase = ref<'idle' | 'submitting' | 'submitted'>('idle')

const fieldEls: (HTMLElement | null)[] = []
const setFieldRef = (index: number, el: Element | ComponentPublicInstance | null) => {
  fieldEls[index] = el instanceof HTMLElement ? el : null
}

onMounted(async () => {
  await nextTick()
  const firstEmpty = props.form.fields.findIndex((field) => (values[field.submissionKey] ?? '') === '')
  if (firstEmpty >= 0) {
    fieldEls[firstEmpty]?.focus()
  }
})

const reportError = (error: unknown) => {
  showNotification({ content: getRequestErrorMessage(error), type: 'alert-error' })
}

const submit = () => {
  const client = getSingboxClient()
  if (!client) return
  phase.value = 'submitting'
  client.client
    .submitOpenConnectAuthResponse({
      endpointTag: props.endpointTag,
      challengeID: props.challenge.id,
      response: {
        case: 'form',
        value: { values: { ...values } },
      },
    })
    .then(() => {
      phase.value = 'submitted'
    })
    .catch((error: unknown) => {
      phase.value = 'idle'
      reportError(error)
    })
}

const cancel = () => {
  getSingboxClient()
    ?.client.cancelOpenConnectAuthChallenge({
      endpointTag: props.endpointTag,
      challengeID: props.challenge.id,
    })
    .catch(reportError)
}
</script>
