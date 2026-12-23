"use client"

import Link from "next/link"
import { useId, useMemo, useState } from "react"
import { ArrowRight, CircleAlert, Info } from "lucide-react"
import {
  MERGER_LAYOUT,
  codePath,
  compareAfterMerger,
  readCode,
  type BankCodeReading,
  type MergerCountry,
  type MergerRegisters,
  type MergerVerdict,
} from "@/lib/bank-merger"
import { formatDayWords } from "@/lib/date-words"
import { fillTemplate, groupIban } from "@/lib/iban-bank-finder"
import type { MergedCopy } from "./copy"

type ToolCopy = MergedCopy["tool"]
type Reading = ReturnType<typeof readCode>

/**
 * The two boxes that compare an old and a new IBAN, in the browser.
 *
 * 🚨 Same promises as the "which bank" box (../iban-welche-bank/finder.tsx), held by
 * `page-data.test.ts`: nothing is sent (no fetch, no beacon, no `data-evt`, no <form>), the
 * page of a code is never prefetched, and nothing is formatted with Intl. Neither input has
 * a `name`.
 */
export function MergerChecker({
  copy,
  registers,
  names,
  locale,
  examples,
  base,
}: {
  copy: ToolCopy
  registers: MergerRegisters
  /** The bank behind each successor code, under `IT03205`. */
  names: Record<string, string>
  locale: string
  examples: Array<{ label: string; before: string; after: string }>
  /** The locale prefix of site paths: "" for English, "/de", "/fr". */
  base: string
}) {
  const [before, setBefore] = useState("")
  const [after, setAfter] = useState("")
  const beforeId = useId()
  const afterId = useId()
  const hintId = useId()
  const old = useMemo(() => readCode(before, registers), [before, registers])
  const next = useMemo(() => readCode(after, registers), [after, registers])

  return (
    <div role="group" aria-label={copy.label} className="card-surface rounded-xl border p-5 sm:p-7 flex flex-col gap-5 text-left">
      <div className="grid gap-5 md:grid-cols-2">
        <Field id={beforeId} hintId={hintId} label={copy.before} value={before} onChange={setBefore} invalid={isWrong(old)}>
          <ReadingLine reading={old} copy={copy} names={names} locale={locale} base={base} />
        </Field>
        <Field id={afterId} hintId={hintId} label={copy.after} value={after} onChange={setAfter} invalid={isWrong(next)}>
          <ReadingLine reading={next} copy={copy} names={names} locale={locale} base={base} />
        </Field>
      </div>
      <div aria-live="polite">
        <Verdict old={old} next={next} copy={copy} registers={registers} names={names} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="text-muted-foreground">{copy.try}</span>
        {examples.map((e) => (
          <button
            key={e.label}
            type="button"
            onClick={() => {
              setBefore(groupIban(e.before))
              setAfter(groupIban(e.after))
            }}
            className="rounded-md border px-3 py-1.5 text-amber-500 hover:text-amber-400 hover:border-amber-500/50"
            style={{ borderColor: "var(--ink-4)" }}
          >
            {e.label}
          </button>
        ))}
      </div>
      <p id={hintId} className="text-xs text-muted-foreground leading-relaxed">
        {copy.privacy}
      </p>
    </div>
  )
}

function Field({
  id,
  hintId,
  label,
  value,
  onChange,
  invalid,
  children,
}: {
  id: string
  hintId: string
  label: string
  value: string
  onChange: (v: string) => void
  invalid: boolean
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-2 min-w-0">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <input
        id={id}
        type="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="characters"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={`${id}-reading ${hintId}`}
        aria-invalid={invalid || undefined}
        className="h-12 w-full min-w-0 rounded-lg border border-input bg-transparent px-3 font-mono text-base text-foreground outline-none focus-visible:border-amber-500 focus-visible:ring-3 focus-visible:ring-amber-500/30"
      />
      <div id={`${id}-reading`} aria-live="polite" className="min-h-[3rem]">
        {children}
      </div>
    </div>
  )
}

/** A mistake in what was typed; an unfinished IBAN is not one. */
const isWrong = (r: Reading) =>
  "error" in r
    ? r.error !== "empty" && r.error !== "short" && !(r.error === "country" && r.country !== undefined)
    : r.checksum === "fail"

const register = (c: MergerCountry) => (c === "LI" ? "CH" : c)

/** Fill a sentence, and keep one full stop after a name that ends with its own ("S.P.A."). */
const say = (template: string, vars: Record<string, string | number>) =>
  fillTemplate(template, vars).replace(/, (?=[.,])/g, "").replace(/\.\.(?=\s|$)/g, ".")

function ReadingLine({
  reading,
  copy,
  names,
  locale,
  base,
}: {
  reading: Reading
  copy: ToolCopy
  names: Record<string, string>
  locale: string
  base: string
}) {
  if ("error" in reading) {
    if (reading.error === "empty") return null
    const length = reading.country && reading.country in MERGER_LAYOUT ? MERGER_LAYOUT[reading.country as MergerCountry].length : ""
    return (
      <p className="text-xs text-muted-foreground leading-relaxed">
        {fillTemplate(copy.errors[reading.error], { country: reading.country ?? "", length })}
      </p>
    )
  }
  const path = codePath(reading)
  const parts = [stateText(reading, copy, locale)]
  if (reading.state === "retired") {
    parts.push(
      reading.successor
        ? say(copy.state.successor, {
            successor: reading.successor,
            name: names[`${register(reading.country)}${reading.successor}`] ?? "",
          })
        : copy.state.noSuccessor,
    )
  }
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="text-foreground/90 leading-relaxed">
        <span className="text-muted-foreground">{copy.codeName[reading.country]} </span>
        <span className="font-mono font-semibold">{reading.code}</span>
        {" · "}
        {parts.join(" ")}
      </p>
      {reading.checksum === "fail" && <p className="text-amber-500">{copy.wrongDigits}</p>}
      {path && (
        <Link href={`${base}${path}`} prefetch={false} className="inline-flex w-fit items-center gap-1.5 text-amber-500 hover:text-amber-400 underline underline-offset-4">
          {fillTemplate(copy.open, { code: reading.code })}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      )}
    </div>
  )
}

function stateText(reading: BankCodeReading, copy: ToolCopy, locale: string): string {
  if (reading.state === "in-force") return copy.state.inForce
  if (reading.state === "not-listed") return copy.state.notListed
  if (reading.retiredOn) return fillTemplate(copy.state.retiredOn, { date: formatDayWords(reading.retiredOn, locale) })
  return copy.state.retired[register(reading.country) === "DE" ? "DE" : "CH"]
}

function Verdict({
  old,
  next,
  copy,
  registers,
  names,
}: {
  old: Reading
  next: Reading
  copy: ToolCopy
  registers: MergerRegisters
  names: Record<string, string>
}) {
  if ("error" in old) return null
  // A new IBAN from a country this page does not read is still a new country.
  const elsewhere = "error" in next && next.error === "country" && next.country !== undefined
  if ("error" in next && !elsewhere) return null
  const verdict: MergerVerdict = "error" in next ? "other-country" : compareAfterMerger(old, next, registers)
  const { title, body } = copy.verdict[verdict]
  // No green tick, on purpose: a match is plausible, it is not a permission to pay.
  const calm = verdict === "match" || verdict === "no-successor"
  const Icon = calm ? Info : CircleAlert
  const tone = calm ? "text-sky-400" : "text-amber-500"
  const unchecked = old.checksum === "incomplete" || (!("error" in next) && next.checksum === "incomplete")
  return (
    <div className="rounded-lg border p-4 flex gap-3" style={{ borderColor: "var(--ink-4)", background: "var(--ink-1)" }}>
      <Icon className={`size-5 shrink-0 mt-0.5 ${tone}`} aria-hidden />
      <div className="flex flex-col gap-1">
        <p className="font-semibold text-foreground">{title}</p>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {say(body, {
            old: old.code,
            new: "error" in next ? "" : next.code,
            successor: old.successor ?? "",
            name: old.successor ? (names[`${register(old.country)}${old.successor}`] ?? "") : "",
          })}
        </p>
        {unchecked && verdict !== "other-country" && <p className="text-xs text-muted-foreground leading-relaxed">{copy.unchecked}</p>}
      </div>
    </div>
  )
}
