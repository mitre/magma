import { defineStore } from "pinia";
import { serverList } from "@/utils/serverList";

const sources = serverList("sources", ({ id }) => id);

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
            // The chosen source as the server has it, without the saves that are on their way
            savedSource: "",
            // By id: sources with changes that were not saved when the user chose another one
            drafts: {},
            // By id, only while saves are on their way: these saves (`waiting`), the oldest first, the source as the server has
            // it without them (`saved`), and the last answer (`data`)
            saves: {},
            // Why the list could not be read, if so
            sourcesError: null,
        };
    },
    getters: {
        // Also while a save is on its way
        hasUnsavedChanges: ({ selectedSource, savedSource, saves }) => Boolean(saves[selectedSource.id]) || JSON.stringify(selectedSource) !== savedSource,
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
            const { id } = this.selectedSource;
            holdBackEmptyFacts(this.selectedSource);
            const save = { saved: JSON.stringify(this.selectedSource) };
            const saves = (this.saves[id] ??= { waiting: [], saved: this.savedSource });
            saves.waiting.push(save);
            try {
                const { data } = await $api.put(`/api/v2/sources/${id}`, this.selectedSource);
                // The answers can come in another order than the saves. After the answer to a later save, an older one says nothing
                if (!saves.waiting.includes(save)) return;
                saves.waiting.splice(0, saves.waiting.indexOf(save) + 1);
                Object.assign(saves, save, { data });
                sources.keep(this, data);
                this.finishSaves(id, saves);
            } catch(error) {
                console.error("Error saving sources", error);
                if (saves.waiting.includes(save)) {
                    saves.waiting.splice(saves.waiting.indexOf(save), 1);
                    this.finishSaves(id, saves);
                }
                throw error;
            }
        },
        // After the last answer: what differs from the source as the server has it is not saved. That can be an older text, too,
        // which somebody has put back while the answers were on their way
        finishSaves(id, { waiting, saved, data }) {
            if (waiting.length) return;
            delete this.saves[id];
            // The user may have opened another source in the meantime. When this one has no later changes, the list has it all
            if (this.selectedSource.id !== id) {
                const draft = this.drafts[id];
                if (JSON.stringify(draft?.source) === saved) delete this.drafts[id];
                else if (draft) draft.saved = saved;
                return;
            }
            this.savedSource = saved;
            // Somebody has gone on writing
            if (this.hasUnsavedChanges) return;
            if (data) {
                // The page shows what the server has added, such as the score of a new fact. The object stays, and with it an open row
                Object.assign(this.selectedSource, JSON.parse(JSON.stringify(data)));
                this.savedSource = JSON.stringify(this.selectedSource);
            } else if (this.sources.some((known) => known.id === id)) {
                // Nothing was saved. The list may have been read again since then
                this.followList();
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
