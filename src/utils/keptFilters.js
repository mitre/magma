import { useFilterStore } from "@/stores/filterStore";

/*
 * What somebody has typed or chosen to shorten a list. It is still there after a visit to another page, until the page is
 * loaded anew, as at each login.
 *   name   of the page or window
 *   empty  the fields without a filter
 */
export function useFilters(name, empty) {
  const store = useFilterStore();
  store.filters[name] ??= empty;
  return store.filters[name];
}
