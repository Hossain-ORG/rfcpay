/** Realistic sample SMS used by the admin simulator and the parser tests. */

export interface SampleVars {
  amount: string; // e.g. "500.00"
  from: string; // 01XXXXXXXXX
  trxId: string;
}

export interface SmsSample {
  key: string;
  label: string;
  senderId: string;
  expect: "matched/parsed" | "rejected" | "unparsed";
  build: (v: SampleVars) => string;
}

const fmt = (amount: string) => Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nowStr = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const SMS_SAMPLES: SmsSample[] = [
  {
    key: "bkash_received",
    label: "bKash – Send Money received",
    senderId: "bKash",
    expect: "matched/parsed",
    build: (v) =>
      `You have received Tk ${fmt(v.amount)} from ${v.from}. Fee Tk 0.00. Balance Tk 12,345.67. TrxID ${v.trxId} at ${nowStr()}`,
  },
  {
    key: "bkash_cashin",
    label: "bKash – Cash In",
    senderId: "bKash",
    expect: "matched/parsed",
    build: (v) =>
      `Cash In Tk ${fmt(v.amount)} from ${v.from} successful. Fee Tk 0.00. Balance Tk 12,345.67. TrxID ${v.trxId} at ${nowStr()}. Download App: https://bka.sh/app`,
  },
  {
    key: "nagad_received",
    label: "Nagad – Money Received",
    senderId: "NAGAD",
    expect: "matched/parsed",
    build: (v) =>
      `Money Received.\nAmount: Tk ${fmt(v.amount)}\nSender: ${v.from}\nRef: N/A\nTxnID: ${v.trxId}\nBalance: Tk 5,000.00\n${nowStr()}`,
  },
  {
    key: "nagad_cashin",
    label: "Nagad – Cash In Received",
    senderId: "Nagad",
    expect: "matched/parsed",
    build: (v) =>
      `Cash In Received.\nAmount: Tk ${fmt(v.amount)}\nUddokta: ${v.from}\nTxnID: ${v.trxId}\nBalance: Tk 5,000.00\n${nowStr()}`,
  },
  {
    key: "rocket_received",
    label: "Rocket – Received from A/C",
    senderId: "16216",
    expect: "matched/parsed",
    build: (v) =>
      `Tk${fmt(v.amount)} received from A/C:${v.from}7 Fee:Tk0.00, Your A/C Balance: Tk3,210.50 TxnId:${v.trxId} Date:17-DEC-26 09:30:12 am. Download https://bit.ly/nexuspay`,
  },
  {
    key: "spoof_phone",
    label: "SPOOF – bKash text from a regular phone number",
    senderId: "01812345678",
    expect: "rejected",
    build: (v) =>
      `You have received Tk ${fmt(v.amount)} from ${v.from}. Fee Tk 0.00. Balance Tk 12,345.67. TrxID ${v.trxId} at ${nowStr()}`,
  },
  {
    key: "spoof_lookalike",
    label: "SPOOF – look-alike sender ID \"bKash-Info\"",
    senderId: "bKash-Info",
    expect: "rejected",
    build: (v) =>
      `You have received Tk ${fmt(v.amount)} from ${v.from}. Fee Tk 0.00. Balance Tk 12,345.67. TrxID ${v.trxId} at ${nowStr()}`,
  },
  {
    key: "spoof_intl",
    label: "SPOOF – +880 number pretending to be Nagad",
    senderId: "+8801712000000",
    expect: "rejected",
    build: (v) => `Money Received.\nAmount: Tk ${fmt(v.amount)}\nSender: ${v.from}\nTxnID: ${v.trxId}\nBalance: Tk 5,000.00`,
  },
  {
    key: "cross_provider",
    label: "Nagad text sent from bKash sender ID",
    senderId: "bKash",
    expect: "unparsed",
    build: (v) => `Money Received.\nAmount: Tk ${fmt(v.amount)}\nSender: ${v.from}\nTxnID: ${v.trxId}\nBalance: Tk 5,000.00`,
  },
  {
    key: "bkash_outgoing",
    label: "bKash outgoing Send Money (must not count)",
    senderId: "bKash",
    expect: "unparsed",
    build: (v) =>
      `Send Money Tk ${fmt(v.amount)} to ${v.from} successful. Ref 1. Fee Tk 0.00. Balance Tk 1,000.00. TrxID ${v.trxId} at ${nowStr()}`,
  },
  {
    key: "bkash_promo",
    label: "bKash promo / OTP",
    senderId: "bKash",
    expect: "unparsed",
    build: () => `Your bKash verification code is 123456. Never share this code with anyone.`,
  },
];

export function randomTrxId(method: "bkash" | "nagad" | "rocket" = "bkash"): string {
  if (method === "rocket") return String(Math.floor(1e9 + Math.random() * 9e9));
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
  const len = method === "nagad" ? 8 : 10;
  let s = "";
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
