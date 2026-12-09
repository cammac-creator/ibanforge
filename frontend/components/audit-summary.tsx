"use client";

import { useTranslations } from "next-intl";

export interface AuditStatus {
  job: string;
  rows: number;
  tier: string;
  price: number;
  currency: string;
  lang: string;
  paid: boolean;
  paid_at: string | null;
  expires_at: string;
  summary: {
    rows: number;
    ok: number;
    warning: number;
    error: number;
    by_code: Record<string, number>;
    // `register_basis` et `rows_without_authoritative_register` sont OPTIONNELS
    // par nécessité, pas par confort : le site et l'API se déploient
    // séparément, donc la page tourne quelques minutes contre une API
    // qui ne les sert pas encore. Absents, le bloc ne s'affiche pas ; il ne
    // s'affiche jamais faux.
    countries: Array<{ code: string; rows: number; register_basis?: RegisterBasis }>;
    rows_without_authoritative_register?: number;
    columns_detected: string[];
    // Optionnels pour la même raison : une API antérieure au 09/12/2026, ou un
    // rapport gardé avant cette date, ne les sert pas. Absents, le bloc des
    // colonnes ne s'affiche pas.
    column_mapping?: ColumnMappingEntry[];
    column_notes?: ColumnNote[];
    address_checked: boolean;
    // Absents d'une API ou d'un rapport antérieurs au 09/12/2026 : le bloc ne
    // s'affiche alors pas. `sheet_audited` vaut null pour un CSV.
    sheet_audited?: string | null;
    sheets_in_file?: number;
  };
  preview: Array<{
    line: number;
    iban_masked: string;
    status: "ok" | "warning" | "error";
    findings: string[];
    bank_name: string | null;
    register_basis?: RegisterBasis;
  }>;
  download: string | null;
}

export interface ColumnMappingEntry {
  role: string;
  header: string;
  position: number;
  found_by: "header" | "content";
}

export interface ColumnNote {
  code: "role_ambiguous" | "iban_by_content";
  role: string;
  others: Array<{ position: number; header: string }>;
}

const COLUMN_ROLES = new Set(["iban", "name", "bic", "street", "building", "postal", "city", "country"]);

export type RegisterBasis = "authoritative" | "partial" | "none";

const STATUS_CLASS: Record<string, string> = {
  ok: "text-emerald-700 dark:text-emerald-400",
  warning: "text-amber-700 dark:text-amber-400",
  error: "text-red-700 dark:text-red-400",
};

export function AuditSummaryView({ status, masked, demonstration = false }: { status: AuditStatus; masked: boolean; demonstration?: boolean }) {
  const t = useTranslations("audit");
  const s = status.summary;
  const codes = Object.entries(s.by_code).sort((a, b) => b[1] - a[1]);
  // Une API antérieure au 22/09/2026 ne sert pas ces champs. Rien ne s'invente :
  // on montre le bloc seulement quand la réponse le porte.
  const mapping = s.column_mapping ?? [];
  const notes = s.column_notes ?? [];
  const missingRegister = s.rows_without_authoritative_register;
  const showRegisters =
    missingRegister !== undefined && s.countries.some((c) => c.register_basis !== undefined);
  return (
    <div className="flex flex-col gap-6 print:gap-4">
      <p className="rounded-lg border border-amber-300/60 bg-amber-50/60 dark:bg-amber-950/20 p-4 text-sm leading-relaxed">
        {t("preview.meaning", { errors: s.error, warnings: s.warning })}
      </p>
      {s.sheet_audited && (s.sheets_in_file ?? 1) > 1 ? (
        <p className="rounded-lg border p-4 text-sm leading-relaxed" data-testid="audit-sheet-note">
          {t("preview.sheetNote", { sheet: s.sheet_audited, others: (s.sheets_in_file ?? 1) - 1 })}
        </p>
      ) : null}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label={t("preview.rows")} value={s.rows} />
        <Stat label={t("status.ok")} value={s.ok} tone="ok" />
        <Stat label={t("status.warning")} value={s.warning} tone="warning" />
        <Stat label={t("status.error")} value={s.error} tone="error" />
      </div>

      {codes.length > 0 ? (
        <div className="rounded-lg border p-5 flex flex-col gap-2">
          <h3 className="font-semibold">{t("preview.byType")}</h3>
          <ul className="text-sm flex flex-col gap-1">
            {codes.map(([code, n]) => (
              <li key={code} className="flex justify-between gap-4">
                <span>{findingLabel(t, code)}</span>
                <span className="font-mono tabular-nums">{n}</span>
              </li>
            ))}
          </ul>
          {!s.address_checked ? (
            <p className="text-xs text-muted-foreground mt-2">{t("preview.noAddress")}</p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("preview.clean")}</p>
      )}

      {mapping.length > 0 ? (
        <div className="rounded-lg border p-5 flex flex-col gap-2">
          <h3 className="font-semibold">{t("preview.columns.title")}</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">{t("preview.columns.lead")}</p>
          <ul className="text-sm flex flex-col gap-1 mt-1">
            {mapping.map((m) => (
              <li key={m.role} className="flex justify-between gap-4">
                <span>{roleLabel(t, m.role)}</span>
                <span className="text-right">
                  <span className="font-medium break-all">{m.header !== "" ? m.header : t("preview.columns.empty")}</span>{" "}
                  <span className="text-muted-foreground">· {t("preview.columns.col", { position: m.position })}</span>
                </span>
              </li>
            ))}
          </ul>
          {notes.length > 0 ? (
            <ul className="text-xs text-amber-800 dark:text-amber-300 mt-2 flex flex-col gap-1 leading-relaxed">
              {notes.map((n) => (
                <li key={`${n.code}-${n.role}`}>
                  {n.code === "iban_by_content"
                    ? t("preview.columns.byContent")
                    : t("preview.columns.ambiguous", {
                        role: roleLabel(t, n.role),
                        others: n.others
                          .map((o) => t("preview.columns.other", { position: o.position, header: o.header }))
                          .join(", "),
                      })}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {showRegisters ? (
        <div className="rounded-lg border p-5 flex flex-col gap-2">
          <h3 className="font-semibold">{t("preview.registers.title")}</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {t("preview.registers.lead")}
          </p>
          <ul className="text-sm flex flex-col gap-1 mt-1">
            {s.countries.map((c) => (
              <li key={c.code} className="flex justify-between gap-4">
                <span>
                  <span className="font-mono">{c.code}</span>{" "}
                  <span className="text-muted-foreground">
                    · {t(`preview.registers.${c.register_basis ?? "none"}`)}
                  </span>
                </span>
                <span className="font-mono tabular-nums">
                  {t("preview.registers.rows", { n: c.rows })}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
            {t("preview.registers.note", { missing: missingRegister })}
          </p>
        </div>
      ) : null}

      {status.preview.length > 0 ? (
        <div className="rounded-lg border overflow-x-auto print:hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">{t("preview.table.line")}</th>
                <th className="px-3 py-2 font-medium">{t("preview.table.iban")}</th>
                <th className="px-3 py-2 font-medium">{t("preview.table.status")}</th>
                <th className="px-3 py-2 font-medium">{t("preview.table.findings")}</th>
                <th className="px-3 py-2 font-medium">{t("preview.table.bank")}</th>
                {showRegisters ? (
                  <th className="px-3 py-2 font-medium">{t("preview.table.register")}</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {status.preview.map((row) => (
                <tr key={row.line} className="border-t">
                  <td className="px-3 py-2 font-mono tabular-nums">{row.line}</td>
                  <td className="px-3 py-2 font-mono">{row.iban_masked}</td>
                  <td className={`px-3 py-2 font-medium ${STATUS_CLASS[row.status] ?? ""}`}>{t(`status.${row.status}`)}</td>
                  <td className="px-3 py-2">{row.findings.map((c) => findingLabel(t, c)).join(" ; ")}</td>
                  <td className="px-3 py-2 text-muted-foreground">{row.bank_name ?? ""}</td>
                  {showRegisters ? (
                    <td className="px-3 py-2 text-muted-foreground">
                      {row.register_basis ? (
                        <span title={t(`preview.registers.${row.register_basis}Long`)}>
                          {t(`preview.registers.${row.register_basis}`)}
                        </span>
                      ) : (
                        ""
                      )}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          {masked ? (
            <p className="px-3 py-2 text-xs text-muted-foreground border-t">
              {demonstration ? t("demo.masked") : t("preview.more", { shown: status.preview.length, rows: s.rows })}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "ok" | "warning" | "error" }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold tabular-nums ${tone ? STATUS_CLASS[tone] : ""}`}>{value}</p>
    </div>
  );
}

const KNOWN = new Set([
  "iban_missing",
  "iban_invalid",
  "bank_code_not_allocated",
  "modulus_check_failed",
  "national_check_digits_failed",
  "national_check_digits_suspect",
  "sepa_not_reachable",
  "test_bic",
  "bic_mismatch",
  "country_mismatch",
  "duplicate",
  "issuer_not_bank",
  "country_risk",
  "address_not_structured",
  "postcode_locality_mismatch",
  "bank_not_consulted",
]);

function roleLabel(t: ReturnType<typeof useTranslations>, role: string): string {
  return COLUMN_ROLES.has(role) ? t(`preview.columns.roles.${role}`) : role;
}

function findingLabel(t: ReturnType<typeof useTranslations>, code: string): string {
  return KNOWN.has(code) ? t(`findings.${code}`) : code;
}
