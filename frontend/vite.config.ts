import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `base` lets the app be served from a sub-path such as GitHub Pages (/DEX-project/app/)
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE ?? "/",
});
