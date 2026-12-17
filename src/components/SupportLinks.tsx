import { Mail, MessageCircle, Phone } from "lucide-react";
import type { SupportContact, SupportType } from "@/lib/payments/validation";

// Logos from simpleicons.org (CC0).
const WHATSAPP =
  "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z";
const TELEGRAM =
  "M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z";

const Icon = ({ d, color }: { d: string; color: string }) => (
  <svg viewBox="0 0 24 24" width={17} height={17} fill={color} aria-hidden="true">
    <path d={d} />
  </svg>
);

export const CONTACT_LABEL: Record<SupportType, { bn: string; en: string }> = {
  phone: { bn: "ফোন", en: "Phone" },
  whatsapp: { bn: "WhatsApp", en: "WhatsApp" },
  telegram: { bn: "Telegram", en: "Telegram" },
  email: { bn: "ইমেইল", en: "Email" },
  messenger: { bn: "Messenger", en: "Messenger" },
};

export function ContactIcon({ type }: { type: SupportType }) {
  if (type === "phone") return <Phone size={16} color="#0a7cff" />;
  if (type === "email") return <Mail size={16} color="#ea4335" />;
  if (type === "messenger") return <MessageCircle size={16} color="#0084ff" />;
  return <Icon d={type === "whatsapp" ? WHATSAPP : TELEGRAM} color={type === "whatsapp" ? "#25D366" : "#26A5E4"} />;
}

/** 01XXXXXXXXX → 8801XXXXXXXXX, +44… → 44… */
const international = (n: string) => (n.startsWith("0") ? `88${n}` : n.replace(/^\+/, ""));

function contactHref({ type, value }: SupportContact): string {
  switch (type) {
    case "phone":
      return `tel:${value}`;
    case "email":
      return `mailto:${value}`;
    case "whatsapp":
      return `https://wa.me/${international(value)}`;
    case "telegram":
      return `https://t.me/${/^\+?\d/.test(value) ? `+${international(value)}` : value}`;
    case "messenger":
      return `https://m.me/${value}`;
  }
}

/** Support contacts on the checkout page. Renders nothing when there are none. */
export function SupportLinks({ contacts, lang }: { contacts: SupportContact[]; lang: "bn" | "en" }) {
  if (contacts.length === 0) return null;
  return (
    <div className="ck-support">
      <span>{lang === "bn" ? "সাহায্য লাগবে?" : "Need help?"}</span>
      {contacts.map((c) => {
        const web = c.type !== "phone" && c.type !== "email";
        // Chat apps show their name; with two of the same kind only the value tells them apart.
        const showValue = !web || contacts.filter((o) => o.type === c.type).length > 1;
        return (
          <a key={`${c.type}:${c.value}`} href={contactHref(c)} title={c.value} {...(web ? { target: "_blank", rel: "noreferrer" } : {})}>
            <ContactIcon type={c.type} />
            {showValue ? c.value : CONTACT_LABEL[c.type][lang]}
          </a>
        );
      })}
    </div>
  );
}
