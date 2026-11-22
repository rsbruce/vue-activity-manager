<script setup lang="ts">
// Plain search input with a magnifying glass; the page owns the (debounced) filter.
defineProps<{ placeholder?: string }>()
const query = defineModel<string>({ required: true })
</script>

<template>
    <label class="flex items-center gap-2 w-full md:max-w-96 bg-white text-black border border-black rounded-md px-2 py-1">
        <font-awesome-icon icon="magnifying-glass" class="text-gray-500" />
        <input v-model="query" type="search" :placeholder="placeholder ?? 'Search'" class="flex-1 min-w-0 outline-none" />
    </label>
</template>
