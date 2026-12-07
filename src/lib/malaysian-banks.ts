// Malaysian banks grouped for the host payment-details picker.
// Order matters: locals first (most common for Malaysian users), then
// international, then the newer digital banks.

export interface MsiBank {
  name: string;
  group: "Local" | "International" | "Digital";
}

export const MALAYSIAN_BANKS: MsiBank[] = [
  { name: "Maybank", group: "Local" },
  { name: "CIMB Bank", group: "Local" },
  { name: "Public Bank", group: "Local" },
  { name: "RHB Bank", group: "Local" },
  { name: "Hong Leong Bank", group: "Local" },
  { name: "AmBank", group: "Local" },
  { name: "Affin Bank", group: "Local" },
  { name: "Alliance Bank", group: "Local" },
  { name: "Bank Islam", group: "Local" },
  { name: "Bank Rakyat", group: "Local" },
  { name: "Bank Simpanan Nasional (BSN)", group: "Local" },
  { name: "Bank Muamalat", group: "Local" },
  { name: "Agrobank", group: "Local" },
  { name: "MBSB Bank", group: "Local" },
  { name: "HSBC Bank", group: "International" },
  { name: "OCBC Bank", group: "International" },
  { name: "UOB Bank", group: "International" },
  { name: "Standard Chartered Bank", group: "International" },
  { name: "Bank of China", group: "International" },
  { name: "ICBC", group: "International" },
  { name: "GXBank", group: "Digital" },
  { name: "AEON Bank", group: "Digital" },
  { name: "Boost Bank", group: "Digital" },
  { name: "Ryt Bank", group: "Digital" },
  { name: "KAF Digital Bank", group: "Digital" },
];

export const BANK_GROUP_ORDER: MsiBank["group"][] = [
  "Local",
  "International",
  "Digital",
];

// Case-insensitive contains-match so typing "cimb" or "BSN" filters live.
export function filterBanks(query: string): MsiBank[] {
  const q = query.trim().toLowerCase();
  if (!q) return MALAYSIAN_BANKS;
  return MALAYSIAN_BANKS.filter((b) => b.name.toLowerCase().includes(q));
}
