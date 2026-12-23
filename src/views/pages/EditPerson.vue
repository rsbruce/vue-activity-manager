<script setup lang="ts">
import type { Person } from '@/types/people'
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { updatePerson } from '@/data/people'
import { softDelete } from '@/data/utils'
import DeleteRestoreButton from '../components/DeleteRestoreButton.vue'
import BirthdayFields from '../components/BirthdayFields.vue'
import { birthdayInputFromColumns, birthdayToColumns } from '@/utils/birthday'

const props = defineProps({
    person: {
        type: Object as () => Person,
        required: true,
    },
})

const router = useRouter()

const form = reactive({
    firstname: props.person.firstname,
    lastname: props.person.lastname || '',
    birthday: birthdayInputFromColumns(props.person),
})
const birthdayError = ref('')

const submit = async () => {
    const birthday = birthdayToColumns(form.birthday)
    if ('error' in birthday) {
        birthdayError.value = birthday.error
        return
    }
    await updatePerson(props.person.id, {
        firstname: form.firstname,
        lastname: form.lastname || null,
        ...birthday.columns,
    })
    await router.push(`/people/${props.person.id}`)
}

const trash = async () => {
    await softDelete(props.person.id, 'people')
    await router.push('/people')
}
</script>

<template>
    <div class="py-6 space-y-4">
        <h2 class="text-xl font-semibold">Edit Person: {{ person.firstname }}</h2>
        <div class="p-2 rounded-md bg-gray-300 shadow-md w-72 text-black">
            <form @submit.prevent="submit" class="flex flex-col gap-2">
                <label>
                    <div>First Name</div>
                    <input class="bg-white border border-black rounded-md w-full" type="text" v-model="form.firstname" />
                </label>
                <label>
                    <div>Last Name</div>
                    <input class="bg-white border border-black rounded-md w-full" type="text" v-model="form.lastname" />
                </label>
                <BirthdayFields v-model="form.birthday" id-prefix="edit-person-birthday" />
                <p v-if="birthdayError" role="alert" class="text-sm text-red-700">{{ birthdayError }}</p>
                <button type="submit" class="bg-sky-500 text-white rounded-md border-2 border-black cursor-pointer">Update</button>
            </form>
            <DeleteRestoreButton :deleted-at="person.deleted_at ?? null" class="mt-2" @trash="trash" />
        </div>
    </div>
</template>
