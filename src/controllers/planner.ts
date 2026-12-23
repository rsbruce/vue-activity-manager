import { defineController } from '@/router/defineController'
import type { Objective, Project } from '@/types/projects'
import { getActiveProjectsWithArea, getToDoListObjectives } from '@/data/projects'
import type { Event } from '@/types/events'
import { getFutureEvents } from '@/data/events'
import type { Reminder } from '@/types/reminders'
import { getVisibleReminders } from '@/data/reminders'

type PlannerData = {
    // Objectives with no project: incomplete, or completed today.
    toDoObjectives: Objective[]
    // Where a to-do objective can be assigned.
    activeProjects: Project[]
    nextEvents: Event[]
    reminders: Reminder[]
}

export const plannerController = defineController<PlannerData>(async () => {
    const [toDoObjectives, activeProjects, nextEvents, reminders] = await Promise.all([
        getToDoListObjectives(),
        getActiveProjectsWithArea(),
        getFutureEvents(10),
        getVisibleReminders(),
    ])

    return { toDoObjectives, activeProjects, nextEvents, reminders }
})
