import { useEffect, useRef } from "react";
import CheckoutPaymentPage from "./CheckoutPaymentPage.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useStore } from "../context/StoreContext.jsx";
import { activity, selections } from "../services/shoppingReminders.js";
export default function CheckoutPage() {
  const { token, loading } = useAuth(),
    { cart } = useStore(),
    started = useRef(false);
  useEffect(() => {
    if (!loading && !started.current) {
      started.current = true;
      activity(token, { kind: "checkout", cart: selections(cart) });
    }
  }, [token, loading, cart]);
  return <CheckoutPaymentPage />;
}
