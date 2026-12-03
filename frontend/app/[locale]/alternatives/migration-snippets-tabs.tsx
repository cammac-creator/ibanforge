"use client"

import { CodeBlock } from "@/components/code-block"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { MigrationSnippet } from "./migration-snippets"

/**
 * One call in four languages, one tab each. Same mechanism as the first-call tabs
 * of the API page: every panel stays in the HTML (`keepMounted`), so a reader
 * without JavaScript and a crawler get the four snippets. Nothing here formats a
 * date or a number.
 */
export function MigrationSnippets({ snippets, label }: { snippets: MigrationSnippet[]; label: string }) {
  const first = snippets[0]?.key
  return (
    <Tabs defaultValue={first} className="w-full">
      <TabsList aria-label={label} className="w-full sm:w-fit">
        {snippets.map((s) => (
          <TabsTrigger key={s.key} value={s.key} className="flex-1 px-3 sm:flex-none">
            {s.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {snippets.map((s) => (
        <TabsContent key={s.key} value={s.key} keepMounted>
          <CodeBlock code={s.code} language={s.label} className="[&_pre]:p-3 [&_pre]:text-xs sm:[&_pre]:p-4 sm:[&_pre]:text-sm" />
        </TabsContent>
      ))}
    </Tabs>
  )
}
