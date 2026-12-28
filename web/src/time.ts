export function countdown(seconds: number) {
  const n = Math.max(0, Math.ceil(seconds))
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
}
export function remaining(deadline: string, server: string, elapsed: number) {
  return Math.max(0, Math.ceil((Date.parse(deadline) - Date.parse(server) - elapsed) / 1000))
}
