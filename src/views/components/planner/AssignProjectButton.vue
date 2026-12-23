<script setup lang="ts">
import { computed } from 'vue'
import type { Project } from '@/types/projects'

// Icon-only control for a list row: assign the row's objective to a project.
// A transparent native select sits over the icon, so one tap opens the
// platform's own picker, grouped by category.
const props = defineProps<{ projects: Project[] }>()
const emit = defineEmits<{ assign: [projectId: string] }>()

const groups = computed(() => {
    const byArea = new Map<string, Project[]>()
    for (const p of props.projects) {
        const area = p.area_name ?? 'No category'
        const list = byArea.get(area) ?? []
        list.push(p)
        byArea.set(area, list)
    }
    return [...byArea.entries()].map(([area, projects]) => ({ area, projects }))
})

function onChange(e: Event) {
    const select = e.target as HTMLSelectElement
    const id = select.value
    select.value = ''
    if (id) emit('assign', id)
}
</script>

<template>
    <div class="relative z-10 flex-none w-8 h-8 flex items-center justify-center text-gray-700" title="Assign to a project">
        <font-awesome-icon icon="arrow-right-arrow-left" />
        <select
            aria-label="Assign to a project"
            class="absolute inset-0 opacity-0 cursor-pointer"
            value=""
            @change="onChange"
        >
            <option value="" disabled>Assign to a project…</option>
            <optgroup v-for="g in groups" :key="g.area" :label="g.area">
                <option v-for="p in g.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
            </optgroup>
        </select>
    </div>
</template>
