<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatDueDate } from '@/utils/dueDate'
import RowChevron from '../RowChevron.vue'

const props = defineProps<{
    to: string
    name: string
    completedAt: number | null
    incompleteTasks?: number
    totalTasks?: number
    childLabel?: string
    hasDescription?: boolean
    weekdayDate?: boolean
    dueDate?: string | null
}>()

const emit = defineEmits<{ toggle: [nowComplete: boolean] }>()

const isComplete = ref(props.completedAt !== null)

watch(() => props.completedAt, (val) => { isComplete.value = val !== null })

// The completed date: 3-letter weekday when weekdayDate is set, else "Aug 26".
const completedLabel = computed(() => {
    if (props.completedAt === null) return ''
    const d = new Date(props.completedAt * 1000)
    return props.weekdayDate
        ? d.toLocaleString(undefined, { weekday: 'short' })
        : d.toLocaleString(undefined, { month: 'short', day: 'numeric' })
})

const toggle = () => {
    isComplete.value = !isComplete.value
    emit('toggle', isComplete.value)
}
</script>

<template>
    <div class="flex gap-2 items-center pb-1 pt-0.5 border-b border-gray-500 relative">
        <input
            type="checkbox"
            class="min-w-5 h-5 flex-none cursor-pointer relative z-10"
            :checked="isComplete"
            :disabled="(incompleteTasks ?? 0) > 0"
            @click="toggle"
        />
        <!-- Icons sit outside the link so they don't get truncated away with the name. -->
        <RouterLink :to="to" class="font-semibold truncate min-w-0 after:absolute after:inset-0">{{ name }}</RouterLink>
        <font-awesome-icon v-if="hasDescription" icon="file-lines" class="flex-none text-gray-700 text-sm" />
        <font-awesome-icon v-if="dueDate" icon="clock" class="flex-none text-gray-700 text-sm relative z-10" :title="`Due ${formatDueDate(dueDate)}`" />
        <span v-if="completedAt" class="flex-1 text-right text-xs text-gray-500 whitespace-nowrap">
            {{ completedLabel }}
        </span>
        <span v-else-if="childLabel && (totalTasks ?? 0) > 0" class="flex-1 text-right text-sm whitespace-nowrap text-gray-500">
            {{ (totalTasks ?? 0) - (incompleteTasks ?? 0) }}/{{ totalTasks }} {{ childLabel }}
        </span>
        <!-- Extra row controls (e.g. assign to project) sit at the right edge with
             the chevron, above the stretched link. -->
        <div class="ml-auto flex-none flex items-center">
            <slot name="actions" />
            <RowChevron />
        </div>
    </div>
</template>
