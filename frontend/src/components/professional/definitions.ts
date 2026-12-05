export type Field = {
  key: string
  label: string
  type?: string
  optional?: boolean
  options?: [string, string][]
}
export type Definition = {
  kind: string
  title: string
  finance?: boolean
  fields: Field[]
}
const modules = import.meta.glob<{ default: Definition }>('./*.config.ts', { eager: true })
export const definitions: Definition[] = Object.values(modules).map((module) => module.default)
