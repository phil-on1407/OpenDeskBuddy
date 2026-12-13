import { expect, it } from "vitest";
import { expectedProvider } from "./providerMatch";
it("blocks the reported OpenAI + deepseek-flash mismatch without rerouting proxy models", () => {
  expect(expectedProvider("openai", "deepseek-flash")).toBe("deepseek");
  expect(expectedProvider("deepseek", "deepseek-flash")).toBeUndefined();
  for (const id of ["remote", "ollama", "openrouter", "groq", "together"])
    expect(expectedProvider(id, "deepseek-flash")).toBeUndefined();
  expect(expectedProvider("anthropic", "gpt-4.1")).toBe("openai");
});
