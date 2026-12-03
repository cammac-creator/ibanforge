/**
 * Les trois packs de crédits prépayés (paiement par carte, liens de paiement Stripe en production).
 * Des nombres, pas du texte : la page des tarifs les écrit dans sa langue (« 1,000 »
 * crédits pour « $4 » en anglais, « 1 000 » pour « 4 $ » en français et en allemand), et les
 * données structurées du site (components/json-ld.tsx) lisent cette même liste.
 */
export const CREDIT_PACKS = [
  { bundle: "1k", price: 4, credits: 1_000, url: "https://buy.stripe.com/bJe3coeZb31P6CsamK8so05" },
  { bundle: "5k", price: 20, credits: 5_000, url: "https://buy.stripe.com/aFafZa6sF45TaSI9iG8so01" },
  { bundle: "25k", price: 80, credits: 25_000, url: "https://buy.stripe.com/14A7sE9ERbyld0QcuS8so02" },
] as const

/** Lien de paiement de l'abonnement Pro (metadata.plan = 'pro', sur lequel le webhook de l'API se fonde). */
export const PRO_PAYMENT_LINK = "https://buy.stripe.com/aFacMYaIVeKx1i87ay8so04"
