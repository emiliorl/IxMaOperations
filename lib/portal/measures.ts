/**
 * The measurable side of each problem: what the client's diagnosis recorded as the starting point and the
 * target, so a check-in can say "you told us X, we aimed for Y, you report Z".
 *
 * Keyed by the problem's portal code (CT-1, BIM-1, DW-4...). `ref` is the Problem ID in the diagnosis
 * document (P-01...), so a result can be traced back to the Solution Proposal and the Final Impact Report.
 * Text is in Spanish because the team and the plan are. Numbers are only given where the diagnosis gave
 * them; otherwise `baseline` is null and the starting point is shown as the diagnosis words it.
 * "Reduction" targets are asked as "% reduction against the starting point", from 0 up to the target.
 */
export interface Measure {
  key: string;
  /** Problem ID in the diagnosis document, e.g. "P-01". */
  ref: string;
  /** The question asked, in the person's terms. */
  label: string;
  unit: string;
  /** "down": lower is better (days, errors). "up": higher is better (% reduced, % automated). */
  better: "up" | "down";
  baseline: number | null;
  baselineText: string;
  target: number;
  targetText: string;
}

const pct = (key: string, ref: string, label: string, target: number, baselineText: string, targetText: string): Measure => ({
  key, ref, label, unit: "%", better: "up", baseline: 0, baselineText, target, targetText,
});
const red = (key: string, ref: string, what: string, target: number, baselineText: string): Measure =>
  pct(key, ref, `¿Cuánto ha bajado ${what}, comparado con antes? (% de reducción)`, target, baselineText, `Reducción de al menos ${target}%`);
const auto = (key: string, ref: string, what: string, baselineText: string): Measure =>
  pct(key, ref, `¿Qué porcentaje ${what}? (%)`, 100, baselineText, "100%");

export const MEASURES: Record<string, Measure[]> = {
  // Contabilidad y Administración
  "CT-1": [
    red("manual_time", "P-01", "el tiempo de digitar facturas SAT en Excel y Aspel", 80, "100% manual en 3 o más hojas más Aspel"),
    { key: "typos", ref: "P-01", label: "Errores de digitación detectados en el mes", unit: "errores/mes", better: "down", baseline: null, baselineText: "Digitación línea por línea, con errores", target: 0, targetText: "0 errores" },
  ],
  "CT-2": [
    { key: "cycle_days", ref: "P-02", label: "Días que toma el ciclo mensual de retenciones SAT-1352", unit: "días", better: "down", baseline: 2.5, baselineText: "2 a 3 días completos (unas 80 retenciones)", target: 0.5, targetText: "Menos de medio día" },
  ],
  "CT-3": [
    { key: "nit_errors", ref: "P-03", label: "Registros contables en la empresa equivocada este mes", unit: "errores/mes", better: "down", baseline: null, baselineText: "Errores recurrentes de NIT entre 3 y 4 entidades", target: 0, targetText: "0 errores" },
    red("audit_time", "P-03", "el tiempo de la auditoría voucher por voucher", 60, "100% de revisión manual"),
  ],
  "CT-4": [auto("policy_use", "P-05", "de sus procesos contables con IA se hace bajo la política de datos acordada", "0% de uso de IA en procesos contables")],
  "CT-5": [
    { key: "fake_cites", ref: "P-06", label: "Artículos de ley inventados que encontró este mes", unit: "casos/mes", better: "down", baseline: null, baselineText: "Tasa alta de citas inventadas", target: 0, targetText: "0 citas inventadas" },
  ],

  // BIM
  "BIM-1": [
    { key: "retype", ref: "P-01", label: "¿Cuántas veces se digita cada especificación? (Canva, Excel, Revit)", unit: "veces", better: "down", baseline: 3, baselineText: "3 veces: Canva, Excel (MET) y Revit", target: 1, targetText: "1 sola vez" },
  ],
  "BIM-2": [
    { key: "drift", ref: "P-01", label: "Parámetros que no coinciden entre Revit y el MET en la última entrega", unit: "parámetros", better: "down", baseline: null, baselineText: "Desfase frecuente entre el modelo y el MET/WBS", target: 0, targetText: "0, siempre alineados" },
  ],
  "BIM-3": [
    red("qa_time", "P-02", "el tiempo de revisión de calidad de un juego de planos", 60, "Revisión manual hoja por hoja"),
    { key: "qa_misses", ref: "P-02", label: "Errores de cajetín o metadatos que se les pasaron en la última entrega", unit: "errores", better: "down", baseline: null, baselineText: "Fallas frecuentes al revisar a mano", target: 0, targetText: "Casi cero" },
  ],
  "BIM-4": [
    { key: "tag_hours", ref: "P-05", label: "Horas de limpieza de etiquetas y cotas por planta", unit: "horas", better: "down", baseline: null, baselineText: "Horas arrastrando etiquetas a mano", target: 0, targetText: "Menos horas, con revisión humana" },
  ],
  "BIM-5": [red("sheets_time", "P-03", "el tiempo de armar una colección de planos", 80, "Duplicado manual de vistas en 15 a 16 colecciones")],
  "BIM-6": [auto("wbs_auto", "P-04", "de las cantidades pasa del Revit al WBS sin volver a digitarse", "0%, todo copiado a mano")],

  // Construcción
  "CON-1": [
    { key: "manual_days", ref: "P-01", label: "Días hábiles que toma armar el manual de calidad y garantías", unit: "días", better: "down", baseline: 17.5, baselineText: "3 a 4 semanas por proyecto", target: 1.5, targetText: "1 a 2 días" },
  ],
  "CON-2": [auto("po_checked", "P-02", "de las órdenes de compra se valida contra el presupuesto antes de emitirse", "0%, se detecta después de comprar")],
  "CON-3": [red("po_time", "P-03", "el tiempo de preparar una orden de compra", 70, "Transcripción manual de cotizaciones")],
  "CON-4": [
    { key: "task_minutes", ref: "P-06", label: "Minutos reales de una tarea administrativa que se estimaba en 15", unit: "minutos", better: "down", baseline: 60, baselineText: "Hasta 60 minutos, sin medición", target: 15, targetText: "15 minutos, ya medido" },
  ],

  // Domus Works
  "DW-1": [
    { key: "cpl_hours", ref: "P-02", label: "Horas que pasan hasta detectar un pico de costo por lead", unit: "horas", better: "down", baseline: 60, baselineText: "48 a 72 horas", target: 1, targetText: "Menos de 1 hora" },
  ],
  "DW-2": [red("rewrite_time", "P-05", "el tiempo de reescribir el copy mensual", 30, "Reescritura manual por repetición de frases")],
  "DW-3": [
    red("gpu_hours", "P-04", "las horas rápidas de Midjourney gastadas por prueba y error", 40, "30 horas al mes agotadas con horas extra"),
    pct("folder_filing", "P-04", "¿Qué porcentaje de las generaciones queda en la carpeta del proyecto? (%)", 100, "Archivo inconsistente por proyecto", "100%"),
  ],
  "DW-4": [
    { key: "geometry", ref: "P-01", label: "De 3 renders de prueba, ¿cuántos alteraron la geometría aprobada?", unit: "de 3", better: "down", baseline: null, baselineText: "Alteraciones frecuentes de ventanas, barandas y fachadas", target: 0, targetText: "0 de 3" },
  ],
  "DW-5": [pct("persona_keep", "P-03", "¿En qué porcentaje de las tomas el personaje se mantiene igual (cara, edad, ropa)? (%)", 100, "0% de consistencia entre tomas", "Personaje consistente en 5 a 10 segundos de video")],

  "COM-1": [
    { key: "detect_hours", ref: "P-02", label: "Horas que pasan desde que sale un proyecto nuevo hasta que queda en Monday", unit: "horas", better: "down", baseline: null, baselineText: "Detección tardía, 100% manual", target: 24, targetText: "Menos de 24 horas" },
  ],

  // Interiores
  "INT-1": [red("render_rev", "P-01", "el tiempo de una revisión de render", 70, "Decenas de reintentos por edición")],
  "INT-2": [red("retries", "P-02", "la cantidad de reintentos de prompts", 50, "Chats reiniciados a mitad del proyecto")],
  "INT-3": [
    { key: "concept_weeks", ref: "P-03", label: "Semanas que toma el concepto, naming y moodboard de un proyecto", unit: "semanas", better: "down", baseline: 2.5, baselineText: "2 a 3 semanas por proyecto", target: 1, targetText: "1 semana o menos" },
  ],
  "INT-4": [
    { key: "finish_retype", ref: "P-04", label: "¿Cuántas veces se vuelve a dibujar o digitar el cuadro de acabados?", unit: "veces", better: "down", baseline: 2, baselineText: "Canva y luego Revit", target: 1, targetText: "1 sola vez" },
  ],

  // Gerencia digital (Domus Works)
  "GD-1": [
    { key: "shared", ref: "P-02", label: "Personas que comparten una misma cuenta de ChatGPT", unit: "personas", better: "down", baseline: 11, baselineText: "11 personas en 1 cuenta", target: 1, targetText: "1 persona por cuenta" },
  ],
  "GD-2": [red("copy_time", "P-01", "el tiempo de reescribir copys", 50, "Unos 85 posts al mes con frases repetidas")],
  "GD-3": [auto("skeleton_auto", "P-03", "de la matriz de contenido se arma sin copiar y pegar", "0%, todo manual en diapositivas")],
  "GD-4": [
    { key: "angles", ref: "P-04", label: "Ángulos de campaña distintos generados en el último ciclo de marca", unit: "ángulos", better: "up", baseline: 0, baselineText: "Lluvia de ideas manual, sin marco con IA", target: 5, targetText: "5 o más por ciclo" },
  ],

  // Gerencia de proyectos (Studio Domus)
  "GP-1": [red("minutes_time", "P-01", "el tiempo de dejar lista un acta", 75, "Copiar y editar a mano cada transcripción")],
  "GP-2": [pct("onsite_minutes", "P-04", "¿Qué porcentaje de las reuniones presenciales y en obra tiene acta? (%)", 100, "0% de cobertura", "100%")],
  "GP-3": [
    { key: "schedule_msgs", ref: "P-03", label: "Mensajes de ida y vuelta para agendar una reunión con un externo", unit: "mensajes", better: "down", baseline: null, baselineText: "Todo por correo y WhatsApp", target: 0, targetText: "Sin ida y vuelta" },
  ],
  "GP-4": [auto("tasks_auto", "P-02", "de los acuerdos de reunión llega a Monday sin digitarse", "0%, ingreso manual")],

  // RR.HH.
  "RH-1": [red("audit_time", "P-01", "el tiempo de auditar los marcajes", 80, "Revisión línea por línea de cada exportación")],
  "RH-2": [red("contract_time", "P-03", "el tiempo de preparar y revisar un contrato", 75, "Revisión de cada línea tras usar IA")],
  "RH-3": [auto("salary_auto", "P-05", "del Libro de Salarios se llena sin digitar", "0%, todo digitado fila por fila")],
  "RH-4": [auto("vac_digital", "P-04", "de las solicitudes de vacaciones se hace sin papel", "0%, firmas en papel")],

  // Ventas
  "VE-1": [auto("report_auto", "P-05", "del reporte semanal del embudo se arma sin copiar y pegar", "0%, copia manual a una IA de consumo")],
  "VE-2": [
    { key: "lead_months", ref: "P-02", label: "Meses de anticipación con que se enteran de una mudanza o remodelación", unit: "meses", better: "up", baseline: 0, baselineText: "Se enteran después de adjudicada la licitación", target: 6, targetText: "6 a 12 meses antes" },
  ],
  "VE-3": [
    { key: "meetings", ref: "P-01", label: "Reuniones exploratorias calificadas con desarrolladoras este mes", unit: "reuniones", better: "up", baseline: null, baselineText: "0% de detección automática de Etapa 0", target: 1, targetText: "1 a 4 al mes" },
  ],
};

export const measuresFor = (code: string | null | undefined): Measure[] => (code ? (MEASURES[code.trim().toUpperCase()] ?? []) : []);

/** How far a reported value has come from the starting point to the target: 0 = unchanged, 1 = target reached, above 1 = better than the target. Null when it cannot be told. */
export function progress(m: Measure, value: number): number | null {
  if (m.baseline === null || m.baseline === m.target) return null;
  return (value - m.baseline) / (m.target - m.baseline) + 0; // + 0 turns -0 into 0
}

/** Has the reported value reached the target? */
export const reached = (m: Measure, value: number): boolean => (m.better === "down" ? value <= m.target : value >= m.target);

/** Reads reported values back, keeping only measures that exist and finite numbers. */
export function parseReported(raw: unknown, measures: Measure[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const m of measures) {
    const v = (raw as Record<string, unknown>)[m.key];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1_000_000) out[m.key] = v;
  }
  return out;
}
