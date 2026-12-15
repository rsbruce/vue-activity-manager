<script lang="ts" setup>
import { computed, ref, watch} from 'vue'
import type { ProjectCategory, Project, Objective } from '@/types/projects'
import { getProjectsForPlanner, getToDoListProject } from '@/data/projects'
import type { Event } from '@/types/events'
import { completeObjective, uncompleteObjective, createObjective, type DueDateObjective } from '@/data/objectives'
import ToDoList from '../components/planner/ToDoList.vue'
import ReminderList from '../components/planner/ReminderList.vue'
import UpcomingEvents from '../components/planner/UpcomingEvents.vue'
import { resolveReminder, unresolveReminder } from '@/data/reminders'
import type { Reminder } from '@/types/reminders'
import { refreshCurrent } from '@/router/defineController'
import { query } from '@/db/index.ts'

const props = defineProps<{
    projectCategories: ProjectCategory[]
    toDoList: Project | null
    toDoListId: string | null
    nextEvents: Event[]
    reminders: Reminder[]
}>()

// ── Local, navigable copies ───────────────────────────────────────────
const toDoList = ref<Project | null>(props.toDoList)

watch(() => props.toDoList, (v) => { toDoList.value = v })

async function reloadToDoList() {
    toDoList.value = props.toDoListId ? (await getToDoListProject(props.toDoListId)) ?? null : null
}


const toDoListCategory = computed(() => props.projectCategories.find((pc) => pc.id === toDoList.value?.project_category_id))
const toDoObjectives = computed<Objective[]>(() =>
    [...(toDoList.value?.objectives ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
)
async function handleToggle(objectiveId: string, complete: boolean) {
    await (complete ? completeObjective(objectiveId) : uncompleteObjective(objectiveId))
    await reloadToDoList()
}
async function addToDoObjective(name: string) {
    if (!props.toDoListId) return
    await createObjective({ name, project_id: props.toDoListId })
    await reloadToDoList()
}

async function toggleReminder(reminderId: string, nowResolved: boolean) {
    await (nowResolved ? resolveReminder(reminderId) : unresolveReminder(reminderId))
    await refreshCurrent()
}

</script>

<template>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-2 mt-6 mb-10">
        <div class="space-y-2">
            <ToDoList
                v-if="toDoList && toDoListCategory"
                :project-name="toDoList.name"
                :objectives="toDoObjectives"
                :theme="toDoListCategory.color_scheme"
                @toggle="handleToggle"
                @add-objective="addToDoObjective"
            />
            <ReminderList
                :reminders="reminders"
                all-link
                @toggle="toggleReminder"
            />
        </div>
        <UpcomingEvents :events="nextEvents" />
    </div>
</template>
