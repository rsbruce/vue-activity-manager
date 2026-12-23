<script setup lang="ts">
import type { JournalEntry } from '@/data/journal'
import EntityJournal from '../components/journal/EntityJournal.vue'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { Objective, Project } from '@/types/projects'
import { refreshCurrent } from '@/router/defineController'
import { completeObjective, uncompleteObjective, setCurrentObjective, upgradeObjectiveToProject, patchObjective, setObjectiveCompletedAt } from '@/data/objectives'
import { softDelete, restore } from '@/data/utils'
import { createTask, completeTask, uncompleteTask, reorderTasks } from '@/data/tasks'
import ChildItemList from '../components/projects/ChildItemList.vue'
import CompleteToggle from '../components/projects/CompleteToggle.vue'
import DescriptionSection from '../components/projects/DescriptionSection.vue'
import ShowPageHeader from '../components/projects/ShowPageHeader.vue'
import DueDateButton from '../components/projects/DueDateButton.vue'
import MovePicker from '../components/projects/MovePicker.vue'
import DeleteRestoreButton from '../components/DeleteRestoreButton.vue'
import { formatDueDate } from '@/utils/dueDate'

const props = defineProps<{ objective: Objective; isCurrent: boolean; activeProjects: Project[]; journalEntries: JournalEntry[] }>()

const crumbs = computed(() => {
    const project = props.objective.project
    const area = project?.project_area
    // No project means the objective is on the to-do list (the home page).
    if (!props.objective.project_id) return [{ label: 'To-do list', to: '/' }]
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

// ── In-place edits ────────────────────────────────────────────────────
const patch = async (fields: Parameters<typeof patchObjective>[1]) => {
    await patchObjective(props.objective.id, fields)
    await refreshCurrent()
}
const setCompletedAt = async (seconds: number) => {
    await setObjectiveCompletedAt(props.objective.id, seconds)
    await refreshCurrent()
}
const trash = async () => {
    await softDelete(props.objective.id, 'objectives')
    await router.push(props.objective.project_id ? `/projects/${props.objective.project_id}` : '/')
}
const restoreObjective = async () => {
    await restore(props.objective.id, 'objectives')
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
        <ShowPageHeader
            :crumbs="crumbs"
            :title="objective.name"
            :theme="objective.project?.project_area?.color_scheme"
            editable
            @rename="(name) => patch({ name })"
        />

        <div class="flex items-center gap-3">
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

        <div class="flex flex-wrap items-start gap-2">
            <CompleteToggle :completed-at="objective.completed_at" editable @toggle="toggleObjectiveComplete" @set-completed-at="setCompletedAt" />
            <DueDateButton :due-date="objective.due_date" @set="(due_date) => patch({ due_date })" />
            <MovePicker
                v-if="objective.project?.project_area?.projects?.length"
                label="Move to project"
                :options="objective.project.project_area.projects"
                :current-id="objective.project_id"
                @move="(project_id) => patch({ project_id })"
            />
            <!-- A to-do objective can be assigned to any active project. -->
            <MovePicker
                v-else-if="!objective.project_id && activeProjects.length"
                label="Assign to project"
                :options="activeProjects.map((p) => ({ id: p.id, name: p.area_name ? `${p.area_name} / ${p.name}` : p.name }))"
                :current-id="null"
                @move="(project_id) => patch({ project_id })"
            />
            <DeleteRestoreButton class="ml-auto" variant="pill" :deleted-at="objective.deleted_at" @trash="trash" @restore="restoreObjective" />
        </div>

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
            <DescriptionSection :description="objective.description" @save="(description) => patch({ description })" />
        </div>

        <EntityJournal type="objective" :entity-id="objective.id" :entries="journalEntries" />
    </div>
</template>
