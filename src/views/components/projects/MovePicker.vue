<script setup lang="ts">
import { ref } from 'vue'

// Move an item under a different parent (objective → project, task → objective,
// project → category). A pill like CompleteToggle; clicking swaps it for a
// dropdown, and choosing an option saves immediately.
const props = defineProps<{
    label: string
    options: { id: string; name: string }[]
    currentId: string | null
}>()
const emit = defineEmits<{ move: [id: string] }>()

const open = ref(false)

function onChange(e: Event) {
    const id = (e.target as HTMLSelectElement).value
    open.value = false
    if (id && id !== props.currentId) emit('move', id)
}
</script>

<template>
    <div class="w-fit text-black">
        <button
            v-if="!open"
            type="button"
            class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 flex items-center gap-2 cursor-pointer"
            @click="open = true"
        >
            <font-awesome-icon icon="arrow-right-arrow-left" />
            <span>{{ label }}</span>
        </button>
        <div v-else class="flex items-center gap-2">
            <select class="px-2 py-1 rounded-sm border-2 border-gray-700 bg-white" @change="onChange">
                <option value="">{{ label }}…</option>
                <option v-for="o in options.filter((o) => o.id !== currentId)" :key="o.id" :value="o.id">{{ o.name }}</option>
            </select>
            <button type="button" class="text-sm text-white cursor-pointer" @click="open = false">Cancel</button>
        </div>
    </div>
</template>
