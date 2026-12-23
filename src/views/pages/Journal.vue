<script setup lang="ts">
import type { JournalEntry } from '@/data/journal'
import JournalEntryCard from '../components/journal/JournalEntryCard.vue'

defineProps<{ entries: JournalEntry[] }>()
</script>

<template>
    <div class="py-6 space-y-3">
        <RouterLink
            to="/journal/new"
            class="w-fit px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 text-black flex items-center gap-2 hover:no-underline"
        >
            <font-awesome-icon icon="plus" />
            <span>New journal entry</span>
        </RouterLink>

        <p v-if="!entries.length" class="italic">No journal entries yet.</p>
        <div class="space-y-2">
            <JournalEntryCard v-for="entry in entries" :key="entry.id" :entry="entry" />
        </div>
    </div>
</template>
