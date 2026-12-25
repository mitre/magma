<script setup>
import { nextTick, ref } from "vue";

const props = defineProps({
  commands: { type: Array, required: true },
  // (command, isApproved) => Promise of the reason when the server did not take it, else of ""
  decide: { type: Function, required: true },
});

const box = ref(null);
const busyId = ref("");
const failure = ref({});

const describe = (command) => `${command.is_cleanup ? "Clean-Up of " : ""}${command.name} on ${command.host}`;

async function choose(command, isApproved) {
  if (busyId.value) return;
  busyId.value = command.link_id;
  const reason = await props.decide(command, isApproved);
  busyId.value = "";
  failure.value = reason ? { id: command.link_id, reason } : {};
  // The buttons of this command are gone now. Without this, the keyboard starts again at the top of the page.
  await nextTick();
  if (!reason) (box.value?.querySelector("button") ?? box.value?.querySelector("h3"))?.focus();
}
</script>

<template lang="pug">
section.box(ref="box")
    h3.title.is-5.mb-2(tabindex="-1") Waiting for You: {{ props.commands.length }}
    ul(v-if="props.commands.length")
        li.waiting(v-for="command in props.commands" :key="command.link_id")
            .what
                strong {{ command.label ? `${command.label}. ` : "" }}{{ command.is_cleanup ? "Clean-Up of " : "" }}{{ command.name }}
                |  on {{ command.host }}
                pre(v-if="command.command") {{ command.command }}
                p(v-else) Command Not Loaded
                p.failed(v-if="failure.id === command.link_id" role="alert") {{ failure.reason }}
            .buttons.mb-0
                button.button.is-primary(type="button" :aria-disabled="busyId !== ''" :aria-label="`Approve ${describe(command)}`" @click="choose(command, true)") Approve
                button.button(type="button" :aria-disabled="busyId !== ''" :aria-label="`Skip ${describe(command)}`" @click="choose(command, false)") Skip
</template>

<style scoped>
.waiting {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
  padding: 0.6rem 0;
  border-top: 1px solid var(--line);
}
.what {
  flex: 1 1 18rem;
  min-width: 0;
}
/* One below the other where both do not fit. The style of all pages keeps such buttons on one line. */
.buttons {
  flex-wrap: wrap !important;
  min-width: 0;
}
pre {
  margin: 0.3rem 0 0;
  padding: 0.4rem 0.6rem;
  max-height: 10rem;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.failed {
  color: var(--bad);
}
</style>
