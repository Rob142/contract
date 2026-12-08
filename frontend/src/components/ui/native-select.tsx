import { CustomSelect, type CustomSelectProps } from './custom-select'

export function NativeSelect({ className, triggerClassName, ...props }: CustomSelectProps) {
  return <CustomSelect triggerClassName={triggerClassName ?? className} {...props} />
}
