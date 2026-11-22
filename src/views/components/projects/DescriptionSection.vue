<script setup lang="ts">
import { ref } from 'vue'
import DescriptionPanel from './DescriptionPanel.vue'
import ToastUiEditor from '../ToastUiEditor.vue'

// A show page's description, edited in place: the read-only panel (with a pencil
// to edit), or an "Add description" CTA when there's none, swapping to the Toast UI
// editor while editing. Saving an empty description clears it.
const props = defineProps<{ description: string | null }>()
const emit = defineEmits<{ save: [description: string | null] }>()

const editing = ref(false)
const draft = ref('')

function start() {
    draft.value = props.description ?? ''
    editing.value = true
}

function save() {
    editing.value = false
    const md = draft.value.trim() ? draft.value : null
    if (md !== props.description) emit('save', md)
}
</script>

<template>
    <div v-if="editing" class="space-y-2">
        <ToastUiEditor v-model="draft" />
        <div class="flex gap-2">
            <button type="button" class="px-2 py-1 rounded-sm border-2 bg-sky-300 border-sky-700 text-black cursor-pointer" @click="save">Save</button>
            <button type="button" class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 text-black cursor-pointer" @click="editing = false">Cancel</button>
        </div>
    </div>
    <DescriptionPanel v-else-if="description?.trim()" :description="description" editable @edit="start" />
    <button
        v-else
        type="button"
        class="px-2 py-1 rounded-sm border-2 bg-gray-300 border-gray-700 text-black flex items-center gap-2 cursor-pointer"
        @click="start"
    >
        <font-awesome-icon icon="file-lines" />
        <span>Add description</span>
    </button>
</template>
