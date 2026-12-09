const appOrigin = "https://tips-word-retest.vercel.app"
const taskIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function independentRetestDestination(taskId) {
  if (typeof taskId !== "string" || !taskIdPattern.test(taskId)) return appOrigin + "/"
  const url = new URL("/detail", appOrigin)
  url.searchParams.set("id", taskId.toLowerCase())
  return url.href
}
