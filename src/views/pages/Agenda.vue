<script setup lang="ts">
import type { Event } from '@/types/events'
import EventCard from '../components/planner/EventCard.vue'
import type { ProjectCategory, Project, Objective } from '@/types/projects'
import { computed, ref } from 'vue'
import { refreshCurrent } from '@/router/defineController'
import CategoryObjectiveBox from '../components/projects/CategoryObjectiveBox.vue'
import CurrentObjective from '../components/projects/CurrentObjective.vue'
import { completeObjective, uncompleteObjective, type DueDateObjective, type CategorisedObjective } from '@/data/objectives'
import { formatDueDateParts } from '@/utils/dueDate'
import '@/utils/dateExtensions'

const props = defineProps<{
    categories: ProjectCategory[]
    dueDateObjectives: DueDateObjective[]
    completedThisWeek: CategorisedObjective[]
    completedLastWeek: CategorisedObjective[]
    currentObjective: Objective | null
    activeProjects: Project[]
    nextEvents: Event[]
}>()

const selectedWeek = ref<'this' | 'last'>('this')
const completedObjectives = computed(() =>
    selectedWeek.value === 'this' ? props.completedThisWeek : props.completedLastWeek,
)

const todayIso = new Date().isoDate()

// The agenda by day: each day's upcoming events first, then its due
// objectives grouped by project (themed by the project's category colour,
// header linking to the project). A day with only events still gets a heading.
type CategoryGroup = { key: string; name: string; color_scheme: string | null; objectives: DueDateObjective[] }
type ProjectGroup = CategoryGroup & { to?: string }
type DateGroup = { date: string; label: string; relative: string; events: Event[]; projects: ProjectGroup[] }

const objectivesByDueDate = computed(() => {
    const byDate = new Map<string, DateGroup>()
    const dayGroup = (date: string) => {
        let group = byDate.get(date)
        if (!group) {
            const { label, relative } = formatDueDateParts(date)
            group = { date, label, relative, events: [], projects: [] }
            byDate.set(date, group)
        }
        return group
    }
    // nextEvents arrive in start order, so each day's events stay in time order.
    for (const event of props.nextEvents) {
        if (event.start_datetime) dayGroup(event.start_datetime.slice(0, 10)).events.push(event)
    }
    for (const obj of props.dueDateObjectives) {
        if (!obj.due_date) continue
        const dateGroup = dayGroup(obj.due_date)
        const key = obj.project_id ?? ''
        let project = dateGroup.projects.find((p) => p.key === key)
        if (!project) {
            // No project = on the to-do list: grey, like the list on the home page.
            project = obj.project_id
                ? { key, name: obj.project_name ?? '', color_scheme: obj.color_scheme, to: `/projects/${obj.project_id}`, objectives: [] }
                : { key, name: 'To-do list', color_scheme: 'gray', to: '/', objectives: [] }
            dateGroup.projects.push(project)
        }
        project.objectives.push(obj)
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
})

// Objectives completed this week, grouped by project category (themed box each).
const completedByCategory = computed(() => {
    const groups: CategoryGroup[] = []
    for (const obj of completedObjectives.value) {
        const key = obj.project_category_id ?? ''
        let category = groups.find((c) => c.key === key)
        if (!category) {
            // No category: a to-do objective (no project), shown grey.
            const name = props.categories.find((pc) => pc.id === obj.project_category_id)?.name ?? (obj.project_id ? '' : 'To-do list')
            category = { key, name, color_scheme: obj.color_scheme ?? 'gray', objectives: [] }
            groups.push(category)
        }
        category.objectives.push(obj)
    }
    return groups
})

// Complete / un-complete straight from the list; reload so the objective moves
// between the Agenda and Completed columns.
async function onToggleObjective(id: string, nowComplete: boolean) {
    await (nowComplete ? completeObjective(id) : uncompleteObjective(id))
    await refreshCurrent()
}
</script>

<template>
    <div class="space-y-4">
        <CurrentObjective :objective="currentObjective" :active-projects="activeProjects" />

        <hr class="border-gray-500" />

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div class="space-y-4">
                <h3 class="text-xl mb-4 mt-4 font-semibold">Agenda</h3>
            <div v-for="group in objectivesByDueDate" :key="group.date">
                <h3 class="font-semibold border-b flex justify-between items-baseline gap-2">
                    <span>{{ group.label }}</span>
                    <span class="text-sm font-normal" :class="{ 'text-red-500': group.date < todayIso }">{{ group.relative }}</span>
                </h3>
                <div class="space-y-1 mt-1">
                    <EventCard v-for="event in group.events" :key="event.id" :event="event" :show-date="false" />
                    <CategoryObjectiveBox
                        v-for="project in group.projects"
                        :key="project.key"
                        :name="project.name"
                        :to="project.to"
                        :color-scheme="project.color_scheme"
                        :objectives="project.objectives"
                        @toggle="onToggleObjective"
                    />
                </div>
            </div>
            <p v-if="!objectivesByDueDate.length">No upcoming events or objectives with a due date.</p>
        </div>

        <div class="space-y-1">
            <h3 class="text-xl mt-4 font-semibold">Completed Objectives</h3>
            <div class="flex gap-2 my-2">
                <button
                    type="button"
                    class="px-3 py-0.5 rounded-md"
                    :class="selectedWeek === 'this' ? 'bg-sky-600 text-white' : 'bg-sky-200 text-black'"
                    @click="selectedWeek = 'this'"
                >This week</button>
                <button
                    type="button"
                    class="px-3 py-0.5 rounded-md"
                    :class="selectedWeek === 'last' ? 'bg-sky-600 text-white' : 'bg-sky-200 text-black'"
                    @click="selectedWeek = 'last'"
                >Last week</button>
            </div>
            <CategoryObjectiveBox
                v-for="category in completedByCategory"
                :key="category.key"
                :name="category.name"
                :color-scheme="category.color_scheme"
                :objectives="category.objectives"
                weekday-date
                @toggle="onToggleObjective"
            />
            <p v-if="!completedByCategory.length">Nothing completed {{ selectedWeek === 'this' ? 'this' : 'last' }} week.</p>
        </div>
        </div>
    </div>
</template>
