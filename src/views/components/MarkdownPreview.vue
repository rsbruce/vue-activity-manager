<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import Viewer from '@toast-ui/editor/viewer'
import '@toast-ui/editor/dist/toastui-editor-viewer.css'

// Read-only markdown, rendered with Toast UI's viewer (same parser and
// sanitiser as the editor). Long text is cut short with a fade: to
// `clampLines` lines with no way to expand (for lists that link to the full
// text), or else to a preview with a "Show more" button.
const props = defineProps<{ markdown: string; collapsedPx?: number; clampLines?: number }>()

const content = ref<HTMLElement | null>(null)
const expanded = ref(false)
const overflows = ref(false)
const lineHeight = ref(21)
let viewer: Viewer | null = null
let observer: ResizeObserver | null = null

// The cut-off height: whole lines of the rendered text when clamping.
const limit = () => (props.clampLines ? Math.ceil(props.clampLines * lineHeight.value) : props.collapsedPx ?? 160)

function measure() {
    const first = content.value?.querySelector('.toastui-editor-contents > *')
    const lh = first ? parseFloat(getComputedStyle(first).lineHeight) : NaN
    if (Number.isFinite(lh) && lh > 0) lineHeight.value = lh
    overflows.value = !!content.value && content.value.scrollHeight > limit() + 1
}

watch(content, (el) => {
    observer?.disconnect()
    viewer?.destroy()
    if (!el) return
    viewer = new Viewer({ el, initialValue: props.markdown, usageStatistics: false })
    observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
})

watch(() => props.markdown, async (md) => {
    viewer?.setMarkdown(md)
    expanded.value = false
    await nextTick()
    measure()
})

onBeforeUnmount(() => {
    observer?.disconnect()
    viewer?.destroy()
})
</script>

<template>
    <div class="relative bg-white text-black rounded-md overflow-hidden px-3 pt-2 pb-2">
        <div
            ref="content"
            class="markdown-preview relative overflow-hidden"
            :style="overflows && !expanded ? { maxHeight: `${limit()}px` } : undefined"
        ></div>
        <!-- Clamped: fade the last line out to show there's more. -->
        <div
            v-if="clampLines && overflows"
            aria-hidden="true"
            class="absolute inset-x-0 bottom-2 h-5 bg-gradient-to-t from-white to-transparent pointer-events-none"
        ></div>
        <button
            v-if="!clampLines && overflows && !expanded"
            type="button"
            class="absolute inset-x-0 bottom-0 h-16 flex items-end justify-center pb-2 cursor-pointer bg-gradient-to-t from-black/75 to-transparent text-white text-sm font-semibold"
            @click="expanded = true"
        >Show more</button>
        <div v-if="!clampLines && overflows && expanded" class="flex justify-center pb-2">
            <button type="button" class="text-sm text-gray-600 hover:underline cursor-pointer" @click="expanded = false">Show less</button>
        </div>
    </div>
</template>

<style>
.markdown-preview .toastui-editor-contents > :first-child {
    margin-top: 0 !important;
    padding-top: 0 !important;
}
</style>
