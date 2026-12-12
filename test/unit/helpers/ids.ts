/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Inkdex */

// The app rejects any id outside these characters, in every form row and item, and the test
// runner never checks it: walk a form and list each id the device would refuse.
export const SAFE_ID = /^[a-zA-Z0-9._\-@()[\]%?#+=/&:]+$/;

interface Node {
  id?: unknown;
  items?: unknown;
  options?: unknown;
  value?: unknown;
  form?: { getSections(): unknown[] };
}

const ids = (list: unknown): unknown[] =>
  Array.isArray(list) ? list.map((item) => (item as Node | undefined)?.id) : [];

export const unsafeIds = (sections: unknown[], seen = new Set<object>(), path = ""): string[] =>
  sections.flatMap((entry) => {
    const section = entry as Node;
    const here = `${path}/${String(section.id)}`;
    const own = [section.id, ...ids(section.items)];
    return [
      ...own
        .filter((id) => typeof id !== "string" || !SAFE_ID.test(id))
        .map((id) => `${here}: ${String(id)}`),
      ...(Array.isArray(section.items) ? section.items : []).flatMap((child) => {
        const row = child as Node;
        const where = `${here}/${String(row.id)}`;
        // A selection is ids, a menu's value is one, a tri-state's keys are ids.
        const values = Array.isArray(row.value)
          ? row.value
          : typeof row.value === "string" && Array.isArray(row.items)
            ? [row.value]
            : row.value && typeof row.value === "object"
              ? Object.keys(row.value)
              : [];
        const listed = [...ids(row.items), ...ids(row.options), ...values].filter(
          (id) => typeof id === "string" && !SAFE_ID.test(id),
        );
        const nested =
          row.form && !seen.has(row.form)
            ? (seen.add(row.form), unsafeIds(row.form.getSections(), seen, where))
            : [];
        return [...listed.map((id) => `${where}: ${String(id)}`), ...nested];
      }),
    ];
  });
