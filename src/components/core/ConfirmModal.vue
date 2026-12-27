<script setup>
import { ref } from "vue";

import { useDialog } from "@/utils/dialog";

// A question that lies above the page. useQuestion() in question.js shows it.
defineProps({
    title: { type: String, required: true },
    text: { type: String, required: true },
    // What the two buttons say. The first one leaves everything as it is
    stay: { type: String, default: "Cancel" },
    action: { type: String, required: true },
});
const emit = defineEmits(["answer"]);
const card = ref(null);
useDialog(card, () => true, () => emit("answer", false));
</script>

<template lang="pug">
.modal.is-active
    .modal-background(@click="emit('answer', false)")
    .modal-card(ref="card" role="alertdialog" aria-modal="true" aria-labelledby="question-title" aria-describedby="question-text")
        header.modal-card-head
            p#question-title.modal-card-title {{ title }}
        .modal-card-body
            p#question-text {{ text }}
        footer.modal-card-foot.is-flex.is-justify-content-flex-end
            button.button(type="button" @click="emit('answer', false)") {{ stay }}
            button.button.is-danger(type="button" @click="emit('answer', true)") {{ action }}
</template>
