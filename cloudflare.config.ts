import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "kyc-parity-report",
		compatibilityDate: "2026-12-03",
		assets: {
			htmlHandling: "auto-trailing-slash",
			notFoundHandling: "single-page-application",
		},
		env: {
			ASSETS: bindings.assets(),
		},
	},
});
