// Keep ticket categories stable across languages. Only the display labels change.
export const languages = { en: "English", hi: "हिन्दी", ml: "മലയാളം" };

export function helpContent(language) {
  const t = (en, hi, ml) => (language === "ml" ? ml : language === "hi" ? hi : en);
  const topics = {
    General: t("General", "सामान्य", "പൊതുവായ ചോദ്യങ്ങൾ"),
    "Product question": t("Product question", "उत्पाद", "ഉൽപ്പന്നം"),
    "Order issue": t("Order issue", "ऑर्डर की समस्या", "ഓർഡർ പ്രശ്നം"),
    Delivery: t("Delivery", "डिलीवरी", "ഡെലിവറി"),
    "Return or exchange": t("Return or exchange", "रिटर्न या एक्सचेंज", "റിട്ടേൺ അല്ലെങ്കിൽ എക്സ്ചേഞ്ച്"),
    "Payment question": t("Payment question", "भुगतान", "പേയ്മെന്റ്"),
  };
  const orders = t("My orders", "मेरे ऑर्डर", "എന്റെ ഓർഡറുകൾ");
  const guides = [
    {
      id: "tracking",
      category: "Delivery",
      question: t("Where is my order?", "मेरा ऑर्डर कहाँ है?", "എന്റെ ഓർഡർ എവിടെയാണ്?"),
      answer: t(
        "Choose your order, then Track order to see shipment updates and any delivery estimate supplied by the courier.",
        "अपने ऑर्डर में Track order चुनें। यहाँ शिपमेंट की स्थिति और कूरियर से मिली अनुमानित तारीख दिखती है।",
        "ഓർഡർ തുറന്ന് Track order തിരഞ്ഞെടുക്കുക. ഷിപ്പിങ് വിവരങ്ങളും കൊറിയർ നൽകിയിട്ടുണ്ടെങ്കിൽ പ്രതീക്ഷിക്കുന്ന ഡെലിവറി തീയതിയും കാണാം.",
      ),
      path: "/orders",
      link: orders,
    },
    {
      id: "problem",
      category: "Order issue",
      question: t(
        "Is something missing, wrong or damaged?",
        "क्या सामान गायब, गलत या खराब है?",
        "സാധനം കിട്ടിയില്ലേ? തെറ്റായതോ കേടായതോ ആണോ?",
      ),
      answer: t(
        "Check whether the order has separate shipments. If an item is missing or damaged, send the order number and item name below. Keep the packaging and photos for review.",
        "पहले जाँचें कि सामान अलग-अलग पार्सल में तो नहीं आ रहा है। नीचे ऑर्डर नंबर और सामान का नाम भेजें। पैकेजिंग और तस्वीरें सँभाल कर रखें।",
        "ഓർഡർ പല പാർസലുകളായാണോ വരുന്നതെന്ന് നോക്കുക. താഴെ ഓർഡർ നമ്പറും ഉൽപ്പന്നത്തിന്റെ പേരും നൽകുക. പാക്കിങ്ങും ചിത്രങ്ങളും സൂക്ഷിക്കുക.",
      ),
      path: "/orders",
      link: orders,
    },
    {
      id: "debit",
      category: "Payment question",
      question: t(
        "Money deducted but no confirmation?",
        "पैसे कट गए लेकिन पुष्टि नहीं मिली?",
        "പണം പോയിട്ടും സ്ഥിരീകരണം കിട്ടിയില്ലേ?",
      ),
      answer: t(
        "Check My orders before trying again. If money was debited, avoid paying twice. Contact support with the transaction date and order number if available.",
        "पहले मेरे ऑर्डर देखें। पैसे कटे हैं तो फिर से भुगतान न करें। भुगतान की तारीख और उपलब्ध हो तो ऑर्डर नंबर भेजें।",
        "എന്റെ ഓർഡറുകൾ പരിശോധിക്കുക. പണം പോയിട്ടുണ്ടെങ്കിൽ വീണ്ടും അടയ്ക്കരുത്. ഇടപാട് തീയതിയും ലഭ്യമെങ്കിൽ ഓർഡർ നമ്പറും അറിയിക്കുക.",
      ),
      path: "/orders",
      link: orders,
    },
    {
      id: "cancel",
      category: "Order issue",
      question: t("Can I cancel my order?", "ऑर्डर रद्द कैसे करूँ?", "ഓർഡർ റദ്ദാക്കാമോ?"),
      answer: t(
        "Open the order and choose Cancel order if available. Follow the confirmation step. A support message alone won’t cancel an order.",
        "ऑर्डर में Cancel order विकल्प उपलब्ध हो तो चुनें और पुष्टि करें। सिर्फ़ संदेश भेजने से ऑर्डर रद्द नहीं होता।",
        "ഓർഡറിൽ Cancel order ലഭ്യമെങ്കിൽ തിരഞ്ഞെടുത്ത് സ്ഥിരീകരിക്കുക. സന്ദേശം അയച്ചാൽ മാത്രം ഓർഡർ റദ്ദാകില്ല.",
      ),
      path: "/orders",
      link: orders,
    },
    {
      id: "return",
      category: "Return or exchange",
      question: t(
        "How do returns and exchanges work?",
        "रिटर्न या एक्सचेंज कैसे करें?",
        "എങ്ങനെ സാധനം തിരിച്ചയയ്ക്കാം അല്ലെങ്കിൽ മാറ്റാം?",
      ),
      answer: t(
        "Open your delivered order. Select any eligible items, quantities and reason and submit for review. Approval, pickup and any refund are separate steps.",
        "डिलीवर हुआ ऑर्डर खोलें। पात्र उत्पाद, संख्या और कारण चुनकर अनुरोध भेजें। मंज़ूरी, पिकअप और रिफ़ंड की पुष्टि अलग से होती है।",
        "ലഭിച്ച ഓർഡർ തുറക്കുക. യോഗ്യമായ ഉൽപ്പന്നങ്ങൾ, എണ്ണം, കാരണം എന്നിവ തിരഞ്ഞെടുത്ത് അപേക്ഷിക്കുക. അംഗീകാരം, പിക്കപ്പ്, റീഫണ്ട് എന്നിവ പ്രത്യേകം സ്ഥിരീകരിക്കണം.",
      ),
      path: "/orders",
      link: orders,
    },
    {
      id: "refund",
      category: "Payment question",
      question: t("Where is my refund?", "मेरे रिफ़ंड की स्थिति क्या है?", "റീഫണ്ട് നില എങ്ങനെ നോക്കാം?"),
      answer: t(
        "Open Payment details for the order. If a refund is missing or the status looks wrong, include the order number in your request.",
        "ऑर्डर में Payment details खोलें। रिफ़ंड का विवरण न मिले या गलत दिखे तो अनुरोध में ऑर्डर नंबर दें।",
        "ഓർഡറിൽ Payment details തുറക്കുക. റീഫണ്ട് വിവരങ്ങൾ കാണുന്നില്ലെങ്കിലോ തെറ്റുണ്ടെങ്കിലോ ഓർഡർ നമ്പർ നൽകി സഹായം തേടുക.",
      ),
      path: "/orders",
      link: orders,
    },
    {
      id: "compare",
      category: "Product question",
      question: t(
        "How do I compare products across brands?",
        "अलग-अलग ब्रांड के उत्पाद कैसे मिलाएँ?",
        "വിവിധ ബ്രാൻഡുകളുടെ ഉൽപ്പന്നങ്ങൾ എങ്ങനെ താരതമ്യം ചെയ്യാം?",
      ),
      answer: t(
        "Choose Compare product on each product page. Compare listed details side by side, then check the exact size, colour and price before ordering.",
        "हर उत्पाद के पेज पर Compare product चुनें। जानकारी की तुलना करें और ऑर्डर से पहले साइज़, रंग और कीमत जाँचें।",
        "ഓരോ ഉൽപ്പന്നത്തിന്റെയും പേജിൽ Compare product തിരഞ്ഞെടുക്കുക. വിവരങ്ങൾ താരതമ്യം ചെയ്ത ശേഷം സൈസ്, നിറം, വില എന്നിവ പരിശോധിക്കുക.",
      ),
      path: "/compare",
      link: t("Compare products", "तुलना करें", "താരതമ്യം ചെയ്യുക"),
    },
    {
      id: "options",
      category: "Product question",
      question: t(
        "How do I choose a size or colour?",
        "साइज़ और रंग कैसे चुनूँ?",
        "സൈസും നിറവും എങ്ങനെ തിരഞ്ഞെടുക്കാം?",
      ),
      answer: t(
        "Use the product’s size guide if provided. Choose the colour, then check each size for availability. To change a selection before checkout, use Edit size / colour in your bag when available.",
        "साइज़ गाइड उपलब्ध हो तो देखें। पहले रंग चुनें और फिर साइज़ की उपलब्धता जाँचें। बैग में Edit size / colour विकल्प से बदलाव कर सकते हैं।",
        "സൈസ് ഗൈഡ് ലഭ്യമെങ്കിൽ നോക്കുക. നിറം തിരഞ്ഞെടുത്ത് ഓരോ സൈസിന്റെയും ലഭ്യത പരിശോധിക്കുക. ബാഗിൽ Edit size / colour ലഭ്യമെങ്കിൽ മാറ്റാം.",
      ),
      path: "/cart",
      link: t("Open bag", "बैग खोलें", "ബാഗ് തുറക്കുക"),
    },
    {
      id: "delivery",
      category: "Delivery",
      question: t(
        "How much does delivery cost?",
        "डिलीवरी का शुल्क कितना है?",
        "ഡെലിവറി നിരക്ക് എത്രയാണ്?",
      ),
      answer: t(
        "Enter your address at checkout. Check delivery availability and the shipping charge for your items before paying.",
        "चेकआउट पर पता भरें। भुगतान से पहले डिलीवरी की उपलब्धता और शुल्क देखें।",
        "ചെക്ക്ഔട്ടിൽ വിലാസം നൽകുക. പണം അടയ്ക്കുന്നതിന് മുമ്പ് ഡെലിവറി ലഭ്യതയും നിരക്കും പരിശോധിക്കുക.",
      ),
    },
    {
      id: "payment",
      category: "Payment question",
      question: t("Can I pay online?", "क्या मैं ऑनलाइन भुगतान कर सकता हूँ?", "ഓൺലൈനായി പണം അടയ്ക്കാമോ?"),
      answer: t(
        "Review payment options at checkout. Check the amount due now and any cash on delivery balance. Some COD orders require an online advance.",
        "चेकआउट पर भुगतान विकल्प देखें। अभी और डिलीवरी पर देय रकम जाँचें। कुछ COD ऑर्डर में ऑनलाइन अग्रिम भुगतान ज़रूरी है।",
        "ചെക്ക്ഔട്ടിൽ പേയ്മെന്റ് മാർഗങ്ങളും ഇപ്പോഴും ഡെലിവറി സമയത്തും നൽകേണ്ട തുകയും നോക്കുക. ചില COD ഓർഡറുകളിൽ മുൻകൂർ തുക ഓൺലൈനിൽ നൽകണം.",
      ),
    },
    {
      id: "review",
      category: "General",
      question: t("My issue is still unresolved", "समस्या का समाधान नहीं हुआ", "പ്രശ്നം പരിഹരിച്ചിട്ടില്ല"),
      answer: t(
        "Reply in Your requests with what is still wrong. For a new complaint, include any previous ticket ID. Never share passwords or payment codes.",
        "अपने अनुरोध में जवाब देकर बताएं कि अभी भी क्या समस्या है। नई शिकायत में पुराना टिकट नंबर दें। पासवर्ड या भुगतान कोड साझा न करें।",
        "നിങ്ങളുടെ അപേക്ഷകളിൽ പ്രശ്നം വിശദമാക്കി മറുപടി നൽകുക. പുതിയ പരാതിയാണെങ്കിൽ മുമ്പത്തെ ടിക്കറ്റ് നമ്പർ ചേർക്കുക. പാസ്‌വേഡോ പേയ്മെന്റ് കോഡോ നൽകാതിരിക്കുക.",
      ),
    },
    {
      id: "coupon",
      category: "General",
      question: t("How do coupons work?", "कूपन कैसे लगाएँ?", "കൂപ്പൺ എങ്ങനെ ഉപയോഗിക്കാം?"),
      answer: t(
        "Apply an eligible coupon at checkout and verify the discount in your order summary before paying.",
        "चेकआउट पर मान्य कूपन लगाएँ और भुगतान से पहले छूट जाँचें।",
        "ചെക്ക്ഔട്ടിൽ ബാധകമായ കൂപ്പൺ ഉപയോഗിച്ച് പണമടയ്ക്കുന്നതിന് മുമ്പ് കിഴിവ് പരിശോധിക്കുക.",
      ),
      path: "/offers",
      link: t("Offers & coupons", "ऑफ़र और कूपन", "ഓഫറുകളും കൂപ്പണുകളും"),
    },
    {
      id: "saved",
      category: "General",
      question: t(
        "What happens to saved items?",
        "सेव किए गए उत्पाद कहाँ हैं?",
        "സേവ് ചെയ്ത ഉൽപ്പന്നങ്ങൾ എവിടെയാണ്?",
      ),
      answer: t(
        "Clearing browser storage can remove saved items, product watches and comparisons. Check your wishlist in the same browser.",
        "ब्राउज़र का डेटा मिटाने पर सेव किए गए उत्पाद, अलर्ट और तुलना हट सकते हैं। उसी ब्राउज़र में विशलिस्ट देखें।",
        "ബ്രൗസറിലെ ഡാറ്റ മായ്ച്ചാൽ സേവ് ചെയ്ത ഉൽപ്പന്നങ്ങൾ, അറിയിപ്പുകൾ, താരതമ്യങ്ങൾ എന്നിവ നഷ്ടപ്പെടാം. അതേ ബ്രൗസറിൽ വിഷ്‌ലിസ്റ്റ് തുറക്കുക.",
      ),
      path: "/saved",
      link: t("Saved items", "सेव किए गए उत्पाद", "സേവ് ചെയ്തവ"),
    },
  ];

  return { t, topics, guides };
}
