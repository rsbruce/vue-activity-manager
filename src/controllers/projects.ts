import type { RouteLocationNormalized } from 'vue-router'
import { defineController } from '@/router/defineController'
import type { ProjectCategory, Project, Objective, Task } from '@/types/projects'
import { getAllProjectCategories, getProjectCategory } from '@/data/projectCategories'
import { getObjective, getObjectivesByDueDate, getObjectivesCompletedInWeek, getCurrentObjectiveId, startOfWeek, type DueDateObjective, type CategorisedObjective } from '@/data/objectives'
import { getProject, getActiveProjectsWithArea, getProjectsForPlanner } from '@/data/projects'
import { getTask } from '@/data/tasks'
import { getJournalEntriesFor, type JournalEntry } from '@/data/journal'
import type { Event } from '@/types/events'
import { getEventsFromToday } from '@/data/events'


// ── Project Categories ────────────────────────────────────────────────
type CategoriesIndexData = {
    categories: ProjectCategory[]
    projects: Project[]
}

export const categoriesIndexController = defineController<CategoriesIndexData>(
    async (): Promise<CategoriesIndexData> => {
        const [categories, projects] = await Promise.all([
            getAllProjectCategories(),
            getProjectsForPlanner(null),
        ])
        return { categories, projects }
    },
)

// ── Agenda ────────────────────────────────────────────────────────────
type AgendaData = {
    categories: ProjectCategory[]
    dueDateObjectives: DueDateObjective[]
    completedThisWeek: CategorisedObjective[]
    completedLastWeek: CategorisedObjective[]
    currentObjective: Objective | null
    activeProjects: Project[]
    nextEvents: Event[]
}

export const agendaController = defineController<AgendaData>(
    async (): Promise<AgendaData> => {
        const thisWeekStart = startOfWeek(new Date())
        // Last Monday: this week's Monday minus 7 days (date arithmetic, DST-safe).
        const lastWeekStart = new Date(thisWeekStart.getFullYear(), thisWeekStart.getMonth(), thisWeekStart.getDate() - 7)
        const [categories, dueDateObjectives, completedThisWeek, completedLastWeek, currentObjectiveId, activeProjects, nextEvents] = await Promise.all([
            getAllProjectCategories(),
            getObjectivesByDueDate(),
            getObjectivesCompletedInWeek(thisWeekStart),
            getObjectivesCompletedInWeek(lastWeekStart),
            getCurrentObjectiveId(),
            getActiveProjectsWithArea(),
            getEventsFromToday(),
        ])
        // Treat a completed/deleted pointer as "none" so finishing it reverts to
        // the picker without needing to actively clear the pointer.
        const pointed = currentObjectiveId ? await getObjective(currentObjectiveId) : undefined
        const currentObjective = pointed && !pointed.completed_at && !pointed.deleted_at ? pointed : null
        return { categories, dueDateObjectives, completedThisWeek, completedLastWeek, currentObjective, activeProjects, nextEvents }
    },
)

// Each show page also carries the journal entries linked to it.
export const categoryShowController = defineController<{ category: ProjectCategory | undefined; journalEntries: JournalEntry[] }>(
    async (route: RouteLocationNormalized) => {
        const id = route.params.id as string
        const [category, journalEntries] = await Promise.all([getProjectCategory(id), getJournalEntriesFor('project_category', id)])
        return { category, journalEntries }
    },
)

export const categoryEditController = defineController<{ category: ProjectCategory | undefined }>(
    async (route: RouteLocationNormalized): Promise<{ category: ProjectCategory | undefined }> => {
        const category = await getProjectCategory(route.params.id as string)
        return { category }
    },
)

// ── Projects ──────────────────────────────────────────────────────────
// Categories are for moving the project in place.
export const projectShowController = defineController<{ project: Project | undefined; categories: ProjectCategory[]; journalEntries: JournalEntry[] }>(
    async (route: RouteLocationNormalized) => {
        const id = route.params.id as string
        const [project, categories, journalEntries] = await Promise.all([
            getProject(id),
            getAllProjectCategories(),
            getJournalEntriesFor('project', id),
        ])
        return { project, categories, journalEntries }
    },
)

// ── Objectives ────────────────────────────────────────────────────────
// Active projects are where a to-do objective (no project) can be assigned.
export const objectiveShowController = defineController<{ objective: Objective | undefined; isCurrent: boolean; activeProjects: Project[]; journalEntries: JournalEntry[] }>(
    async (route: RouteLocationNormalized) => {
        const id = route.params.id as string
        const [objective, currentId, activeProjects, journalEntries] = await Promise.all([
            getObjective(id),
            getCurrentObjectiveId(),
            getActiveProjectsWithArea(),
            getJournalEntriesFor('objective', id),
        ])
        return { objective, isCurrent: currentId === id, activeProjects, journalEntries }
    },
)

// ── Tasks ─────────────────────────────────────────────────────────────
const loadTask = async (route: RouteLocationNormalized): Promise<{ task: Task | undefined; journalEntries: JournalEntry[] }> => {
    const id = route.params.id as string
    const [task, journalEntries] = await Promise.all([getTask(id), getJournalEntriesFor('task', id)])
    return { task, journalEntries }
}

export const taskShowController = defineController<{ task: Task | undefined; journalEntries: JournalEntry[] }>(loadTask)
