import { defineStore } from "pinia";
import { describeError, showError } from "@/utils/errorUtil";
import router from "../router";

// Loads the page anew instead of changing it with the router. All stores start empty then, so that nothing is left for the
// next user. It takes the place of the page before, which "Back" would show again with everything on it.
// router.js takes care of older pages.
// An address may begin with two slashes. With the server in front it still means a page of this server.
const loadPage = (address) => window.location.replace(window.location.origin + router.resolve(address).href);

// The server answers this only for somebody who is signed in. Anybody else gets a 401.
const checkSession = ($api) => $api.head("/api/v2/config/main");

const PROBLEMS = {
  401: "Incorrect username or password",
  403: "The server refused this login",
  // Too many others are signing in, or a login handler has failed
  503: "The server cannot check this now. Try again in a moment.",
};

export const useAuthStore = defineStore({
  id: "auth",
  state: () => ({
    isUserAuthenticated: false,
    returnUrl: null,
    group: "",
    version: "",
  }),
  actions: {
    async login(username, password, $api) {
      try {
        const fd = new FormData();
        fd.append("username", username.value);
        fd.append("password", password.value);
        await $api.post("/enter", fd);
        // A wrong password gets the same answer as a right one
        await checkSession($api);

        // Somebody else may have used this page until the session ended by itself
        loadPage(this.returnUrl || "/");
      } catch (error) {
        const status = error.response?.status;
        if (status === 401) password.value = "";
        else console.log(error);
        throw PROBLEMS[status] ?? "The server encountered an error";
      }
    },
    async getAuthStatus($api) {
      try {
        await checkSession($api);
        return true;
      } catch (error) {
        return false;
      }
    },
    async getGroup($api) {
      try {
        const response = await $api.get("/api/v2/health");
        this.group = response.data.access;
        this.version = response.data.version;
        return response.data.access;
      } catch (error) {
        console.log(error);
        showError(`The state of the server could not be read. ${describeError(error)}`);
      }
    },
    async logout($api) {
      try {
        await $api.post("/logout");
        loadPage("/login");
      } catch (error) {
        console.log(error);
        throw error;
      }
    },
  },
});
