import type { RouteLocationNormalized } from 'vue-router'
import { defineController } from '@/router/defineController'
import { getJournalEntries, getJournalEntry, type JournalEntry } from '@/data/journal'

export const journalIndexController = defineController<{ entries: JournalEntry[] }>(async () => ({
    entries: await getJournalEntries(),
}))

// null when there's no such entry, so the page can say so.
export const journalEntryController = defineController<{ entry: JournalEntry | null }>(
    async (route: RouteLocationNormalized) => ({
        entry: (await getJournalEntry(route.params.id as string)) ?? null,
    }),
)
