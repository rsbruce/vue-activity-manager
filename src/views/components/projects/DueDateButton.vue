<script setup lang="ts">
import { ref } from 'vue'
import { formatDueDate } from '@/utils/dueDate'

// Due date control styled to sit beside CompleteToggle. Clicking opens the native
// date picker (a hidden date input over the button, so the picker anchors here).
// iconOnly: just the calendar icon, for scheduling from a list row.
const props = defineProps<{ dueDate: string | null; iconOnly?: boolean }>()
const emit = defineEmits<{ set: [date: string | null] }>()

const input = ref<HTMLInputElement | null>(null)

function open() {
    const el = input.value
    if (!el) return
    try {
        el.showPicker()
    } catch {
        el.focus()
        el.click()
    }
}

function onChange(e: Event) {
    const value = (e.target as HTMLInputElement).value
    if (value !== (props.dueDate ?? '')) emit('set', value || null)
}
</script>

<template>
    <div class="relative w-fit text-black">
        <button
            v-if="iconOnly"
            type="button"
            aria-label="Set due date"
            class="flex items-center justify-center w-8 h-8 text-gray-700 cursor-pointer"
            @click="open"
        >
            <font-awesome-icon icon="calendar-days" />
        </button>
        <div
            v-else
            class="px-2 py-1 rounded-sm border-2 flex items-center gap-2"
            :class="dueDate ? 'bg-amber-200 border-amber-700' : 'bg-gray-300 border-gray-700'"
        >
            <button type="button" class="flex items-center gap-2 cursor-pointer" @click="open">
                <font-awesome-icon icon="calendar-days" />
                <span v-if="dueDate">Due: <span class="font-semibold">{{ formatDueDate(dueDate) }}</span></span>
                <span v-else>Set due date</span>
            </button>
            <button v-if="dueDate" type="button" aria-label="Clear due date" class="cursor-pointer text-gray-700" @click="emit('set', null)">
                <font-awesome-icon icon="xmark" />
            </button>
        </div>
        <input
            ref="input"
            type="date"
            tabindex="-1"
            aria-hidden="true"
            class="absolute inset-0 opacity-0 pointer-events-none"
            :value="dueDate ?? ''"
            @change="onChange"
        />
    </div>
</template>
