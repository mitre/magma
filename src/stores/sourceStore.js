import { defineStore } from "pinia";
import { serverList } from "@/utils/serverList";
import { noWork, unsavedWork } from "@/utils/unsavedWork";

const sources = serverList("sources", ({ id }) => id);
const work = unsavedWork({
    fields: ["selectedSource"],
    idOf: ({ selectedSource }) => selectedSource.id,
    textOf: ({ selectedSource }) => JSON.stringify(selectedSource),
    settle(store, data) {
        if (data) {
            // The page shows what the server has added, such as the score of a new fact. The object stays, and with it an open row
            Object.assign(store.selectedSource, JSON.parse(JSON.stringify(data)));
            store.savedText = JSON.stringify(store.selectedSource);
        } else if (store.sources.some(({ id }) => id === store.selectedSource.id)) {
            // Nothing was saved. The list may have been read again since then
            store.followList();
        }
    },
});

// Without a value a fact would put nothing into a command. Until it has one it gets score 0, and the server does not use it
function holdBackEmptyFacts({ facts }) {
    facts?.filter(({ value }) => !value).forEach((fact) => (fact.score ??= 0));
}

export const useSourceStore = defineStore("sourceStore", {
    state: () => {
        return {
            sources: [],
            // A copy, so that the list keeps what is on the server
            selectedSource: "",
            ...noWork(),
            // Why the list could not be read, if so
            sourcesError: null,
        };
    },
    getters: {
        hasUnsavedChanges: work.isChanged,
    },
    actions: {
        selectSource(source) {
            if (work.reopen(this, source.id)) return;
            this.savedText = JSON.stringify(source);
            this.selectedSource = JSON.parse(this.savedText);
        },
        // After the list was read again: a source without changes of this user follows it, so that saving it later does not undo
        // what somebody else has saved. A changed one stays as it is.
        followList() {
            const { id } = this.selectedSource;
            if (!id || this.hasUnsavedChanges) return;
            const source = this.sources.find((known) => known.id === id);
            if (!source) this.selectedSource = {};
            else if (JSON.stringify(source) !== this.savedText) this.selectSource(source);
        },
        async getSources($api) {
            try {
                await sources.read(this, () => $api.get("/api/v2/sources"));
                this.sourcesError = null;
            } catch(error) {
                console.error("Error getting sources", error);
                this.sourcesError = error;
            }
        },
        async saveSource($api) {
            holdBackEmptyFacts(this.selectedSource);
            try {
                await work.save(this, () => $api.put(`/api/v2/sources/${this.selectedSource.id}`, this.selectedSource), (data) => sources.keep(this, data));
            } catch(error) {
                console.error("Error saving sources", error);
                throw error;
            }
        },
        async createSource($api, duplicate) {
            let src = { name: "New Source" };
            if (duplicate) {
                src = {
                    ...JSON.parse(JSON.stringify(this.selectedSource)),
                    name: `${this.selectedSource.name} (copy)`,
                    id: ''
                }
                holdBackEmptyFacts(src);
            }
            
            const forgetOld = work.startNew(this);
            try {
                const response = await $api.post("/api/v2/sources", src);
                const newSource = response.data;
                forgetOld(newSource.id);
                sources.keep(this, newSource);
                return newSource;
            } catch(error) {
                console.error("Error creating sources", error);
                throw error;
            }
        },
        async deleteSource($api) {
            try {
                const { id } = this.selectedSource;
                await $api.delete(`/api/v2/sources/${id}`);
                work.forget(this, id);
                // The user may have opened another source in the meantime
                if (this.selectedSource.id === id) this.selectedSource = {};
                sources.drop(this, id);
                await this.getSources($api);
            } catch(error) {
                console.error("Error removing sources", error);
                throw error;
            }
        }
    },
});
