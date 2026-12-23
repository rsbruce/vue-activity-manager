<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { JOURNAL_LINKS, searchJournalLinkTargets, type LinkedEntity } from '@/data/journal'
import { useDebouncedRef } from '@/composables/useDebouncedRef'
import SearchBar from '../SearchBar.vue'

// What a journal entry is about: the chosen entities as removable chips, and a
// search across all six kinds (categories, projects, objectives, tasks, people,
// events) to add more. The search waits for typing to pause.
const links = defineModel<LinkedEntity[]>({ required: true })

const search = ref('')
const debounced = useDebouncedRef(search, 250)
const results = ref<LinkedEntity[]>([])
const searching = ref(false)

const key = (e: LinkedEntity) => `${e.type}:${e.id}`
const chosen = computed(() => new Set(links.value.map(key)))

// Shorter queries match too much to be useful, so they don't run.
const MIN_QUERY = 3
const tooShort = computed(() => search.value.trim().length > 0 && search.value.trim().length < MIN_QUERY)

// Show "Searching…" while the debounce waits, rather than a premature "No matches."
watch(search, (text) => {
    if (text.trim().length >= MIN_QUERY) searching.value = true
})

// Only the latest search's results land, even if an older one finishes later.
let latest = 0
watch(debounced, async (text) => {
    const mine = ++latest
    if (text.trim().length < MIN_QUERY) {
        results.value = []
        searching.value = false
        return
    }
    searching.value = true
    const found = await searchJournalLinkTargets(text)
    if (mine !== latest) return
    results.value = found
    searching.value = false
})

const groupedResults = computed(() =>
    JOURNAL_LINKS.map((l) => ({ label: l.label, items: results.value.filter((r) => r.type === l.type && !chosen.value.has(key(r))) }))
        .filter((g) => g.items.length),
)
const groupedChosen = computed(() =>
    JOURNAL_LINKS.map((l) => ({ label: l.label, items: links.value.filter((e) => e.type === l.type) })).filter((g) => g.items.length),
)

function add(entity: LinkedEntity) {
    // Events carry their date in search results; store the plain name.
    const name = entity.type === 'event' ? entity.name.replace(/ \(\d{4}-\d{2}-\d{2}\)$/, '') : entity.name
    links.value = [...links.value, { ...entity, name }]
    // Clear the search, ready for the next link.
    search.value = ''
    results.value = []
}
function remove(entity: LinkedEntity) {
    links.value = links.value.filter((e) => key(e) !== key(entity))
}
</script>

<template>
    <div class="bg-slate-200 text-black rounded-md p-2 space-y-2">
        <h3 class="text-lg font-semibold">Linked to</h3>

        <p v-if="!links.length" class="text-sm italic text-gray-700">Nothing yet. Search below to link this entry to projects, people, events and more.</p>
        <div v-for="group in groupedChosen" :key="group.label" class="flex flex-wrap items-center gap-1">
            <span class="text-sm font-semibold mr-1">{{ group.label }}:</span>
            <span
                v-for="entity in group.items"
                :key="key(entity)"
                class="inline-flex items-center gap-1 bg-white border border-gray-500 rounded-sm pl-2 pr-1 py-0.5 text-sm"
            >
                {{ entity.name }}
                <button type="button" :aria-label="`Unlink ${entity.name}`" class="px-1 text-gray-600 cursor-pointer" @click="remove(entity)">
                    <font-awesome-icon icon="xmark" />
                </button>
            </span>
        </div>

        <SearchBar v-model="search" placeholder="Search to link something" />

        <p v-if="tooShort" class="text-sm text-gray-700">Type at least 3 characters to search.</p>
        <div v-else-if="search.trim()" class="space-y-2">
            <p v-if="searching && !results.length" class="text-sm text-gray-700">Searching…</p>
            <p v-else-if="!groupedResults.length && !searching" class="text-sm text-gray-700">No matches.</p>
            <div v-for="group in groupedResults" :key="group.label">
                <div class="text-sm font-semibold">{{ group.label }}</div>
                <div class="flex flex-wrap gap-1 mt-0.5">
                    <button
                        v-for="entity in group.items"
                        :key="key(entity)"
                        type="button"
                        class="inline-flex items-center gap-1 bg-white border border-gray-500 rounded-sm px-2 py-0.5 text-sm cursor-pointer hover:border-black"
                        @click="add(entity)"
                    >
                        <font-awesome-icon icon="plus" class="text-xs" />
                        {{ entity.name }}
                    </button>
                </div>
            </div>
        </div>
    </div>
</template>
