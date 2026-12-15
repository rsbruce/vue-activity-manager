<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'

// A plain modal panel for a small form: title + whatever the slot holds.
// Clicking the backdrop or pressing Escape closes it.
defineProps<{ title: string }>()
const open = defineModel<boolean>('open', { required: true })

function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') open.value = false
}
watch(open, (isOpen) => {
    if (isOpen) document.addEventListener('keydown', onKeydown)
    else document.removeEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
    <Teleport to="body">
        <div
            v-if="open"
            class="fixed inset-0 z-[70] bg-gray-700/80 flex items-center justify-center p-4"
            @click.self="open = false"
        >
            <div role="dialog" :aria-label="title" class="w-full max-w-md space-y-4 p-5 bg-white text-black rounded-md shadow-md">
                <div class="flex items-center justify-between">
                    <h3 class="text-lg font-semibold">{{ title }}</h3>
                    <button type="button" aria-label="Close" class="w-8 h-8 flex items-center justify-center cursor-pointer" @click="open = false">
                        <font-awesome-icon icon="xmark" />
                    </button>
                </div>
                <slot />
            </div>
        </div>
    </Teleport>
</template>
