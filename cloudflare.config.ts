import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "kyc-parity-report",
		compatibilityDate: "2026-12-03",
		entrypoint,
		assets: {
			htmlHandling: "auto-trailing-slash",
			notFoundHandling: "single-page-application",
		},
		env: {
			ASSETS: bindings.assets(),
		},
	},
});
