const LOCAL_AI_PROMPT_STORAGE_KEY = 'sintetize:local-ai-prompt-md:v1';

export function loadLocalAiPromptMd(): string {
  try {
    return window.localStorage.getItem(LOCAL_AI_PROMPT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveLocalAiPromptMd(markdown: string): void {
  try {
    const trimmed = markdown.trim();
    if (!trimmed) {
      window.localStorage.removeItem(LOCAL_AI_PROMPT_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(LOCAL_AI_PROMPT_STORAGE_KEY, markdown);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
