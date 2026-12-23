<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import DescriptionPanel from './DescriptionPanel.vue'
import ToastUiEditor from '../ToastUiEditor.vue'

// A show page's description, edited in place: the read-only panel (with a pencil
// to edit), or an "Add description" CTA when there's none, swapping to the Toast UI
// editor while editing. Saving an empty description clears it. Leaving the page
// with unsaved edits asks first (in-app navigation gets a modal; closing or
// reloading the tab gets the browser's own prompt).
// noun: what the text is called in the labels (default "description").
// required: the text can't be saved empty (Save stays disabled).
// full: show all of the text rather than a collapsed preview.
const props = defineProps<{ description: string | null; noun?: string; required?: boolean; full?: boolean }>()
const emit = defineEmits<{ save: [description: string | null] }>()

const editing = ref(false)
const draft = ref('')

const dirty = computed(() => editing.value && draft.value.trim() !== (props.description ?? '').trim())

function start() {
    draft.value = props.description ?? ''
    editing.value = true
}

const noun = computed(() => props.noun ?? 'description')
const canSave = computed(() => !props.required || !!draft.value.trim())

function save() {
    if (!canSave.value) return
    editing.value = false
    const md = draft.value.trim() ? draft.value : null
    if (md !== props.description) emit('save', md)
}

function discard() {
    editing.value = false
}

// ── Unsaved-changes guard ─────────────────────────────────────────────
const prompting = ref(false)
let resolveLeave: ((proceed: boolean) => void) | null = null

function confirmLeave(): true | Promise<boolean> {
    if (!dirty.value) return true
    prompting.value = true
    return new Promise((resolve) => (resolveLeave = resolve))
}

function answer(choice: 'stay' | 'discard' | 'save') {
    prompting.value = false
    // An empty required text can't be saved; stay so it can be fixed.
    if (choice === 'save' && !canSave.value) choice = 'stay'
    if (choice === 'save') save()
    if (choice === 'discard') discard()
    resolveLeave?.(choice !== 'stay')
    resolveLeave = null
}

// Leave covers going to another page; update covers the same page with a new id
// (e.g. one objective's page to another's).
onBeforeRouteLeave(confirmLeave)
onBeforeRouteUpdate(confirmLeave)

function onBeforeUnload(e: BeforeUnloadEvent) {
    e.preventDefault()
    e.returnValue = ''
}
function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') answer('stay')
}

watch(dirty, (isDirty) => {
    if (isDirty) window.addEventListener('beforeunload', onBeforeUnload)
    else window.removeEventListener('beforeunload', onBeforeUnload)
})
watch(prompting, (isOpen) => {
    if (isOpen) document.addEventListener('keydown', onKeydown)
    else document.removeEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', onBeforeUnload)
    document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
    <div v-if="editing" class="space-y-2">
        <ToastUiEditor v-model="draft" />
        <div class="flex gap-2">
            <button type="button" class="px-2 py-1 rounded-sm border-2 bg-sky-300 border-sky-700 text-black cursor-pointer disabled:opacity-50 disabled:cursor-default" :disabled="!canSave" @click="save">Save</button>
            <button type="button" class="ml-auto px-2 py-1 rounded-sm border-2 bg-red-300 border-red-700 text-black cursor-pointer" @click="discard">Discard changes</button>
        </div>
    </div>
    <DescriptionPanel v-else-if="description?.trim()" :description="description" :noun="noun" :full="full" editable @edit="start" />
    <button
        v-else
        type="button"
        class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 text-black flex items-center gap-2 cursor-pointer"
        @click="start"
    >
        <font-awesome-icon icon="file-lines" />
        <span>Add {{ noun }}</span>
    </button>

    <Teleport to="body">
        <div
            v-if="prompting"
            class="fixed inset-0 z-[70] bg-gray-700/80 flex items-center justify-center p-4"
            @click.self="answer('stay')"
        >
            <div role="dialog" aria-label="Unsaved changes" class="w-full max-w-md space-y-4 p-5 bg-white text-black rounded-md shadow-md">
                <h3 class="text-lg font-semibold">Unsaved changes</h3>
                <p class="text-sm text-gray-700">You have unsaved changes to the {{ noun }}. Save them before leaving?</p>
                <div class="flex flex-wrap gap-2 pt-1">
                    <button type="button" class="px-2 py-1 rounded-sm border-2 bg-sky-300 border-sky-700 cursor-pointer" @click="answer('save')">Save</button>
                    <button type="button" class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 cursor-pointer" @click="answer('stay')">Keep editing</button>
                    <button type="button" class="ml-auto px-2 py-1 rounded-sm border-2 bg-red-300 border-red-700 cursor-pointer" @click="answer('discard')">Discard changes</button>
                </div>
            </div>
        </div>
    </Teleport>
</template>
