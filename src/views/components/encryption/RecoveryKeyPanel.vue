<script setup lang="ts">
// Shows a recovery key once, with a copy button and a "saved it" checkbox.
// The key only lives in this component's props; nothing stores it.
import { ref, watch } from 'vue'

const props = defineProps<{ recoveryKey: string }>()
const saved = defineModel<boolean>('saved', { required: true })

const copied = ref(false)
watch(() => props.recoveryKey, () => { copied.value = false; saved.value = false })

const copy = async () => {
  await navigator.clipboard.writeText(props.recoveryKey)
  copied.value = true
}
</script>

<template>
  <div class="space-y-3">
    <p>
      If you forget your encryption password, this is the only way back into your data.
      Save it in a password manager or write it down. It won't be shown again.
    </p>
    <div
      class="grid grid-cols-4 sm:grid-cols-5 gap-x-3 gap-y-1 p-3 rounded-md bg-white text-black font-mono text-lg tracking-wider select-all"
      data-testid="recovery-key"
    >
      <span v-for="(group, i) in recoveryKey.split('-')" :key="i">{{ group }}</span>
    </div>
    <button
      type="button"
      @click="copy"
      class="rounded-md border-2 border-black px-3 py-1 cursor-pointer bg-white text-black"
    >{{ copied ? 'Copied' : 'Copy' }}</button>
    <label class="flex items-center gap-2">
      <input v-model="saved" type="checkbox" class="w-4 h-4" />
      <span>I've saved my recovery key</span>
    </label>
  </div>
</template>
