<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { Task } from '@/types/projects'
import { refreshCurrent } from '@/router/defineController'
import { completeTask, uncompleteTask, upgradeTaskToObjective } from '@/data/tasks'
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

const router = useRouter()

// Two-step, like delete: the first click asks, the second converts.
const confirmingUpgrade = ref(false)
const upgrade = async () => {
    const objectiveId = await upgradeTaskToObjective(props.task)
    if (objectiveId) await router.push(`/objectives/${objectiveId}`)
}

const toggleComplete = async () => {
    await (props.task.completed_at ? uncompleteTask(props.task.id) : completeTask(props.task.id))
    await refreshCurrent()
}
</script>

<template>
    <div class="space-y-3 py-2">
        <ShowPageHeader :crumbs="crumbs" :title="task.name" :theme="task.objective?.project?.project_area?.color_scheme" />

        <div class="flex items-center gap-3">
            <RouterLink :to="`/tasks/${task.id}/edit`">Edit</RouterLink>
            <template v-if="task.objective?.project_id">
                <button
                    v-if="!confirmingUpgrade"
                    type="button"
                    class="bg-sky-500 text-white text-sm px-2 py-0.5 rounded-md cursor-pointer"
                    @click="confirmingUpgrade = true"
                >Upgrade to objective</button>
                <template v-else>
                    <button
                        type="button"
                        class="bg-sky-700 text-white text-sm px-2 py-0.5 rounded-md cursor-pointer"
                        @click="upgrade"
                    >Confirm upgrade</button>
                    <button type="button" class="text-sm cursor-pointer" @click="confirmingUpgrade = false">Cancel</button>
                </template>
            </template>
        </div>

        <CompleteToggle
            :completed-at="task.completed_at"
            completed-class="bg-emerald-300 border-emerald-700"
            @toggle="toggleComplete"
        />

        <DescriptionPanel :description="task.description" />
    </div>
</template>
