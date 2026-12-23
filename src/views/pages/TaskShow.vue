<script setup lang="ts">
import type { JournalEntry } from '@/data/journal'
import EntityJournal from '../components/journal/EntityJournal.vue'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { Task } from '@/types/projects'
import { refreshCurrent } from '@/router/defineController'
import { completeTask, uncompleteTask, upgradeTaskToObjective, patchTask, setTaskCompletedAt } from '@/data/tasks'
import { softDelete, restore } from '@/data/utils'
import CompleteToggle from '../components/projects/CompleteToggle.vue'
import DescriptionSection from '../components/projects/DescriptionSection.vue'
import ShowPageHeader from '../components/projects/ShowPageHeader.vue'
import MovePicker from '../components/projects/MovePicker.vue'
import DeleteRestoreButton from '../components/DeleteRestoreButton.vue'

const props = defineProps<{ task: Task; journalEntries: JournalEntry[] }>()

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

// ── In-place edits ────────────────────────────────────────────────────
const patch = async (fields: Parameters<typeof patchTask>[1]) => {
    await patchTask(props.task.id, fields)
    await refreshCurrent()
}
const setCompletedAt = async (seconds: number) => {
    await setTaskCompletedAt(props.task.id, seconds)
    await refreshCurrent()
}
const trash = async () => {
    await softDelete(props.task.id, 'tasks')
    await router.push(props.task.objective_id ? `/objectives/${props.task.objective_id}` : '/project-categories')
}
const restoreTask = async () => {
    await restore(props.task.id, 'tasks')
    await refreshCurrent()
}

const toggleComplete = async () => {
    await (props.task.completed_at ? uncompleteTask(props.task.id) : completeTask(props.task.id))
    await refreshCurrent()
}
</script>

<template>
    <div class="space-y-3 py-2">
        <ShowPageHeader
            :crumbs="crumbs"
            :title="task.name"
            :theme="task.objective?.project?.project_area?.color_scheme"
            editable
            @rename="(name) => patch({ name })"
        />

        <div v-if="task.objective?.project_id" class="flex items-center gap-3">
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
        </div>

        <div class="flex flex-wrap items-start gap-2">
            <CompleteToggle
                :completed-at="task.completed_at"
                completed-class="bg-emerald-300 border-emerald-700"
                editable
                @toggle="toggleComplete"
                @set-completed-at="setCompletedAt"
            />
            <MovePicker
                v-if="task.objective?.project?.objectives?.length"
                label="Move to objective"
                :options="task.objective.project.objectives"
                :current-id="task.objective_id"
                @move="(objective_id) => patch({ objective_id })"
            />
            <DeleteRestoreButton class="ml-auto" variant="pill" :deleted-at="task.deleted_at" @trash="trash" @restore="restoreTask" />
        </div>

        <DescriptionSection :description="task.description" @save="(description) => patch({ description })" />

        <EntityJournal type="task" :entity-id="task.id" :entries="journalEntries" />
    </div>
</template>
