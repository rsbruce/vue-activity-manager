<script setup lang="ts">
// Trailing chevron for list rows that open a show page: the visible cue (on
// touch screens, where there's no hover) that the row goes somewhere. The
// whole row is the tap target: the row is `relative` and its name link
// stretches over it with `after:absolute after:inset-0`; controls in the row
// (checkboxes, buttons) sit above that with `relative z-10`.
</script>

<template>
    <font-awesome-icon icon="chevron-right" aria-hidden="true" class="ml-auto flex-none pl-1 text-xs text-gray-500" />
</template>
