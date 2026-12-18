const DEFAULT_MESSAGE = "Hi GymDrobe, I need help with my order.";

const phoneNumber = String(import.meta.env.VITE_WHATSAPP_NUMBER || "").replace(/\D/g, "");

const whatsappUrl = new URL(`https://wa.me/${phoneNumber}`);

whatsappUrl.searchParams.set("text", DEFAULT_MESSAGE);

export function WhatsAppLink({ children = "Chat on WhatsApp", className }) {
  // A recipient-free wa.me URL asks the shopper to choose a contact.
  if (!phoneNumber) return null;
  return (
    <a
      className={className}
      href={whatsappUrl.toString()}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  );
}

export default function WhatsAppSupport({ translate: t = (english) => english } = {}) {
  return (
    <section className="panel" aria-labelledby="whatsapp-support-title">
      <h2 id="whatsapp-support-title">
        {phoneNumber
          ? t("WhatsApp support", "WhatsApp सहायता", "WhatsApp സഹായം")
          : t("Email support", "ईमेल सहायता", "ഇമെയിൽ സഹായം")}
      </h2>

      <p>
        {t(
          "Contact GymDrobe about an order or product. Never share passwords, OTPs, card numbers, CVVs or UPI PINs.",
          "ऑर्डर या उत्पाद के लिए सहायता लें। पासवर्ड, OTP, कार्ड नंबर, CVV या UPI PIN कभी साझा न करें।",
          "ഓർഡറോ ഉൽപ്പന്നമോ സംബന്ധിച്ച് സഹായം തേടാം. പാസ്‌വേഡ്, OTP, കാർഡ് നമ്പർ, CVV, UPI PIN എന്നിവ ഒരിക്കലും പങ്കിടരുത്.",
        )}
      </p>

      {phoneNumber && (
        <WhatsAppLink className="button secondary">
          {t("Chat on WhatsApp", "WhatsApp पर चैट करें", "WhatsApp ൽ ചാറ്റ് ചെയ്യുക")}
        </WhatsAppLink>
      )}

      <p className="muted">
        {t("Email", "ईमेल", "ഇമെയിൽ")} <a href="mailto:support@gymdrobe.com">support@gymdrobe.com</a>
        .
      </p>
    </section>
  );
}
