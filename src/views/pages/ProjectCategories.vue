<script setup lang="ts">
import type { Objective, Project, ProjectCategory } from '@/types/projects'
import { computed, reactive, ref, watch } from 'vue'
import { refreshCurrent } from '@/router/defineController'
import { createProjectCategory, reorderProjectCategories } from '@/data/projectCategories'
import { setToDoListProject, clearToDoListProject } from '@/data/projects'
import ReorderingModal from '../components/projects/ReorderingModal.vue'
import DueDateButton from '../components/projects/DueDateButton.vue'
import { patchObjective } from '@/data/objectives'
import FormModal from '../components/FormModal.vue'

const props = defineProps<{
    categories: ProjectCategory[]
    projects: Project[]
    toDoListProjectId: string | null
}>()

// The two forms live in modals opened from the CTAs at the top.
const newCategoryOpen = ref(false)
const toDoOpen = ref(false)

// Selecting a project immediately persists it as the to-do list project;
// selecting "None" clears it.
const selectedToDoProject = ref(props.toDoListProjectId ?? '')
// Show the current choice on open, in case a sync changed it meanwhile.
watch(toDoOpen, (isOpen) => {
    if (isOpen) selectedToDoProject.value = props.toDoListProjectId ?? ''
})
const setToDoProject = async () => {
    if (selectedToDoProject.value) {
        await setToDoListProject(selectedToDoProject.value)
    } else {
        await clearToDoListProject()
    }
    toDoOpen.value = false
    await refreshCurrent()
}

const form = reactive({ name: '', color_scheme: 'amber' })

const submit = async () => {
    if (!form.name.trim()) return
    await createProjectCategory({ name: form.name.trim(), color_scheme: form.color_scheme })
    form.name = ''
    form.color_scheme = 'amber'
    newCategoryOpen.value = false
    await refreshCurrent()
}

const modalOpen = ref(false)
const reorder = async (items: { id: string; order: number | null }[]) => {
    await reorderProjectCategories(items)
    await refreshCurrent()
}

// ── Unscheduled objectives ────────────────────────────────────────────
// Incomplete objectives with no due date, in active projects, leaving out the
// to-do list project and each category's general project (whose items are
// meant to sit undated). Scheduling one moves it onto the Agenda.
const excludedProjectIds = computed(() => new Set([
    props.toDoListProjectId,
    ...props.categories.map((c) => c.general_project_id),
].filter((id): id is string => !!id)))

const activeProjects = computed(() => props.projects.filter((p) => p.status === 'active'))

const unscheduledFor = (project: Project): Objective[] =>
    excludedProjectIds.value.has(project.id)
        ? []
        : (project.objectives ?? [])
              .filter((o) => !o.completed_at && !o.due_date)
              .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0))

// Left column: categories in their order, each with its active projects and
// their unscheduled counts.
const categoryRows = computed(() =>
    props.categories.map((category) => ({
        category,
        projects: activeProjects.value
            .filter((p) => p.project_category_id === category.id)
            .map((project) => ({ project, count: unscheduledFor(project).length })),
    })),
)

// Clicking a category or project filters the right column; null = everything.
const filter = ref<{ kind: 'category' | 'project'; id: string; name: string } | null>(null)
const toggleFilter = (kind: 'category' | 'project', id: string, name: string) => {
    filter.value = filter.value?.kind === kind && filter.value.id === id ? null : { kind, id, name }
    tab.value = 'unscheduled'
}

// Right column: one group per project, projects whose oldest unscheduled
// objective is oldest first, so stale ones surface.
const unscheduledGroups = computed(() =>
    activeProjects.value
        .filter((p) => !filter.value
            || (filter.value.kind === 'project' ? p.id === filter.value.id : p.project_category_id === filter.value.id))
        .map((project) => ({
            project,
            category: props.categories.find((c) => c.id === project.project_category_id),
            objectives: unscheduledFor(project),
        }))
        .filter((g) => g.objectives.length)
        .sort((a, b) => (a.objectives[0]!.created_at ?? 0) - (b.objectives[0]!.created_at ?? 0)),
)
const unscheduledCount = computed(() => unscheduledGroups.value.reduce((n, g) => n + g.objectives.length, 0))

const schedule = async (objectiveId: string, due_date: string | null) => {
    if (!due_date) return
    await patchObjective(objectiveId, { due_date })
    await refreshCurrent()
}

// Mobile shows one column at a time; from lg both sit side by side.
const tab = ref<'unscheduled' | 'projects'>('unscheduled')
</script>

<template>
    <div class="py-6 space-y-3 w-full">
        <div class="flex flex-wrap gap-2">
            <button
                type="button"
                class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 text-black flex items-center gap-2 cursor-pointer"
                @click="newCategoryOpen = true"
            >
                <font-awesome-icon icon="plus" />
                <span>New category</span>
            </button>
            <button
                type="button"
                class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 text-black flex items-center gap-2 cursor-pointer"
                @click="toDoOpen = true"
            >
                <font-awesome-icon icon="clipboard-list" />
                <span>To-do list project</span>
            </button>
        </div>

        <div class="flex gap-2 lg:hidden">
            <button type="button" class="flex-1 px-2 py-0.5 rounded-md whitespace-nowrap" :class="tab === 'unscheduled' ? 'bg-sky-600 text-white' : 'bg-sky-200 text-black'" @click="tab = 'unscheduled'">Unscheduled ({{ unscheduledCount }})</button>
            <button type="button" class="flex-1 px-2 py-0.5 rounded-md whitespace-nowrap" :class="tab === 'projects' ? 'bg-sky-600 text-white' : 'bg-sky-200 text-black'" @click="tab = 'projects'">Projects</button>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <!-- Projects: the map. A row filters the unscheduled list; its chevron opens the project. -->
            <section class="space-y-2" :class="tab === 'projects' ? '' : 'hidden lg:block'">
                <div class="flex gap-2 items-center">
                    <h2 class="text-xl font-semibold">Projects</h2>
                    <div class="rounded-full bg-white w-6 h-6 flex justify-center items-center border cursor-pointer" aria-label="Reorder categories" @click="modalOpen = true">
                        <font-awesome-icon class="text-black" icon="up-down" />
                    </div>
                </div>
                <p v-if="!categories.length">No project categories yet.</p>
                <div
                    v-for="row in categoryRows"
                    :key="row.category.id"
                    :data-model-theme="row.category.color_scheme"
                    class="bg-main rounded-md p-2 text-black"
                >
                    <div class="flex items-center gap-2 mb-1">
                        <button
                            type="button"
                            class="text-lg font-semibold text-left cursor-pointer"
                            :class="filter?.kind === 'category' && filter.id === row.category.id ? 'underline' : ''"
                            @click="toggleFilter('category', row.category.id, row.category.name)"
                        >{{ row.category.name }}</button>
                        <RouterLink :to="`/project-categories/${row.category.id}`" aria-label="Open category" class="ml-auto px-1 text-xs text-gray-600 hover:no-underline">
                            <font-awesome-icon icon="chevron-right" />
                        </RouterLink>
                    </div>
                    <p v-if="!row.projects.length" class="text-sm italic text-gray-700">No active projects.</p>
                    <div
                        v-for="{ project, count } in row.projects"
                        :key="project.id"
                        class="flex items-center gap-2 border-t border-gray-500 py-0.5"
                        :class="count ? '' : 'opacity-60'"
                    >
                        <button
                            type="button"
                            class="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer rounded-sm px-1"
                            :class="filter?.kind === 'project' && filter.id === project.id ? 'bg-white shadow-sm' : ''"
                            @click="toggleFilter('project', project.id, project.name)"
                        >
                            <span class="font-semibold truncate">{{ project.name }}</span>
                            <span class="ml-auto text-sm">{{ count || '–' }}</span>
                        </button>
                        <RouterLink :to="`/projects/${project.id}`" aria-label="Open project" class="px-1 text-xs text-gray-600 hover:no-underline">
                            <font-awesome-icon icon="chevron-right" />
                        </RouterLink>
                    </div>
                </div>
                <ReorderingModal v-model:open="modalOpen" :items="categories" :theme="null" @save="reorder" />
            </section>

            <!-- Unscheduled: incomplete, no due date, in active projects. -->
            <section class="space-y-2" :class="tab === 'unscheduled' ? '' : 'hidden lg:block'">
                <div class="flex items-center gap-2 flex-wrap">
                    <h2 class="text-xl font-semibold">Unscheduled · {{ unscheduledCount }}</h2>
                    <button
                        v-if="filter"
                        type="button"
                        class="ml-auto px-2 py-0.5 rounded-sm border-2 bg-gray-300 border-gray-700 text-black text-sm flex items-center gap-2 cursor-pointer"
                        @click="filter = null"
                    >
                        <span>{{ filter.name }}</span>
                        <font-awesome-icon icon="xmark" />
                    </button>
                </div>
                <p v-if="!unscheduledGroups.length" class="italic">Nothing unscheduled{{ filter ? ' here' : '' }}.</p>
                <div
                    v-for="group in unscheduledGroups"
                    :key="group.project.id"
                    :data-model-theme="group.category?.color_scheme ?? 'gray'"
                    class="bg-main rounded-md px-2 py-1 text-black"
                >
                    <div class="text-sm">
                        <RouterLink v-if="group.category" :to="`/project-categories/${group.category.id}`">{{ group.category.name }}</RouterLink>
                        <span v-if="group.category"> / </span>
                        <RouterLink :to="`/projects/${group.project.id}`" class="font-semibold">{{ group.project.name }}</RouterLink>
                    </div>
                    <div
                        v-for="objective in group.objectives"
                        :key="objective.id"
                        class="flex items-center gap-2 border-t border-gray-500"
                    >
                        <RouterLink :to="`/objectives/${objective.id}`" class="font-semibold truncate min-w-0 flex-1">{{ objective.name }}</RouterLink>
                        <DueDateButton :due-date="null" icon-only @set="(d) => schedule(objective.id, d)" />
                    </div>
                </div>
            </section>
        </div>

        <FormModal v-model:open="newCategoryOpen" title="New project category">
            <form @submit.prevent="submit" class="flex flex-col gap-2">
                <label>
                    <div>Name</div>
                    <input class="bg-white border border-black rounded-md w-full" type="text" v-model="form.name" />
                </label>
                <label>
                    <div>Color Scheme</div>
                    <select class="bg-white border border-black rounded-md w-full" v-model="form.color_scheme">
                        <option value="green">Green</option>
                        <option value="amber">Amber</option>
                        <option value="purple">Purple</option>
                        <option value="rose">Rose</option>
                    </select>
                </label>
                <button type="submit" class="bg-sky-500 text-white rounded-md border-2 border-black cursor-pointer">Create</button>
            </form>
        </FormModal>

        <FormModal v-model:open="toDoOpen" title="To-do list project">
            <select
                class="bg-white border border-black rounded-md w-full"
                v-model="selectedToDoProject"
                @change="setToDoProject"
            >
                <option value="">None</option>
                <option v-for="project in projects.filter(p => p.status == 'active')" :value="project.id" :key="project.id">{{ project.name }}</option>
            </select>
        </FormModal>
    </div>
</template>
