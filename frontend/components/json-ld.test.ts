import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JsonLd } from "./json-ld";
import { CREDIT_PACKS } from "@/lib/credit-packs";
import { PRO_MONTHLY_PRICE, PRO_MONTHLY_UNITS } from "@/lib/pricing-estimate";
import messages from "@/messages/en.json";

interface Offer {
  name?: string;
  price?: string;
  priceCurrency?: string;
  eligibleQuantity: { value?: number };
  url?: string;
}

function renderedOffers(): Offer[] {
  const html = renderToStaticMarkup(createElement(JsonLd));
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) =>
    JSON.parse(m[1]),
  );
  const app = blocks.find((b) => b["@type"] === "SoftwareApplication");
  return (app?.offers ?? []) as Offer[];
}

describe("données structurées : offres réellement vendues", () => {
  it("déclare l'abonnement Pro au prix de la page", () => {
    const pro = renderedOffers().find((o) => o.name === "Pro subscription");
    expect(pro).toBeDefined();
    expect(pro!.price).toBe(String(PRO_MONTHLY_PRICE));
    expect(`$${pro!.price}`).toBe(messages.pricing.pro.price);
    expect(pro!.eligibleQuantity.value).toBe(PRO_MONTHLY_UNITS);
    expect(pro!.priceCurrency).toBe("USD");
  });

  it("déclare les trois packs de crédits avec les prix et quantités de la page", () => {
    const packs = renderedOffers().filter((o) => String(o.name).startsWith("Prepaid credit pack"));
    expect(packs).toHaveLength(3);
    CREDIT_PACKS.forEach((pack, i) => {
      expect(packs[i].price).toBe(String(pack.price));
      expect(packs[i].eligibleQuantity.value).toBe(pack.credits);
      expect(packs[i].url).toBe(pack.url);
    });
  });

  it("garde les offres existantes (appels x402 et clé gratuite)", () => {
    const names = renderedOffers().map((o) => o.name);
    expect(names).toEqual(expect.arrayContaining(["Validate IBAN", "Compliance check", "Free API key"]));
  });

  it("la page des prix lit la même liste de packs, sans la retaper", () => {
    const page = readFileSync(resolve(__dirname, "../app/[locale]/pricing/page.tsx"), "utf8");
    expect(page).toContain('from "@/lib/credit-packs"');
    expect(page).not.toContain('bundle: "1k"');
  });
});
