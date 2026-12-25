import { defineStore } from "pinia";
import { serverList } from "@/utils/serverList";

const sources = serverList("sources", ({ id }) => id);
// Counts the saves. By id: the latest save of the source that the server has made
let count = 0;
const latest = {};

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
            // The chosen source as the server has got or sent it last
            savedSource: "",
            // By id: sources with changes that were not saved when the user chose another one
            drafts: {},
            // Why the list could not be read, if so
            sourcesError: null,
        };
    },
    getters: {
        hasUnsavedChanges: ({ selectedSource, savedSource }) => JSON.stringify(selectedSource) !== savedSource,
    },
    actions: {
        selectSource(source) {
            const { id } = this.selectedSource;
            if (id && id !== source.id && this.hasUnsavedChanges) this.drafts[id] = { source: this.selectedSource, saved: this.savedSource };
            const draft = this.drafts[source.id];
            delete this.drafts[source.id];
            this.savedSource = draft?.saved ?? JSON.stringify(source);
            this.selectedSource = draft?.source ?? JSON.parse(this.savedSource);
        },
        // After the list was read again: a source without changes of this user follows it, so that saving it later does not undo
        // what somebody else has saved. A changed one stays as it is.
        followList() {
            const { id } = this.selectedSource;
            if (!id || this.hasUnsavedChanges) return;
            const source = this.sources.find((known) => known.id === id);
            if (!source) this.selectedSource = {};
            else if (JSON.stringify(source) !== this.savedSource) this.selectSource(source);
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
            try {
                const { id } = this.selectedSource;
                holdBackEmptyFacts(this.selectedSource);
                const own = (count += 1);
                const sent = JSON.stringify(this.selectedSource);
                const response = await $api.put(`/api/v2/sources/${id}`, this.selectedSource);
                // The answers can come in another order than the saves. An older one says nothing about the page any more
                if (own < latest[id]) return;
                latest[id] = own;
                sources.keep(this, response.data);
                // The user may have opened another source in the meantime. When this one has no later changes, the list has it all
                if (this.selectedSource.id !== id) {
                    if (JSON.stringify(this.drafts[id]?.source) === sent) delete this.drafts[id];
                    return;
                }
                // Without changes the page may show a newer state from the list already
                if (this.hasUnsavedChanges) this.savedSource = sent;
                // Somebody has gone on writing
                if (this.hasUnsavedChanges) return;
                // The page shows what the server has added, such as the score of a new fact. The object stays, and with it an open row
                Object.assign(this.selectedSource, JSON.parse(JSON.stringify(response.data)));
                this.savedSource = JSON.stringify(this.selectedSource);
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
            
            try {
                const response = await $api.post("/api/v2/sources", src);
                const newSource = response.data;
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
                this.selectedSource = {};
                sources.drop(this, id);
                await this.getSources($api);
            } catch(error) {
                console.error("Error removing sources", error);
                throw error;
            }
        }
    },
});
