import { onBeforeUnmount, ref, watch, type Ref } from 'vue'

// A copy of `source` that only catches up after it has stopped changing for
// `ms` milliseconds, e.g. so a search box filters once typing pauses.
export function useDebouncedRef<T>(source: Ref<T>, ms: number): Ref<T> {
    const debounced = ref(source.value) as Ref<T>
    let timer: ReturnType<typeof setTimeout> | undefined
    watch(source, (value) => {
        clearTimeout(timer)
        timer = setTimeout(() => (debounced.value = value), ms)
    })
    onBeforeUnmount(() => clearTimeout(timer))
    return debounced
}
