import {once} from 'node:events'
import {server} from '../scripts/serve.mjs'

// Keep the test server in this process. On Windows, Playwright's default
// shell server teardown needs permission to kill a child process tree.
export default async function setup(config) {
  const {hostname,port}=new URL(config.projects[0].use.baseURL)
  server.listen(Number(port),hostname)
  await once(server,'listening')
  return ()=>new Promise(resolve=>server.close(resolve))
}
