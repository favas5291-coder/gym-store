import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useStore } from "../context/StoreContext.jsx";
import { useCatalog } from "../context/CatalogContext.jsx";
import { api } from "../services/shoppingReminders.js";
export default function ReminderLink() {
  const navigate = useNavigate(),
    { cart, setCart, catalogReady } = useStore(),
    { refreshProducts } = useCatalog();
  const [token] = useState(() => location.hash.slice(1)),
    [data, set] = useState(null),
    [msg, note] = useState("Checking your reminder…");
  useEffect(() => {
    let active = true;
    api("link", null, { token })
      .then((x) => {
        if (active) {
          set(x);
          note(
            x.kind === "stop"
              ? "Stop shopping reminders for this email?"
              : x.items.length
                ? "Restore the available items to your bag?"
                : "These items are no longer available.",
          );
          if (x.kind === "cart") void refreshProducts(true);
        }
      })
      .catch((e) => active && note(e.message));
    return () => {
      active = false;
    };
  }, [token, refreshProducts]);
  async function go() {
    try {
      if (data.kind === "stop") {
        await api("link", null, { token, confirm: true });
        note("You have unsubscribed from shopping reminders.");
        set(null);
        return;
      }
      const fresh = await api("link", null, { token });
      if (!fresh.items.length)
        throw Error("These items are no longer available.");
      const next = [...cart];
      for (const x of fresh.items) {
        const idx = next.findIndex(
          (r) =>
            (r._id || r.id) === x.id &&
            (r.selectedSize || "") === x.size &&
            (r.selectedColor || "") === x.colour,
        );
        if (idx < 0)
          next.push({
            id: x.id,
            selectedSize: x.size,
            selectedColor: x.colour,
            quantity: x.quantity,
          });
      }
      if (setCart(next)) navigate("/cart", { replace: true });
      else note("Refresh the catalogue and try again.");
    } catch (e) {
      note(e.message);
    }
  }
  return (
    <main className="page">
      <h1>Shopping reminder</h1>
      <p role="status">{msg}</p>
      {data && (data.kind === "stop" || data.items.length > 0) && (
        <button onClick={go} disabled={data.kind === "cart" && !catalogReady}>
          {data.kind === "stop" ? "Unsubscribe" : "Restore and open cart"}
        </button>
      )}
    </main>
  );
}
