<script setup lang="ts">
import { nextTick, ref } from 'vue'

// Title box for the show pages, matching the Current Objective box: ancestors
// as a '/'-separated row of links above the entity name, in a themed bg-main box.
// With `editable`, a pencil beside the name renames it in place (Enter or
// clicking away saves, Escape cancels).
const props = defineProps<{
    crumbs: { label: string; to: string }[]
    title: string
    theme?: string | null
    editable?: boolean
    // For optional titles: shown in place of a blank title, and the rename may
    // clear it (emitting '').
    emptyTitle?: string
}>()
const emit = defineEmits<{ rename: [name: string] }>()

const editing = ref(false)
const draft = ref('')
const input = ref<HTMLInputElement | null>(null)

async function start() {
    draft.value = props.title
    editing.value = true
    await nextTick()
    input.value?.select()
}

function save() {
    if (!editing.value) return
    editing.value = false
    const name = draft.value.trim()
    const canBeEmpty = props.emptyTitle !== undefined
    if ((name || canBeEmpty) && name !== props.title) emit('rename', name)
}

function cancel() {
    editing.value = false
}
</script>

<template>
    <div class="rounded-md bg-main px-3 py-2" :data-model-theme="theme ?? 'gray'">
        <div v-if="crumbs.length" class="text-base">
            <template v-for="(crumb, i) in crumbs" :key="crumb.to">
                <span v-if="i > 0"> / </span>
                <RouterLink :to="crumb.to">{{ crumb.label }}</RouterLink>
            </template>
        </div>
        <input
            v-if="editing"
            ref="input"
            v-model="draft"
            type="text"
            aria-label="Name"
            class="text-2xl w-full rounded-md border border-black px-1"
            @keydown.enter.prevent="save"
            @keydown.esc.prevent="cancel"
            @blur="save"
        />
        <h1 v-else class="text-2xl">
            <span v-if="!title && emptyTitle" class="italic text-gray-700">{{ emptyTitle }}</span>
            <template v-else>{{ title }}</template>
            <button v-if="editable" type="button" aria-label="Rename" class="text-base text-gray-700 cursor-pointer align-middle ml-1" @click="start">
                <font-awesome-icon icon="pencil" />
            </button>
        </h1>
    </div>
</template>
