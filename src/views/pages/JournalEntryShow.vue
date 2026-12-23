<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
    JOURNAL_LINKS,
    deleteJournalEntry,
    restoreJournalEntry,
    saveJournalEntry,
    type JournalEntry,
    type LinkedEntity,
} from '@/data/journal'
import { formatJournalTime } from '@/utils/journal'
import { refreshCurrent } from '@/router/defineController'
import ShowPageHeader from '../components/projects/ShowPageHeader.vue'
import DescriptionSection from '../components/projects/DescriptionSection.vue'
import JournalLinkPicker from '../components/journal/JournalLinkPicker.vue'
import DeleteRestoreButton from '../components/DeleteRestoreButton.vue'

// An entry's page, like an objective's: everything shows read-only, and each
// part has its own edit control. The title renames in place (and may be
// cleared), the text opens the editor, and the links open the picker.
const props = defineProps<{ entry: JournalEntry | null }>()

const router = useRouter()

async function save(fields: { title?: string | null; body?: string; links?: LinkedEntity[] }) {
    if (!props.entry) return
    await saveJournalEntry({
        id: props.entry.id,
        title: fields.title !== undefined ? fields.title : props.entry.title,
        body: fields.body ?? props.entry.body,
        links: (fields.links ?? props.entry.links).map((l) => ({ type: l.type, id: l.id })),
    })
    await refreshCurrent()
}

const saveTitle = (name: string) => save({ title: name || null })
// The editor is `required`, so it never hands back an empty body.
const saveBody = (md: string | null) => (md ? save({ body: md }) : undefined)

// ── Links ─────────────────────────────────────────────────────────────
const editingLinks = ref(false)
const draftLinks = ref<LinkedEntity[]>([])
function startLinks() {
    draftLinks.value = [...(props.entry?.links ?? [])]
    editingLinks.value = true
}
async function saveLinks() {
    editingLinks.value = false
    await save({ links: draftLinks.value })
}

const linkLines = computed(() =>
    JOURNAL_LINKS.map((l) => ({ label: l.label, path: l.path, items: (props.entry?.links ?? []).filter((e) => e.type === l.type) }))
        .filter((line) => line.items.length),
)

// ── Delete / restore ──────────────────────────────────────────────────
async function trash() {
    if (!props.entry) return
    await deleteJournalEntry(props.entry.id)
    await router.push('/journal')
}
async function restore() {
    if (!props.entry) return
    await restoreJournalEntry(props.entry.id)
    await refreshCurrent()
}
</script>

<template>
    <div v-if="!entry" class="py-6 space-y-2">
        <p>This journal entry doesn't exist.</p>
        <RouterLink to="/journal">Back to the journal</RouterLink>
    </div>

    <div v-else class="space-y-3 py-2">
        <ShowPageHeader
            :crumbs="[{ label: 'Journal', to: '/journal' }]"
            :title="entry.title ?? ''"
            theme="gray"
            editable
            empty-title="Untitled entry"
            @rename="saveTitle"
        />

        <div class="flex flex-wrap items-center gap-2">
            <p class="text-sm text-gray-300">
                Written {{ formatJournalTime(entry.created_at) }}
                <span v-if="entry.updated_at > entry.created_at"> · Edited {{ formatJournalTime(entry.updated_at) }}</span>
            </p>
            <DeleteRestoreButton class="ml-auto" variant="pill" :deleted-at="entry.deleted_at" @trash="trash" @restore="restore" />
        </div>
        <p v-if="entry.deleted_at" class="text-sm text-red-400">This entry is deleted. Restore it to keep it.</p>

        <DescriptionSection :description="entry.body" noun="entry" required full @save="saveBody" />

        <!-- Links: read-only lines with a pencil, or the picker while editing. -->
        <div v-if="editingLinks" class="space-y-2">
            <JournalLinkPicker v-model="draftLinks" />
            <div class="flex gap-2">
                <button type="button" class="px-2 py-1 rounded-sm border-2 bg-sky-300 border-sky-700 text-black cursor-pointer" @click="saveLinks">Save</button>
                <button type="button" class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 text-black cursor-pointer" @click="editingLinks = false">Cancel</button>
            </div>
        </div>
        <div v-else class="bg-slate-200 text-black rounded-md p-2 space-y-1">
            <div class="flex items-center gap-2">
                <h3 class="text-lg font-semibold">Linked to</h3>
                <button type="button" aria-label="Edit links" class="text-gray-700 cursor-pointer" @click="startLinks">
                    <font-awesome-icon icon="pencil" />
                </button>
            </div>
            <p v-if="!linkLines.length" class="text-sm italic text-gray-700">Nothing linked.</p>
            <p v-for="line in linkLines" :key="line.label" class="text-sm">
                <span class="font-semibold">{{ line.label }}:&nbsp;</span>
                <template v-for="(item, i) in line.items" :key="item.id">
                    <span v-if="i">, </span>
                    <RouterLink :to="line.path(item.id)">{{ item.name }}</RouterLink>
                </template>
            </p>
        </div>
    </div>
</template>
