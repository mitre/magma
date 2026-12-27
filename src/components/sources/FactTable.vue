<script setup>
import { ref, inject } from "vue";
import { storeToRefs } from "pinia";
import { toast } from "bulma-toast";

import AbilitySelection from "@/components/abilities/AbilitySelection.vue";
import AddAbilitiesFromAdversaryModal from "@/components/adversaries/AddAbilitiesFromAdversaryModal.vue";
import { useSourceStore } from "@/stores/sourceStore.js";
import { tryChange } from "@/utils/saving";
import { getAbilityFacts } from "@/utils/abilityUtil.js";

const $api = inject("$api");

const sourceStore = useSourceStore();
const { selectedSource } = storeToRefs(sourceStore);

// The open row, for the page too
const factIndexToEdit = defineModel("row", { type: Number, default: -1 });
// Whether nobody has written a score into the open row: with a value it gets the one of the server
let isWaiting = false;
let showAbilitySelection = ref(false);
let showAddFromAdversary = ref(false);

// Without a score, because the server has its own for a fact that has none
const newFact = (trait = "") => ({ trait, value: "" });

function editFact(factIndex) {
  const { value, score } = selectedSource.value.facts[factIndex];
  // A 0 that somebody has written is a text until it is saved. The one of a fact that waits is a number
  isWaiting = !value && !score;
  factIndexToEdit.value = factIndex;
}

function setValue(fact, text) {
  fact.value = text;
  if (isWaiting) fact.score = undefined;
}

// An empty field is no score either
function setScore(fact, text) {
  fact.score = text.trim() || undefined;
  isWaiting = !fact.score;
}

function addFact() {
  selectedSource.value.facts.push(newFact());
  editFact(selectedSource.value.facts.length - 1);
}

function removeFact(factIndex) {
  selectedSource.value.facts.splice(factIndex, 1);
  saveFacts();
}

async function saveFacts() {
  factIndexToEdit.value = -1;
  await tryChange("fact source", "saved", () => sourceStore.saveSource($api));
}

async function addFromAbility(ability) {
  const abilityFacts = getAbilityFacts(ability);
  if (!abilityFacts.length) {
    toast({
      message: "Ability has no facts to add",
      position: "bottom-right",
      type: "is-warning",
      dismissible: true,
      pauseOnHover: true,
      duration: 2000,
    });
    showAbilitySelection.value = false;
    return;
  }

  abilityFacts.forEach((fact) => {
    selectedSource.value.facts.push(newFact(fact));
  });
  showAbilitySelection.value = false;
  await tryChange("fact source", "saved", () => sourceStore.saveSource($api));
}

async function addFromAdversary(abilities) {
  abilities.forEach((ability) => addFromAbility(ability));
  showAddFromAdversary.value = false;
}

const getFactOriginShort = (originType) => {
  switch (originType) {
    case "IMPORTED":
      return "IMP";
    case "SEEDED":
      return "SED";
    case "LEARNED":
      return "LRN";
    case "USER":
      return "USR";
    case "DOMAIN":
      return "DOM";
  }
};
const getFactOriginColor = (originType) => {
  switch (originType) {
    case "IMPORTED":
      return "has-background-primary-dark";
    case "SEEDED":
      return "is-warning";
    case "LEARNED":
      return "is-success";
    case "USER":
      return "is-info";
    case "DOMAIN":
      return "is-primary";
  }
};
</script>

<template lang="pug">
.buttons.m-0
    button.button(@click="addFact()")
        span.icon
            font-awesome-icon(icon="fas fa-plus")
        span Add Fact
    button.button(@click="showAbilitySelection = true")
        span.icon
            font-awesome-icon(icon="fas fa-plus")
        span Add Facts from Ability
    button.button(@click="showAddFromAdversary = true")
        span.icon
            font-awesome-icon(icon="fas fa-plus")
        span Add Facts from Adversary

.table-container
    table.table.is-striped.is-fullwidth
        colgroup(width="30%")
        colgroup(width="30%")
        colgroup(width="20%")
        colgroup(width="20%")
        thead
            tr
                th Fact Trait
                th Fact Value
                th Score
                th
        tbody
            tr(v-for="(fact, index) of selectedSource.facts")
                td 
                    input.input(v-if="factIndexToEdit === index" v-model="fact.trait" placeholder="Fact trait")
                    div.is-flex.is-flex-direction-row(v-else)
                      span {{ fact.trait || "---" }}
                      #fact-source-icon.tag.ml-2(v-if="fact.origin_type" :class="getFactOriginColor(fact.origin_type)" v-tooltip="`Origin: ${fact.origin_type.toLowerCase()}`") {{ getFactOriginShort(fact.origin_type) }}
                td 
                    input.input(v-if="factIndexToEdit === index" :value="fact.value" @input="setValue(fact, $event.target.value)" placeholder="Fact value")
                    span(v-else) {{ fact.value || "---" }}
                td 
                    input.input(v-if="factIndexToEdit === index" :value="fact.score" @input="setScore(fact, $event.target.value)" placeholder="Fact score")
                    span(v-else) {{ fact.score }}
                td
                    .buttons
                        button.button.is-primary(
                                v-if="factIndexToEdit === index" @click="saveFacts()")
                            span.icon
                                font-awesome-icon(icon="fa-save")
                        button.button(v-else @click="editFact(index)")
                            span.icon
                                font-awesome-icon(icon="fa-pencil-alt")
                        button.button.is-danger.is-outlined(@click="removeFact(index)")
                            span.icon
                                font-awesome-icon(icon="fa-trash")

//- Modals
AbilitySelection(:active="showAbilitySelection" @select="addFromAbility" @close="showAbilitySelection = false" :canCreate="false")
AddAbilitiesFromAdversaryModal(:active="showAddFromAdversary" @select="addFromAdversary" @close="showAddFromAdversary = false")

</template>

<style scoped>
/* A name and a value beside each other, the score and two buttons. In a narrow window they share what the menu leaves. */
td {
  max-width: min(21rem, calc((100vw - 260px) * 0.35));
}
#fact-source-icon {
  font-size: 0.95em;
}
</style>
