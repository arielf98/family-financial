import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig(({mode})=>{
 const target=mode==='test'?'http://127.0.0.1:18787':'http://127.0.0.1:8787'
 const headers={'Content-Security-Policy':"default-src 'self'; connect-src "+target+"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'",'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Permissions-Policy':'camera=(), microphone=(), geolocation=()'}
 return {plugins:[react(),tailwind()],preview:{headers},build:{sourcemap:false},define:{__API__:JSON.stringify(target)}}
})
