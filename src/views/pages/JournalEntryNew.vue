<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getLinkTarget, isJournalLinkType, linkConfig, saveJournalEntry, type LinkedEntity } from '@/data/journal'
import ToastUiEditor from '../components/ToastUiEditor.vue'
import JournalLinkPicker from '../components/journal/JournalLinkPicker.vue'

// A new entry: every input open from the start. Nothing is written until Save.
// Existing entries open in show mode instead (JournalEntryShow).
//
// From a show page's "New journal entry", the URL carries ?link=<type>:<id>
// (e.g. ?link=project:abc123). That thing starts out linked, and Back, Cancel
// and Save return to its page rather than the journal.
const route = useRoute()
const router = useRouter()

const title = ref('')
const body = ref('')
const links = ref<LinkedEntity[]>([])
const saving = ref(false)

const canSave = computed(() => !!body.value.trim() && !saving.value)

const origin = ref<LinkedEntity | null>(null)
const returnTo = computed(() => (origin.value ? linkConfig(origin.value.type).path(origin.value.id) : '/journal'))
const returnLabel = computed(() => origin.value?.name ?? 'Journal')

onMounted(async () => {
    const [type, id] = String(route.query.link ?? '').split(':')
    if (!isJournalLinkType(type) || !id) return
    const target = await getLinkTarget(type, id)
    if (!target) return
    origin.value = target
    if (!links.value.some((l) => l.type === target.type && l.id === target.id)) {
        links.value = [target, ...links.value]
    }
})

async function save() {
    if (!canSave.value) return
    saving.value = true
    try {
        await saveJournalEntry({
            title: title.value,
            body: body.value,
            links: links.value.map((l) => ({ type: l.type, id: l.id })),
        })
        await router.push(returnTo.value)
    } finally {
        saving.value = false
    }
}
</script>

<template>
    <div class="py-6 space-y-3">
        <RouterLink :to="returnTo" class="text-sm flex items-center gap-1 w-fit">
            <font-awesome-icon icon="arrow-left" />
            <span>{{ returnLabel }}</span>
        </RouterLink>

        <label class="block">
            <span class="sr-only">Title (optional)</span>
            <input
                id="journal-title"
                v-model="title"
                type="text"
                placeholder="Title (optional)"
                class="w-full bg-white text-black border border-black rounded-md px-2 py-1 text-lg"
            />
        </label>

        <ToastUiEditor v-model="body" />

        <JournalLinkPicker v-model="links" />

        <div class="flex flex-wrap items-center gap-2">
            <button
                type="button"
                class="px-2 py-1 rounded-sm border-2 bg-sky-300 border-sky-700 text-black cursor-pointer disabled:opacity-50 disabled:cursor-default"
                :disabled="!canSave"
                @click="save"
            >Save entry</button>
            <RouterLink :to="returnTo" class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 text-black hover:no-underline">Cancel</RouterLink>
            <span v-if="!body.trim()" class="text-sm text-gray-300">Write something to save.</span>
        </div>
    </div>
</template>
