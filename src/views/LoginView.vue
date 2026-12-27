<script setup>
import { ref, inject } from "vue";
import { useAuthStore } from "../stores/authStore.js";
import { useOnce } from "@/utils/saving";
// The public mailing list of the project
const FEEDBACK = "dev@caldera.apache.org";

let username = ref("");
let password = ref("");
let loginError = ref("");
const $api = inject("$api");
const { once } = useOnce();

async function handleLogin() {
    const authStore = useAuthStore();
    try {
        await authStore.login(username, password, $api);
    } catch (error) {
        loginError.value = error;
    }
}
</script>

<template lang="pug">
#login.container.content.fullwh.is-flex.is-flex-direction-column.is-align-items-center.is-justify-content-center()
    img(src="/src/assets/img/caldera-logo.png" alt="Caldera Logo")
    .p-6
        form(@submit.prevent)
            .field
                label.label Username
                .control.has-icons-left
                    input.input(v-focus v-model="username" type="text" placeholder="username")
                    span.icon.is-small.is-left
                        font-awesome-icon(icon="fas fa-user")
            .field
                label.label Password
                .control.has-icons-left
                    input.input(v-model="password" type="password" placeholder="password")
                    span.icon.is-small.is-left
                        font-awesome-icon(icon="fas fa-lock")
            button.button.fancy-button.is-fullwidth(type="submit" @click.prevent="once(handleLogin)") Log In
        .has-text-danger
            p {{ loginError }}
        .feedback-banner.has-text-centered.is-size-7.mt-5.pt-4
            p.mb-1.has-text-grey
                | Help us improve Caldera! Let us know what you think.
                | Send feedback to 
                a(:href="`mailto:${FEEDBACK}`") {{ FEEDBACK }}
            p.has-text-grey
                | For the latest information and support, join our 
                a(href="https://discord.gg/mJsTuhZ88T" target="_blank" rel="noopener noreferrer") Discord Community
</template>

<style scoped>
#login {
    min-height: 100vh;
}

#login img {
    width: 16rem;
    margin: 16px;
}

.fancy-button:hover {
    background-image: linear-gradient(to right, #8b0000, #191970) !important;
    border-width: 2px;
}

.feedback-banner {
    border-top: 1px solid rgba(128, 128, 128, 0.2);
}

.feedback-banner a {
    color: #4A90E2;
    text-decoration: underline;
    transition: opacity 0.2s;
}

.feedback-banner a:hover,
.feedback-banner a:focus-visible {
    opacity: 0.8;
    text-decoration: underline;
    outline: 2px solid currentColor;
    outline-offset: 2px;
}
</style>
