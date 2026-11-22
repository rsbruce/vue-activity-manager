<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

// Project status as a single "Status: x" pill, matching CompleteToggle on the
// show pages' action strip. Clicking opens a small menu of the three statuses;
// picking one saves, and clicking outside or Escape closes it.
const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [string] }>()

const OPTIONS = [
    { value: 'active', label: 'Active', classes: 'bg-emerald-300 border-emerald-700' },
    { value: 'upcoming', label: 'Upcoming', classes: 'bg-orange-300 border-orange-700' },
    { value: 'complete', label: 'Complete', classes: 'bg-sky-300 border-sky-700' },
]

const current = computed(() => OPTIONS.find((o) => o.value === props.modelValue) ?? OPTIONS[0]!)

const open = ref(false)
const root = ref<HTMLElement | null>(null)

function choose(value: string) {
    open.value = false
    if (value !== props.modelValue) emit('update:modelValue', value)
}

function onDocClick(e: MouseEvent) {
    if (root.value && !root.value.contains(e.target as Node)) open.value = false
}
function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') open.value = false
}

watch(open, (isOpen) => {
    if (isOpen) {
        document.addEventListener('click', onDocClick)
        document.addEventListener('keydown', onKeydown)
    } else {
        document.removeEventListener('click', onDocClick)
        document.removeEventListener('keydown', onKeydown)
    }
})

onBeforeUnmount(() => {
    document.removeEventListener('click', onDocClick)
    document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
    <div ref="root" class="relative w-fit text-black">
        <button
            type="button"
            class="px-2 py-1 rounded-sm border-2 flex items-center cursor-pointer"
            :class="current.classes"
            :aria-expanded="open"
            @click="open = !open"
        >
            <span>Status:</span>&nbsp;<span class="font-semibold">{{ current.label }}</span>
        </button>
        <div v-if="open" class="absolute left-0 top-full mt-1 z-30 flex flex-col gap-1 p-1 bg-white rounded-sm border-2 border-gray-700 shadow-md">
            <button
                v-for="o in OPTIONS"
                :key="o.value"
                type="button"
                class="px-2 py-1 rounded-sm border-2 text-left whitespace-nowrap cursor-pointer"
                :class="o.value === modelValue ? o.classes + ' font-semibold' : 'bg-gray-200 border-gray-300'"
                @click="choose(o.value)"
            >{{ o.label }}</button>
        </div>
    </div>
</template>
