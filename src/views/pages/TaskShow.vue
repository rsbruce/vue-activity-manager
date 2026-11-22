<script setup lang="ts">
import { computed } from 'vue'
import type { Task } from '@/types/projects'
import { refreshCurrent } from '@/router/defineController'
import { completeTask, uncompleteTask } from '@/data/tasks'
import CompleteToggle from '../components/projects/CompleteToggle.vue'
import DescriptionPanel from '../components/projects/DescriptionPanel.vue'
import ShowPageHeader from '../components/projects/ShowPageHeader.vue'

const props = defineProps<{ task: Task }>()

const crumbs = computed(() => {
    const objective = props.task.objective
    const project = objective?.project
    const area = project?.project_area
    return [
        ...(area ? [{ label: area.name, to: `/project-categories/${area.id}` }] : []),
        ...(project ? [{ label: project.name, to: `/projects/${project.id}` }] : []),
        ...(objective ? [{ label: objective.name, to: `/objectives/${objective.id}` }] : []),
    ]
})

const toggleComplete = async () => {
    await (props.task.completed_at ? uncompleteTask(props.task.id) : completeTask(props.task.id))
    await refreshCurrent()
}
</script>

<template>
    <div class="space-y-3 py-2">
        <ShowPageHeader :crumbs="crumbs" :title="task.name" :theme="task.objective?.project?.project_area?.color_scheme" />

        <div>
            <RouterLink :to="`/tasks/${task.id}/edit`">Edit</RouterLink>
        </div>

        <CompleteToggle
            :completed-at="task.completed_at"
            completed-class="bg-emerald-300 border-emerald-700"
            @toggle="toggleComplete"
        />

        <DescriptionPanel :description="task.description" />
    </div>
</template>
