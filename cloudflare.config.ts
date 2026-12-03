import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "kyc-parity-report",
		compatibilityDate: "2026-12-03",
		assets: {
			htmlHandling: "auto-trailing-slash",
			notFoundHandling: "404-page",
		},
		env: {
			ASSETS: bindings.assets(),
		},
	},
});
