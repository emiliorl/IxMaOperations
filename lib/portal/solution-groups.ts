/**
 * Problems whose plans point at the same solution (they refer to one another, or to "the same sheet",
 * "the same suite", "case 1"...). In the check-in they appear as one card: the person talks about the
 * solution once, and can add a number or a comment for any problem it covers.
 *
 * Only problems of the SAME department are ever grouped: a solution shared by two departments is asked
 * about separately in each, because each team uses it differently. `codes` may list problems from several
 * departments; `layoutEntries` splits them by department.
 */
export interface SolutionGroup {
  id: string;
  /** Name of the shared solution (the plan's language). */
  title: string;
  codes: string[];
}

export const SOLUTION_GROUPS: SolutionGroup[] = [
  { id: "arq-calculator", title: "Calculadora de arquitectura: mezcla de apartamentos, sótanos y parqueos", codes: ["ARQ-1", "ARQ-2"] },
  { id: "specs-sheet", title: "Hoja maestra de especificaciones y su sincronización con Revit", codes: ["BIM-1", "BIM-2", "INT-4"] },
  { id: "common-code", title: "Código de rubro común entre Revit, presupuesto y órdenes de compra", codes: ["BIM-6", "CON-2", "CON-3"] },
  { id: "image-flow", title: "Flujo de imagen fiel al modelo 3D", codes: ["DW-4", "INT-1", "ARQ-4"] },
  { id: "brand-assistant", title: "Asistente con el manifiesto de marca y ejemplos por cliente", codes: ["GD-2", "GD-4"] },
  { id: "concept-assistant", title: "Asistente de concepto y storytelling", codes: ["INT-2", "INT-3"] },
  { id: "meeting-minutes", title: "Actas de reunión con el glosario guatemalteco", codes: ["GP-1", "GP-2", "GP-4"] },
  { id: "signal-agent", title: "Agente de IA que vigila señales y alerta al equipo", codes: ["VE-2", "VE-3"] },
  { id: "sat-aspel", title: "Automatización contable: SAT a Aspel, tipo de cambio, tabla de entidades y cuenta empresarial", codes: ["CT-1", "CT-2", "CT-3", "CT-4"] },
];

export const groupForCode = (code: string | null | undefined): SolutionGroup | undefined => {
  const c = (code ?? "").trim().toUpperCase();
  return SOLUTION_GROUPS.find((g) => g.codes.includes(c));
};

export const groupById = (id: string): SolutionGroup | undefined => SOLUTION_GROUPS.find((g) => g.id === id);

export type SheetEntry<T> =
  | { type: "single"; key: string; item: T }
  | { type: "group"; key: string; group: SolutionGroup; items: T[]; departmentId: string | null };

/** The name of a group card's fields: the group plus the department it is asked in (a group never crosses departments). */
export const groupScope = (groupId: string, departmentId: string | null): string => `${groupId}~${departmentId ?? "all"}`;

/** Reads a scope back into its group and department ("all" = project-wide, no department). */
export function parseGroupScope(scope: string): { group: SolutionGroup; departmentId: string | null } | null {
  const [id, dept, ...rest] = scope.split("~");
  const group = groupById(id ?? "");
  if (!group || !dept || rest.length > 0) return null;
  return { group, departmentId: dept === "all" ? null : dept };
}

/**
 * Lays out the cards: a group appears once per department, at the place of its first problem in the list,
 * with the problems of that department the person can see. A group with only one visible problem in a
 * department is just that problem.
 */
export function layoutEntries<T extends { id: string; code: string | null; departmentId: string | null }>(items: T[]): SheetEntry<T>[] {
  const out: SheetEntry<T>[] = [];
  const done = new Set<string>();
  for (const item of items) {
    const g = groupForCode(item.code);
    if (!g) {
      out.push({ type: "single", key: item.id, item });
      continue;
    }
    const scope = groupScope(g.id, item.departmentId);
    if (done.has(scope)) continue;
    done.add(scope);
    const members = items.filter((i) => groupForCode(i.code)?.id === g.id && i.departmentId === item.departmentId);
    out.push(members.length > 1 ? { type: "group", key: scope, group: g, items: members, departmentId: item.departmentId } : { type: "single", key: item.id, item });
  }
  return out;
}
