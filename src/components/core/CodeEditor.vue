<script setup>
import { ref, watch } from "vue";
import { PrismEditor } from "vue-prism-editor";
import "vue-prism-editor/dist/prismeditor.min.css";

import { highlight, languages } from "prismjs/components/prism-core";
import "prismjs/themes/prism-tomorrow.css";

// Add any languages to support here
import "prismjs/components/prism-bash";

const props = defineProps({ 
    modelValue: String,
    lineNumbers: Boolean,
    language: String,
});

const emit = defineEmits(['update:modelValue']); 

// The library keeps what was typed for "undo". A value that comes from the page gets a new editor,
// else "undo" would bring back the text of a row that was removed, or changes that were thrown away.
const editorNumber = ref(0);
let typed = props.modelValue;
watch(() => props.modelValue, (value) => {
    if (value !== typed) editorNumber.value += 1;
    typed = value;
});

let focused = ref(false);
const editor = ref(null);

function highlighter(code) { 
    let lang = languages[props.language];

    if (props.language === "bash") {
        delete lang.comment;
        lang.fact = {
            pattern: /\#{.*?\}/,
            greedy: true
        };
        lang.string.forEach((str) => {
            str.inside = {
                fact: /\#{.*?\}/
            };
        });
    }

    return highlight(code, lang);
}

// Not the event "input", which does not come when a key such as Tab or "undo" changes the text
function updateValue(value) {
    typed = value;
    emit('update:modelValue', value);
    // The browser says nothing when such a key changes the text, and a window that asks before it closes has to know
    editor.value.$el.dispatchEvent(new Event("input", { bubbles: true }));
}
</script>

<template lang="pug">
prism-editor.my-editor(ref="editor" :key="editorNumber" :model-value="modelValue" @update:model-value="updateValue" @focus="focused = true" @blur="focused = false" :highlight="highlighter" :line-numbers="lineNumbers" :class="{ focused }")
</template>

<style scoped>
.my-editor {
    background: hsl(0deg, 0%, 14%);
    color: #ccc;
    border: 1px solid hsl(0deg, 0%, 30%);
    border-radius: 8px;
    height: auto;

    font-family: Fira code, Fira Mono, Consolas, Menlo, Courier, monospace;
    font-size: var(--size-letter-small);
    line-height: 1.5;
    padding: 5px;
}
.my-editor:hover {
    border-color: hsl(0deg, 0%, 71%);
}
.my-editor.focused {
    border-color: white;
}
</style>

<style>
.token.number {
    background-color: transparent;
    display: inline-block;
    font-size: inherit;
    margin: 0;
    padding: 0;
    height: auto;
    min-width: auto;
}

.token.fact {
    color: yellow;
}
</style>
