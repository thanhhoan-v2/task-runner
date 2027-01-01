export class UserError extends Error {}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
