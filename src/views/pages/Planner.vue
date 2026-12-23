<script lang="ts" setup>
import { computed } from 'vue'
import type { Objective, Project } from '@/types/projects'
import type { Event } from '@/types/events'
import { completeObjective, uncompleteObjective, createObjective, patchObjective } from '@/data/objectives'
import ToDoList from '../components/planner/ToDoList.vue'
import ReminderList from '../components/planner/ReminderList.vue'
import UpcomingEvents from '../components/planner/UpcomingEvents.vue'
import { resolveReminder, unresolveReminder } from '@/data/reminders'
import type { Reminder } from '@/types/reminders'
import { refreshCurrent } from '@/router/defineController'

const props = defineProps<{
    toDoObjectives: Objective[]
    activeProjects: Project[]
    nextEvents: Event[]
    reminders: Reminder[]
}>()

const sortedToDos = computed<Objective[]>(() =>
    [...props.toDoObjectives].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
)

async function handleToggle(objectiveId: string, complete: boolean) {
    await (complete ? completeObjective(objectiveId) : uncompleteObjective(objectiveId))
    await refreshCurrent()
}

// No project: a new item goes straight onto the to-do list.
async function addToDo(name: string) {
    await createObjective({ name, project_id: null })
    await refreshCurrent()
}

// Assigning a project moves the objective off the to-do list.
async function assignProject(objectiveId: string, projectId: string) {
    await patchObjective(objectiveId, { project_id: projectId })
    await refreshCurrent()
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
                :objectives="sortedToDos"
                :projects="activeProjects"
                @toggle="handleToggle"
                @add-objective="addToDo"
                @assign="assignProject"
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
