/**
 * How each problem was delivered decides what the check-in asks about it, and which tools can be ticked
 * as "worked" or "did not work". The delivery label comes from the plan ("Prompts", "Recomendación",
 * "Configuración"...); the tool names are the ones the plan itself recommends.
 */
export type ToolKind = "prompts" | "tools" | "custom";

/**
 * "prompts": a prompt, assistant or template the team runs in an AI chat.
 * "custom": something we built or configured for them (an automation, a sheet, a script) that is being tested.
 * "tools": a recommendation of existing tools to try (the rest: Recomendación, Herramienta primero, proof of concept).
 */
export function toolKind(delivery: string | null | undefined): ToolKind {
  const d = (delivery ?? "").toLowerCase();
  if (d.includes("prompt")) return "prompts";
  if (d.includes("configur")) return "custom";
  return "tools";
}

/** Where a prompt or assistant was run. */
export const ASSISTANTS = ["ChatGPT", "Claude", "Gemini", "Otro"] as const;

/** The tools each recommendation-type problem suggests, by problem code. */
export const RECOMMENDED_TOOLS: Record<string, string[]> = {
  "ARQ-1": ["Herramientas de cálculo actuales", "Prototipo simple"],
  "ARQ-4": ["Veras", "LookX AI", "MyArchitectAI", "ComfyUI / Krea Nodes"],
  "BIM-1": ["Hoja maestra compartida", "Canva vinculado a la hoja"],
  "BIM-3": ["Prompt con ChatGPT, Claude o Gemini", "BlueprintQA MCP"],
  "BIM-4": ["Complemento de ubicación de anotaciones", "Familias de etiquetas estándar"],
  "BIM-6": ["Código de rubro común", "Plantilla WBS del cliente"],
  "COM-1": ["Agente de IA que vigila foros y listados"],
  "COM-2": ["Regla centinela en Meta Ads", "Guía paso a paso con capturas"],
  "CT-4": ["Cuenta empresarial con retención de datos desactivada", "Política de qué se puede subir"],
  "DW-4": ["Veras", "LookX AI", "Krea AI", "Magnific AI", "ComfyUI", "Photoshop / Firefly", "Midjourney optimizado"],
  "DW-5": ["Kling", "Runway", "Midjourney", "Photoshop / Firefly", "Hoja de referencia del personaje"],
  "GD-1": ["Cuentas individuales con administración central"],
  "GP-2": ["Read AI", "Google Workspace (Meet / Gemini)", "Otter.ai"],
  "GP-3": ["Agenda de citas de Google Calendar"],
  "GP-5": ["Plantilla corregida"],
  "INT-1": ["Edición por región con las herramientas actuales", "Veras", "LookX AI", "Krea AI", "Magnific AI", "Photoshop / Firefly", "Midjourney"],
  "INT-4": ["Hoja maestra sincronizada con Revit"],
  "RH-5": ["Extracción de datos al tablero de talento"],
  "VE-2": ["Agente de IA que vigila señales de mudanza"],
  "VE-3": ["Tabla de familias de desarrolladoras"],
};

/** The tools this problem lets people tick: the assistants for prompts, the recommended ones for tool suggestions, none for custom builds. */
export function toolOptions(code: string | null | undefined, delivery: string | null | undefined): string[] {
  const kind = toolKind(delivery);
  if (kind === "prompts") return [...ASSISTANTS];
  if (kind === "custom") return [];
  return RECOMMENDED_TOOLS[(code ?? "").trim().toUpperCase()] ?? [];
}
