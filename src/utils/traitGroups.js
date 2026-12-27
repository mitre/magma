import { computed, ref } from "vue";

// Groups the facts or rules of a source by trait, and tracks the one being edited.
// The groups hold the original objects, not copies, so edits end up in the source.
export function useTraitGroups(getItems) {
  const itemToEdit = ref(null);
  const traitBeforeEdit = ref("");

  const groups = computed(() => {
    const itemsByTrait = new Map();
    (getItems() || []).forEach((item) => {
      // Keep the edited row in its group until editing ends, so that it does not
      // move or lose focus while its trait is being typed.
      const trait =
        item === itemToEdit.value ? traitBeforeEdit.value : item.trait;
      if (!itemsByTrait.has(trait)) itemsByTrait.set(trait, []);
      itemsByTrait.get(trait).push(item);
    });
    return [...itemsByTrait].map(([trait, items]) => ({ trait, items }));
  });

  function startEditing(item) {
    traitBeforeEdit.value = item.trait;
    itemToEdit.value = item;
  }

  function stopEditing() {
    itemToEdit.value = null;
  }

  return { groups, itemToEdit, startEditing, stopEditing };
}
