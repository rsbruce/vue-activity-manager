<script setup lang="ts">
import type { JournalEntry, JournalLinkType } from '@/data/journal'
import JournalEntryCard from './JournalEntryCard.vue'

// The journal entries about one thing (a category, project, objective, task,
// person or event), for the bottom of its show page. "New journal entry" opens
// the new-entry page with this thing already linked, via ?link=<type>:<id>.
defineProps<{ type: JournalLinkType; entityId: string; entries: JournalEntry[] }>()
</script>

<template>
    <section class="space-y-2">
        <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-xl font-semibold">Journal</h2>
            <RouterLink
                :to="{ path: '/journal/new', query: { link: `${type}:${entityId}` } }"
                class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 text-black flex items-center gap-2 hover:no-underline"
            >
                <font-awesome-icon icon="plus" />
                <span>New journal entry</span>
            </RouterLink>
        </div>
        <p v-if="!entries.length" class="italic text-gray-300">No journal entries yet.</p>
        <JournalEntryCard v-for="entry in entries" :key="entry.id" :entry="entry" />
    </section>
</template>
