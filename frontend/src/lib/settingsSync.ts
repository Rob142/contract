/**
 * 사용자의 default_llm_mode가 백엔드 사이드이펙트(예: add_llm_model)로 바뀌었을 때
 * SettingsPage의 saved 상태와 미수정 form 상태를 동기화한다.
 */
export function syncDefaultLlmMode<T extends { default_llm_mode: M }, M>(
  prevUserMode: M,
  nextUserMode: M,
  saved: T,
  form: T,
): { saved: T; form: T } {
  if (prevUserMode === nextUserMode) return { saved, form }
  const nextSaved = { ...saved, default_llm_mode: nextUserMode }
  const nextForm = form.default_llm_mode === prevUserMode ? { ...form, default_llm_mode: nextUserMode } : form
  return { saved: nextSaved, form: nextForm }
}
