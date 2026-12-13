// Routing providers and local/custom servers can legitimately host many families.
export function expectedProvider(provider: string, model: string) {
  if (
    !["openai", "anthropic", "deepseek", "gemini", "xai", "mistral"].includes(
      provider,
    )
  )
    return;
  const id = model.trim().toLowerCase();
  const families: Record<string, string> = {
    "deepseek-": "deepseek",
    "claude-": "anthropic",
    "gpt-": "openai",
    "gemini-": "gemini",
    "grok-": "xai",
    "mistral-": "mistral",
  };
  const match = Object.entries(families).find(([prefix]) =>
    id.startsWith(prefix),
  )?.[1];
  return match !== provider ? match : undefined;
}
