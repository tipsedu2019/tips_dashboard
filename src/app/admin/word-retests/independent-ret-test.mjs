const appHome = "https://tipsedu.co.kr/word-retest"
const taskIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function independentRetestDestination(taskId) {
  if (typeof taskId !== "string" || !taskIdPattern.test(taskId)) return appHome
  const url = new URL(appHome + "/detail")
  url.searchParams.set("id", taskId.toLowerCase())
  return url.href
}
