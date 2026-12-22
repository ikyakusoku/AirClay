import {defineConfig} from '@playwright/test'
const baseURL=process.env.AIRCLAY_URL||'http://127.0.0.1:4198/'
export default defineConfig({
  testDir:'tests',testMatch:'*.spec.mjs',timeout:45000,workers:1,
  use:{baseURL,channel:process.env.BROWSER||'chrome',viewport:{width:1366,height:768},
    headless:true,launchOptions:{args:['--enable-unsafe-swiftshader']},screenshot:'only-on-failure'},
  globalSetup:process.env.AIRCLAY_URL?undefined:'./tests/server.mjs'
})
