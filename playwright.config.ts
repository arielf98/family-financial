import {defineConfig} from '@playwright/test'
export default defineConfig({
 testDir:'tests',testMatch:'**/*.spec.ts',workers:1,timeout:45000,
 use:{baseURL:'http://localhost:5173',launchOptions:{executablePath:process.env.MSF_CHROMIUM}},
 webServer:{command:'pnpm --filter @msf/web exec vite preview --outDir dist-test --mode test --host localhost --port 5173 --strictPort',url:'http://localhost:5173',reuseExistingServer:false}
})
