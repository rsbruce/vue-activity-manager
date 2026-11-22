<script setup lang="ts">
import { computed, ref } from 'vue'

// Two-step delete/restore. 'block' (default) is the full-width form button;
// 'pill' matches the show pages' strip of actions (CompleteToggle etc.).
const props = defineProps<{ deletedAt: string | number | null; variant?: 'block' | 'pill' }>()

const emit = defineEmits<{
    trash: []
    restore: []
}>()

const confirming = ref(false)

const confirm = (action: 'trash' | 'restore') => {
    confirming.value = false
    if (action === 'trash') emit('trash')
    else emit('restore')
}

const styles = computed(() =>
    props.variant === 'pill'
        ? {
              // Reversed so Confirm sits on the left and Cancel lands where Delete
              // was: a double tap on Delete cancels rather than deletes.
              row: 'flex flex-row-reverse gap-2',
              base: 'px-2 py-1 rounded-sm border-2 text-black cursor-pointer',
              cancel: 'bg-gray-300 border-gray-700',
              trash: 'bg-red-300 border-red-700',
              restore: 'bg-purple-300 border-purple-700',
              // The first button stays quiet (grey) for delete; only Confirm is red.
              startTrash: 'bg-gray-300 border-gray-700',
              single: '',
              half: '',
          }
        : {
              row: 'flex gap-1',
              base: 'rounded-md border-2 border-black cursor-pointer',
              cancel: 'bg-gray-200 text-black',
              trash: 'bg-red-500 text-white',
              restore: 'bg-purple-500 text-white',
              startTrash: 'bg-red-500 text-white',
              single: 'w-full',
              half: 'w-1/2',
          },
)

const action = computed(() => (props.deletedAt ? 'restore' : 'trash'))
</script>

<template>
    <div>
        <button
            v-if="!confirming"
            type="button"
            :class="[styles.base, action === 'trash' ? styles.startTrash : styles.restore, styles.single]"
            @click="confirming = true"
        >{{ deletedAt ? 'Restore' : 'Delete' }}</button>
        <div v-else :class="styles.row">
            <button type="button" :class="[styles.base, styles.cancel, styles.half]" @click="confirming = false">Cancel</button>
            <button type="button" :class="[styles.base, styles[action], styles.half]" @click="confirm(action)">Confirm</button>
        </div>
    </div>
</template>
