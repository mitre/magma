<script setup>
import { ref, inject } from "vue";
import { storeToRefs } from "pinia";
import { toast } from "bulma-toast";

import AbilitySelection from "@/components/abilities/AbilitySelection.vue";
import AddAbilitiesFromAdversaryModal from "@/components/adversaries/AddAbilitiesFromAdversaryModal.vue";
import { useSourceStore } from "@/stores/sourceStore.js";
import { getAbilityFacts } from "@/utils/abilityUtil.js";
import { useTraitGroups } from "@/utils/traitGroups.js";

const $api = inject("$api");

const sourceStore = useSourceStore();
const { selectedSource } = storeToRefs(sourceStore);

const {
  groups: factGroups,
  itemToEdit: factToEdit,
  startEditing,
  stopEditing,
} = useTraitGroups(() => selectedSource.value.facts);

let showAbilitySelection = ref(false);
let showAddFromAdversary = ref(false);

function addFact(trait = "") {
  const fact = { trait, value: "", score: 0 };
  selectedSource.value.facts.push(fact);
  startEditing(fact);
}

function removeFact(fact) {
  const facts = selectedSource.value.facts;
  facts.splice(facts.indexOf(fact), 1);
  saveFacts();
}

async function saveFacts() {
  stopEditing();
  await sourceStore.saveSource($api);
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
    selectedSource.value.facts.push({
      trait: fact,
      value: "",
      score: 0,
    });
  });
  showAbilitySelection.value = false;
  await sourceStore.saveSource($api);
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

table.table.is-striped.is-fullwidth
    colgroup(width="30%")
    colgroup(width="30%")
    colgroup(width="20%")
    colgroup(width="20%")
    thead
        tr
            th(style="min-width: 10rem") Fact Trait
            th Fact Value
            th Score
            th
    tbody(v-for="group of factGroups" :key="group.trait")
        tr
            th(colspan="3" scope="rowgroup") {{ group.trait || "---" }}
            td
                button.button.is-small(v-if="group.trait" @click="addFact(group.trait)")
                    span.icon
                        font-awesome-icon(icon="fas fa-plus")
                    span Add Value
        tr(v-for="fact of group.items")
            td 
                input.input(v-if="factToEdit === fact" v-model="fact.trait" placeholder="Fact trait")
                #fact-source-icon.tag(v-else-if="fact.origin_type" :class="getFactOriginColor(fact.origin_type)" v-tooltip="`Origin: ${fact.origin_type.toLowerCase()}`") {{ getFactOriginShort(fact.origin_type) }}
            td 
                input.input(v-if="factToEdit === fact" v-model="fact.value" placeholder="Fact value")
                span(v-else) {{ fact.value || "---" }}
            td 
                input.input(v-if="factToEdit === fact" v-model="fact.score" placeholder="Fact score")
                span(v-else) {{ fact.score }}
            td
                .buttons
                    button.button.is-primary(
                            v-if="factToEdit === fact" @click="saveFacts()")
                        span.icon
                            font-awesome-icon(icon="fa-save")
                    button.button(v-else @click="startEditing(fact)")
                        span.icon
                            font-awesome-icon(icon="fa-pencil-alt")
                    button.button.is-danger.is-outlined(@click="removeFact(fact)")
                        span.icon
                            font-awesome-icon(icon="fa-trash")

//- Modals
AbilitySelection(:active="showAbilitySelection" @select="addFromAbility" @close="showAbilitySelection = false" :canCreate="false")
AddAbilitiesFromAdversaryModal(:active="showAddFromAdversary" @select="addFromAdversary" @close="showAddFromAdversary = false")

</template>

<style scoped>
#fact-source-icon {
  font-size: 0.95em;
}
</style>
