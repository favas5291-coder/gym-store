import { useRef, useState, useEffect } from "react";
import { Link, useSearchParams, useLocation } from "react-router-dom";

import { useAuth } from "../context/AuthContext.jsx";

import SupportInbox from "../components/SupportInbox.jsx";
import WhatsAppSupport from "../components/WhatsAppSupport.jsx";

import { supportRequest } from "../services/supportApi.js";

import { helpContent, languages } from "./helpContent.js";
import "./HelpPage.css";

export default function HelpPage() {
  const { user, token } = useAuth();

  const [params] = useSearchParams();
  const location = useLocation();

  const [language, setLanguage] = useState(() => {
    const requested = params.get("lang");
    return Object.hasOwn(languages, requested) ? requested : "en";
  });
  const { t, topics, guides } = helpContent(language);
  const message = useRef(null);
  const signIn = useRef(null);
  const selectedGuide = guides.find((guide) => guide.id === params.get("guide"));
  const previousSuggestion = useRef(selectedGuide?.question || "");
  const [query, setQuery] = useState("");

  const [form, setForm] = useState({
    subject: selectedGuide?.question || "",
    category: selectedGuide?.category || (params.get("product") ? "Product question" : "General"),
    orderId: params.get("order") || "",
    productId: params.get("product") || "",
    message: "",
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [guidance, setGuidance] = useState(null);
  const [revision, setRevision] = useState(0);

  const lock = useRef(false);
  const pending = useRef(null);
  const session = useRef(token);

  session.current = token;

  useEffect(() => {
    session.current = token;

    return () => {
      session.current = null;
    };
  }, [token]);

  async function submit(event) {
    event.preventDefault();

    if (lock.current) return;

    lock.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    setGuidance(null);

    const captured = token;

    try {
      const signature = JSON.stringify(form);

      if (!pending.current || pending.current.signature !== signature) {
        pending.current = {
          signature,
          requestId: crypto.randomUUID(),
        };
      }

      const data = await supportRequest(token, "", {
        method: "POST",
        body: {
          ...form,
          language,
          requestId: pending.current.requestId,
        },
      });

      if (session.current !== captured) {
        return;
      }

      const response = data.ticket.messages?.find((message) => message.automatic);
      if (response?.text) setGuidance({ session: captured, text: response.text });
      setSuccess({ id: data.ticket.id, review: data.ticket.priority === "review" });

      setForm((value) => ({
        ...value,
        subject: "",
        message: "",
      }));

      pending.current = null;
      setRevision((value) => value + 1);
    } catch (saveError) {
      if (session.current === captured) {
        setError(saveError.message);
      }
    } finally {
      lock.current = false;

      if (session.current === captured) {
        setBusy(false);
      }
    }
  }

  // Carry only a known help topic and language through sign-in. Never put the
  // customer's actual message or free-text subject into the URL.
  function signInLink() {
    const next = new URLSearchParams(params);
    const selected = guides.find((guide) => guide.question === form.subject);
    if (selected) next.set("guide", selected.id);
    if (language !== "en" || next.has("lang")) next.set("lang", language);
    return "/login?next=" + encodeURIComponent(location.pathname + (next.size ? "?" + next : ""));
  }

  function askAbout(guide) {
    if (busy) return;
    const generated = previousSuggestion.current;
    previousSuggestion.current = guide.question;
    setForm((current) => ({
      ...current,
      category: guide.category,
      subject: !current.subject || current.subject === generated ? guide.question : current.subject,
    }));
    (message.current || signIn.current)?.focus();
  }

  const matches = guides.filter(({ category, question, answer }) =>
    [category, topics[category], question, answer]
      .join(" ")
      .normalize("NFC")
      .toLowerCase()
      .includes(query.trim().normalize("NFC").toLowerCase()),
  );

  return (
    <div className="page narrow gd-help" lang={language}>
      <div className="page-heading">
        <h1>{t("How can we help?", "हम कैसे मदद कर सकते हैं?", "എങ്ങനെ സഹായിക്കാം?")}</h1>
        <Link className="text-link" to="/orders">
          {t("Orders & returns", "ऑर्डर और रिटर्न", "ഓർഡറുകളും റിട്ടേണുകളും")} →
        </Link>
      </div>

      <div className="gd-help-tools">
        <div role="group" aria-label={t("Help language", "सहायता की भाषा", "സഹായ ഭാഷ")}>
          {Object.entries(languages).map(([code, label]) => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={language === code}
              disabled={busy}
              onClick={() => {
                setLanguage(code);
                setQuery("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <a className="text-link" href="#help-contact">
          {t("Contact support", "सहायता लें", "സഹായം തേടുക")} ↓
        </a>
      </div>

      {user?.role === "admin" && (
        <p>
          <Link to="/admin/support">Open customer support inbox →</Link>
        </p>
      )}

      <div className="field">
        <label htmlFor="help-search">{t("Search shopping help", "मदद खोजें", "സഹായം തിരയുക")}</label>
        <input
          id="help-search"
          type="search"
          value={query}
          placeholder={t(
            "Delivery, coupons, returns…",
            "डिलीवरी, कूपन, रिटर्न…",
            "ഡെലിവറി, കൂപ്പൺ, റിട്ടേൺ…",
          )}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="faq-list">
        {matches.map((guide) => (
          <details key={guide.question}>
            <summary>{guide.question}</summary>
            <p>{guide.answer}</p>
            <div className="gd-help-actions">
              {guide.path && (
                <Link className="text-link" to={guide.path}>
                  {guide.link} →
                </Link>
              )}
              <button
                className="text-link"
                type="button"
                disabled={busy}
                onClick={() => askAbout(guide)}
              >
                {t("Ask about this", "इस बारे में पूछें", "ഇതിനെക്കുറിച്ച് ചോദിക്കുക")}
              </button>
            </div>
          </details>
        ))}
        {!matches.length && (
          <p>
            {t(
              "No matching answers. Try another search or contact support below.",
              "जवाब नहीं मिला। फिर से खोजें या नीचे सहायता लें।",
              "ഉത്തരം കണ്ടെത്തിയില്ല. വീണ്ടും തിരയുക അല്ലെങ്കിൽ താഴെ സഹായം തേടുക.",
            )}
          </p>
        )}
      </div>

      <div id="help-contact">
        <WhatsAppSupport translate={t} />
      </div>

      {!user || !token ? (
        <section className="panel">
          <h2>{t("Send a support request", "सहायता का अनुरोध भेजें", "സഹായം അഭ്യർത്ഥിക്കുക")}</h2>

          <p>
            {t(
              "Sign in to send a request and keep track of replies in your account.",
              "अनुरोध भेजने और जवाब देखने के लिए साइन इन करें।",
              "അപേക്ഷ അയയ്ക്കാനും മറുപടികൾ കാണാനും സൈൻ ഇൻ ചെയ്യുക.",
            )}
          </p>

          <Link className="button" ref={signIn} to={signInLink()}>
            {t("Sign in to send a request", "साइन इन करें", "സൈൻ ഇൻ ചെയ്യുക")}
          </Link>
        </section>
      ) : (
        <>
          <section className="panel">
            <h2>{t("Send a support request", "सहायता का अनुरोध भेजें", "സഹായം അഭ്യർത്ഥിക്കുക")}</h2>

            <p>
              {t(
                "Get automated guidance where available. Your request stays open for the support team. Check back here for replies.",
                "जहाँ संभव हो, आपको तुरंत स्वचालित सहायता मिलेगी। अनुरोध हमारी टीम के पास खुला रहेगा। जवाब यहाँ देखें।",
                "ലഭ്യമെങ്കിൽ ഉടൻ സ്വയമേവ നിർദ്ദേശങ്ങൾ ലഭിക്കും. സഹായ സംഘത്തിന് നിങ്ങളുടെ അപേക്ഷ പരിശോധിക്കാം. മറുപടികൾ ഇവിടെ കാണാം.",
              )}
            </p>

            <p>
              {t("Account email", "ईमेल", "ഇമെയിൽ")} · {user.email}
            </p>

            <form onSubmit={submit}>
              <fieldset
                disabled={busy}
                style={{
                  border: 0,
                  padding: 0,
                  minWidth: 0,
                }}
              >
                <div className="field">
                  <label htmlFor="help-topic">{t("Topic", "विषय", "വിഷയം")}</label>

                  <select
                    id="help-topic"
                    value={form.category}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        category: event.target.value,
                      })
                    }
                  >
                    {Object.entries(topics).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="help-order">
                    {t(
                      "Related order ID (optional)",
                      "ऑर्डर नंबर (वैकल्पिक)",
                      "ഓർഡർ നമ്പർ (നിർബന്ധമില്ല)",
                    )}
                  </label>

                  <input
                    id="help-order"
                    maxLength={120}
                    value={form.orderId}
                    placeholder={t(
                      "Copy from My orders",
                      "My orders से कॉपी करें",
                      "My orders ൽ നിന്ന് പകർത്തുക",
                    )}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        orderId: event.target.value,
                      })
                    }
                  />
                </div>

                <div className="field">
                  <label htmlFor="help-product">
                    {t(
                      "Related product ID (optional)",
                      "उत्पाद आईडी (वैकल्पिक)",
                      "ഉൽപ്പന്ന ഐഡി (നിർബന്ധമില്ല)",
                    )}
                  </label>

                  <input
                    id="help-product"
                    maxLength={120}
                    value={form.productId}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        productId: event.target.value,
                      })
                    }
                  />
                </div>

                <div className="field">
                  <label htmlFor="help-subject">{t("Subject", "शीर्षक", "തലക്കെട്ട്")}</label>

                  <input
                    id="help-subject"
                    required
                    maxLength={120}
                    value={form.subject}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        subject: event.target.value,
                      })
                    }
                  />
                </div>

                <div className="field">
                  <label htmlFor="help-message">{t("Message", "संदेश", "സന്ദേശം")}</label>

                  <textarea
                    id="help-message"
                    ref={message}
                    required
                    minLength={10}
                    maxLength={2000}
                    rows={5}
                    value={form.message}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        message: event.target.value,
                      })
                    }
                  />
                </div>

                <button className="button" type="submit">
                  {busy
                    ? t("Sending…", "भेज रहे हैं…", "അയയ്ക്കുന്നു…")
                    : t("Send support request", "अनुरोध भेजें", "അപേക്ഷ അയയ്ക്കുക")}
                </button>
              </fieldset>

              {error && (
                <p role="alert" className="field-error">
                  {error}
                </p>
              )}

              {success && (
                <p role="status">
                  {t("Request sent", "अनुरोध भेज दिया गया", "അപേക്ഷ അയച്ചു")} · {success.id}{" "}
                  {success.review &&
                    t(
                      "Flagged for specialist review.",
                      "विशेष जाँच के लिए भेजा गया है।",
                      "വിദഗ്ധ പരിശോധനയ്ക്ക് അയച്ചു.",
                    )}
                </p>
              )}
              {guidance?.session === token && guidance?.text && (
                <div className="notice" aria-live="polite">
                  <strong>
                    {t("Automated guidance", "स्वचालित सहायता", "സ്വയമേവ നൽകിയ നിർദ്ദേശങ്ങൾ")}
                  </strong>
                  <p>{guidance.text}</p>
                </div>
              )}
            </form>
          </section>

          <SupportInbox
            revision={revision}
            language={language}
            t={t}
            topics={topics}
            key={`${user.id || user._id}:${token}`}
          />
        </>
      )}
    </div>
  );
}
