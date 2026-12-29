<script setup lang="ts">
// A new encryption password, typed twice. The model is the password once it's
// long enough and both match, otherwise ''.
import { computed, ref, watch } from 'vue'

const MIN_LENGTH = 8

const model = defineModel<string>({ required: true })
defineProps<{ label?: string }>()

const first = ref('')
const second = ref('')

const tooShort = computed(() => first.value.length > 0 && first.value.length < MIN_LENGTH)
const mismatch = computed(() => second.value.length > 0 && first.value !== second.value)

watch([first, second], () => {
  model.value = first.value.length >= MIN_LENGTH && first.value === second.value ? first.value : ''
})
</script>

<template>
  <label class="block">
    <span class="block mb-1">{{ label ?? 'Encryption password' }}</span>
    <input v-model="first" type="password" autocomplete="new-password"
      class="w-full p-1 border rounded-md bg-white text-black" />
    <span class="block text-xs mt-1" :class="tooShort ? 'text-red-400' : 'text-gray-400'">
      At least {{ MIN_LENGTH }} characters. A few random words works well.
    </span>
  </label>
  <label class="block">
    <span class="block mb-1">Repeat it</span>
    <input v-model="second" type="password" autocomplete="new-password"
      class="w-full p-1 border rounded-md bg-white text-black" />
    <span v-if="mismatch" class="block text-xs mt-1 text-red-400">The two don't match.</span>
  </label>
</template>
