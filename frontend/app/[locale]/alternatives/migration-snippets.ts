/**
 * The call, before and after, in four languages. Code, so in no language: it
 * stays out of the copy files (their strings go through the `{name}` placeholder
 * and code has braces) and out of the prose guards of the API repository.
 *
 * "Before" is the call openiban.com's own page documents: a GET with the IBAN in
 * the path and the two options it names, `getBIC` and `validateBankCode` (the page
 * marks both "not guaranteed"). "After" is `POST /v1/iban/validate` with the IBAN
 * in a JSON body and the key in the `Authorization` header, from the server side.
 * No figure, no price: the quota of a key is in the price block of the page.
 */

export const SAMPLE = 'DE89370400440532013000';
export const OPENIBAN_URL = `https://openiban.com/validate/${SAMPLE}?getBIC=true&validateBankCode=true`;
export const IBANFORGE_URL = 'https://api.ibanforge.com/v1/iban/validate';

export type MigrationKey = 'curl' | 'node' | 'python' | 'php';

export interface MigrationSnippet {
  key: MigrationKey;
  label: string;
  code: string;
}

const BEFORE: Record<MigrationKey, { label: string; code: string }> = {
  curl: {
    label: 'curl',
    code: `curl "${OPENIBAN_URL}"`,
  },
  node: {
    label: 'JavaScript (Node)',
    code: `const res = await fetch(
  "${OPENIBAN_URL}"
);
const data = await res.json();
console.log(data.valid, data.bankData?.bic);`,
  },
  python: {
    label: 'Python',
    code: `import requests

res = requests.get(
    "https://openiban.com/validate/${SAMPLE}",
    params={"getBIC": "true", "validateBankCode": "true"},
    timeout=10,
)
data = res.json()
print(data["valid"], data.get("bankData", {}).get("bic"))`,
  },
  php: {
    label: 'PHP',
    code: `<?php
$url = "${OPENIBAN_URL}";
$data = json_decode(file_get_contents($url), true);
echo $data["valid"] ? "valid" : "invalid", " ", $data["bankData"]["bic"] ?? "", "\\n";`,
  },
};

const AFTER: Record<MigrationKey, { label: string; code: string }> = {
  curl: {
    label: 'curl',
    code: `curl -X POST ${IBANFORGE_URL} \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"iban": "${SAMPLE}"}'`,
  },
  node: {
    label: 'JavaScript (Node)',
    code: `// On your server only: the key must never reach a browser.
const res = await fetch("${IBANFORGE_URL}", {
  method: "POST",
  headers: {
    Authorization: "Bearer YOUR_API_KEY", // keep the real key in an environment variable
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ iban: "${SAMPLE}" }),
});
const data = await res.json();
console.log(data.valid, data.bic?.code, data.bank_code_check?.status);`,
  },
  python: {
    label: 'Python',
    code: `import requests

# On your server only: the key must never reach a browser.
res = requests.post(
    "${IBANFORGE_URL}",
    headers={"Authorization": "Bearer YOUR_API_KEY"},  # keep the real key in an environment variable
    json={"iban": "${SAMPLE}"},
    timeout=10,
)
data = res.json()
print(data["valid"], (data.get("bic") or {}).get("code"), data["bank_code_check"]["status"])`,
  },
  php: {
    label: 'PHP',
    code: `<?php
// On your server only: the key must never reach a browser.
$ch = curl_init("${IBANFORGE_URL}");
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        "Authorization: Bearer YOUR_API_KEY", // keep the real key in an environment variable
        "Content-Type: application/json",
    ],
    CURLOPT_POSTFIELDS => json_encode(["iban" => "${SAMPLE}"]),
]);
$data = json_decode(curl_exec($ch), true);
echo $data["valid"] ? "valid" : "invalid", " ", $data["bic"]["code"] ?? "", " ", $data["bank_code_check"]["status"] ?? "", "\\n";`,
  },
};

const KEYS: MigrationKey[] = ['curl', 'node', 'python', 'php'];

export function beforeSnippets(): MigrationSnippet[] {
  return KEYS.map((key) => ({ key, ...BEFORE[key] }));
}

export function afterSnippets(): MigrationSnippet[] {
  return KEYS.map((key) => ({ key, ...AFTER[key] }));
}
