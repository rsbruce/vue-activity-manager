<script setup lang="ts">
import type { JournalEntry } from '@/data/journal'
import EntityJournal from '../components/journal/EntityJournal.vue'
import type { Project, ProjectCategory } from '@/types/projects'
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { refreshCurrent } from '@/router/defineController'
import { updateProjectStatus, patchProject } from '@/data/projects'
import { softDelete, restore } from '@/data/utils'
import { createObjective, completeObjective, uncompleteObjective, reorderObjectives } from '@/data/objectives'
import ChildItemList from '../components/projects/ChildItemList.vue'
import DescriptionSection from '../components/projects/DescriptionSection.vue'
import StatusButtons from '../components/projects/StatusButtons.vue'
import ShowPageHeader from '../components/projects/ShowPageHeader.vue'
import MovePicker from '../components/projects/MovePicker.vue'
import DeleteRestoreButton from '../components/DeleteRestoreButton.vue'

const props = defineProps<{ project: Project; categories: ProjectCategory[]; journalEntries: JournalEntry[] }>()

const router = useRouter()

const crumbs = computed(() =>
    props.project.project_area
        ? [{ label: props.project.project_area.name, to: `/project-categories/${props.project.project_area.id}` }]
        : [],
)

// ── In-place edits ────────────────────────────────────────────────────
const patch = async (fields: Parameters<typeof patchProject>[1]) => {
    await patchProject(props.project.id, fields)
    await refreshCurrent()
}
const trash = async () => {
    await softDelete(props.project.id, 'projects')
    await router.push(props.project.project_category_id ? `/project-categories/${props.project.project_category_id}` : '/project-categories')
}
const restoreProject = async () => {
    await restore(props.project.id, 'projects')
    await refreshCurrent()
}

const setStatus = async (status: string) => {
    await updateProjectStatus(props.project.id, status)
    await refreshCurrent()
}

const objectivesWithChildren = computed(() =>
    (props.project.objectives ?? []).map((o) => ({ ...o, children: o.tasks })),
)

const onCreate = async (name: string, dueDate: string | null) => {
    await createObjective({ name, project_id: props.project.id, due_date: dueDate })
    await refreshCurrent()
}
const onToggle = async ({ id, nowComplete }: { id: string; nowComplete: boolean }) => {
    await (nowComplete ? completeObjective(id) : uncompleteObjective(id))
    await refreshCurrent()
}
const onReorder = async (items: { id: string; order: number | null }[]) => {
    await reorderObjectives(items)
    await refreshCurrent()
}
</script>

<template>
    <div class="space-y-3 py-2">
        <ShowPageHeader
            :crumbs="crumbs"
            :title="project.name"
            :theme="project.project_area?.color_scheme"
            editable
            @rename="(name) => patch({ name })"
        />

        <div class="flex flex-wrap items-start gap-2">
            <StatusButtons :model-value="project.status ?? 'active'" @update:model-value="setStatus" />
            <MovePicker
                v-if="categories.length > 1"
                label="Move to category"
                :options="categories"
                :current-id="project.project_category_id"
                @move="(project_category_id) => patch({ project_category_id })"
            />
            <DeleteRestoreButton class="ml-auto" variant="pill" :deleted-at="project.deleted_at" @trash="trash" @restore="restoreProject" />
        </div>

        <div class="space-y-2 mt-2" :data-model-theme="project.project_area?.color_scheme">
            <ChildItemList
                :items="objectivesWithChildren"
                title="Objectives"
                base-path="objectives"
                child-label="tasks"
                layout="row"
                with-due-date
                :theme="project.project_area?.color_scheme"
                @create="onCreate"
                @toggle="onToggle"
                @reorder="onReorder"
            />
            <DescriptionSection :description="project.description" @save="(description) => patch({ description })" />
        </div>

        <EntityJournal type="project" :entity-id="project.id" :entries="journalEntries" />
    </div>
</template>
