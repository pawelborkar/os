/// <reference types="@sveltejs/kit" />

interface ImportMetaEnv {
	readonly VITE_GITHUB_CLIENT_ID?: string;
	readonly VITE_GITHUB_OAUTH_ENDPOINT?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
