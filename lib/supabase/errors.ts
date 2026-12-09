export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error
    && typeof error.message === 'string' && error.message.trim()) {
    return error.message
  }
  return fallback
}

export function isMissingDatabaseObject(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = 'code' in error && typeof error.code === 'string' ? error.code : ''
  const message = 'message' in error && typeof error.message === 'string' ? error.message : ''
  return ['42P01', '42703', 'PGRST202', 'PGRST204', 'PGRST205'].includes(code)
    || /schema cache.*(function|table|column)|relation .* does not exist|column .* does not exist/i.test(message)
}
