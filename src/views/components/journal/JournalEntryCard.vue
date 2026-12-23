<script setup lang="ts">
import { computed } from 'vue'
import { JOURNAL_LINKS, type JournalEntry } from '@/data/journal'
import { formatJournalTime } from '@/utils/journal'
import MarkdownPreview from '../MarkdownPreview.vue'

// One entry on the journal index: when it was written (and last edited, if it
// was), the first three lines of its text, and a line per kind of thing it's
// linked to. View opens the entry's page.
const props = defineProps<{ entry: JournalEntry }>()

// updated_at only moves when the title or text is edited (see saveJournalEntry).
const edited = computed(() => props.entry.updated_at > props.entry.created_at)

const linkLines = computed(() =>
    JOURNAL_LINKS.map((l) => ({ label: l.label, path: l.path, items: props.entry.links.filter((e) => e.type === l.type) }))
        .filter((line) => line.items.length),
)
</script>

<template>
    <article class="bg-slate-200 text-black rounded-md p-2 space-y-2">
        <div class="flex items-start gap-2">
            <div class="flex-1 min-w-0">
                <h3 v-if="entry.title" class="text-lg font-semibold">{{ entry.title }}</h3>
                <p class="text-sm text-gray-700">
                    {{ formatJournalTime(entry.created_at) }}
                    <span v-if="edited"> · Edited {{ formatJournalTime(entry.updated_at) }}</span>
                </p>
            </div>
            <RouterLink
                :to="`/journal/${entry.id}`"
                class="flex-none px-2 py-0.5 rounded-sm border-2 bg-gray-300 border-gray-700 text-black text-sm flex items-center gap-1 hover:no-underline"
            >
                <span>View</span>
                <font-awesome-icon icon="chevron-right" class="text-xs" />
            </RouterLink>
        </div>

        <MarkdownPreview :markdown="entry.body" :clamp-lines="3" />

        <div v-if="linkLines.length" class="space-y-0.5 text-sm">
            <p v-for="line in linkLines" :key="line.label">
                <span class="font-semibold">{{ line.label }}:&nbsp;</span>
                <template v-for="(item, i) in line.items" :key="item.id">
                    <span v-if="i">, </span>
                    <RouterLink :to="line.path(item.id)">{{ item.name }}</RouterLink>
                </template>
            </p>
        </div>
    </article>
</template>
