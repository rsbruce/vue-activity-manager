<script setup lang="ts">
// Title box for the show pages, matching the Current Objective box: ancestors
// as a '/'-separated row of links above the entity name, in a themed bg-main box.
defineProps<{
    crumbs: { label: string; to: string }[]
    title: string
    theme?: string | null
}>()
</script>

<template>
    <div class="rounded-md bg-main px-3 py-2" :data-model-theme="theme ?? 'gray'">
        <div v-if="crumbs.length" class="text-base">
            <template v-for="(crumb, i) in crumbs" :key="crumb.to">
                <span v-if="i > 0"> / </span>
                <RouterLink :to="crumb.to">{{ crumb.label }}</RouterLink>
            </template>
        </div>
        <h1 class="text-2xl">{{ title }}</h1>
    </div>
</template>
