<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { Objective } from '@/types/projects'
import { refreshCurrent } from '@/router/defineController'
import { completeObjective, uncompleteObjective, setCurrentObjective, upgradeObjectiveToProject } from '@/data/objectives'
import { createTask, completeTask, uncompleteTask, reorderTasks } from '@/data/tasks'
import ChildItemList from '../components/projects/ChildItemList.vue'
import CompleteToggle from '../components/projects/CompleteToggle.vue'
import DescriptionPanel from '../components/projects/DescriptionPanel.vue'
import ShowPageHeader from '../components/projects/ShowPageHeader.vue'
import { formatDueDate } from '@/utils/dueDate'

const props = defineProps<{ objective: Objective; isCurrent: boolean }>()

const crumbs = computed(() => {
    const project = props.objective.project
    const area = project?.project_area
    return [
        ...(area ? [{ label: area.name, to: `/project-categories/${area.id}` }] : []),
        ...(project ? [{ label: project.name, to: `/projects/${project.id}` }] : []),
    ]
})

const router = useRouter()

// Two-step, like delete: the first click asks (and warns about the due date,
// which projects can't hold), the second converts.
const confirmingUpgrade = ref(false)
const upgrade = async () => {
    const projectId = await upgradeObjectiveToProject(props.objective)
    if (projectId) await router.push(`/projects/${projectId}`)
}

const makeCurrent = async () => {
    await setCurrentObjective(props.objective.id)
    await refreshCurrent()
}

const toggleObjectiveComplete = async () => {
    await (props.objective.completed_at ? uncompleteObjective(props.objective.id) : completeObjective(props.objective.id))
    await refreshCurrent()
}

const onCreate = async (name: string) => {
    await createTask({ name, objective_id: props.objective.id })
    await refreshCurrent()
}
const onToggle = async ({ id, nowComplete }: { id: string; nowComplete: boolean }) => {
    await (nowComplete ? completeTask(id) : uncompleteTask(id))
    await refreshCurrent()
}
const onReorder = async (items: { id: string; order: number | null }[]) => {
    await reorderTasks(items)
    await refreshCurrent()
}
</script>

<template>
    <div class="space-y-3 py-2">
        <ShowPageHeader :crumbs="crumbs" :title="objective.name" :theme="objective.project?.project_area?.color_scheme" />

        <div class="flex items-center gap-3">
            <RouterLink :to="`/objectives/${objective.id}/edit`">Edit</RouterLink>
            <!-- A completed objective can't be current (the Agenda treats it as none). -->
            <template v-if="!objective.completed_at">
                <span v-if="isCurrent" class="text-sm bg-sky-700 text-white px-2 py-0.5 rounded-md">Current objective</span>
                <button
                    v-else
                    type="button"
                    class="bg-sky-500 text-white text-sm px-2 py-0.5 rounded-md cursor-pointer"
                    @click="makeCurrent"
                >Set as current objective</button>
                <template v-if="objective.project">
                    <button
                        v-if="!confirmingUpgrade"
                        type="button"
                        class="bg-sky-500 text-white text-sm px-2 py-0.5 rounded-md cursor-pointer"
                        @click="confirmingUpgrade = true"
                    >Upgrade to project</button>
                    <template v-else>
                        <button
                            type="button"
                            class="bg-sky-700 text-white text-sm px-2 py-0.5 rounded-md cursor-pointer"
                            @click="upgrade"
                        >Confirm upgrade</button>
                        <button type="button" class="text-sm cursor-pointer" @click="confirmingUpgrade = false">Cancel</button>
                    </template>
                </template>
            </template>
        </div>
        <p v-if="confirmingUpgrade" class="text-sm">
            Its tasks will become the new project's objectives.
            <span v-if="objective.due_date" class="text-red-600">The due date ({{ formatDueDate(objective.due_date) }}) will be lost, as projects don't have one.</span>
        </p>

        <CompleteToggle :completed-at="objective.completed_at" @toggle="toggleObjectiveComplete" />

        <div v-if="objective.due_date" class="text-sm">Due: {{ formatDueDate(objective.due_date) }}</div>

        <div class="space-y-2 mt-2" :data-model-theme="objective.project?.project_area?.color_scheme">
            <ChildItemList
                :items="objective.tasks ?? []"
                title="Tasks"
                base-path="tasks"
                layout="row"
                :theme="objective.project?.project_area?.color_scheme"
                @create="onCreate"
                @toggle="onToggle"
                @reorder="onReorder"
            />
            <DescriptionPanel :description="objective.description" />
        </div>
    </div>
</template>
