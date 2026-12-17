"use client";

import { useEffect, type RefObject } from "react";

/** A saved copy of a form's fields: name -> values. */
export type Draft = Record<string, string[]>;

const DRAFT_DAYS = 30;
const SKIP = /^(locale|projectSlug)$/;
/** Fields every form sends even when untouched: they alone do not make a draft worth keeping. */
const BOILERPLATE = /^(rows|state_\d+|needs_department|department_\d+)$/;

export function readDraft(key: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { at: number; entries: [string, string[]][] };
    if (Date.now() - saved.at > DRAFT_DAYS * 86_400_000) {
      window.localStorage.removeItem(key);
      return null;
    }
    return Object.fromEntries(saved.entries);
  } catch {
    return null;
  }
}

export function clearDraft(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // nothing to clear
  }
}

/**
 * Keeps what the person has typed so a refresh or a closed tab does not lose it. Every 1.5 s the form's fields are
 * compared with the last save and written only when they changed. Stored on this device only, cleared once sent.
 */
export function useFormDraft(key: string, formRef: RefObject<HTMLFormElement | null>, active: boolean) {
  useEffect(() => {
    if (!active) return;
    let last = "";
    const timer = window.setInterval(() => {
      const form = formRef.current;
      if (!form) return;
      const fields: Draft = {};
      new FormData(form).forEach((value, name) => {
        if (typeof value === "string" && value !== "" && !SKIP.test(name)) (fields[name] ??= []).push(value);
      });
      const json = JSON.stringify(fields);
      if (json === last) return;
      last = json;
      try {
        if (Object.keys(fields).every((n) => BOILERPLATE.test(n))) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, JSON.stringify({ at: Date.now(), entries: Object.entries(fields) }));
      } catch {
        // Storage full or blocked: typing still works, it just is not kept.
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [key, formRef, active]);
}
