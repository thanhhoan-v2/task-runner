export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function listIn(answer: unknown, key: string): unknown[] {
  const list = isRecord(answer) ? answer[key] : undefined
  if (!Array.isArray(list)) throw new Error('The agent gave no usable answer')
  return list
}
