import { useEffect, useRef, useState } from "react";
import { ChevronDown, MapPin, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useStore } from "../context/StoreContext.jsx";
import { clearPincode, savedPincode, savePincode, validPincode } from "../utils/deliveryPincode.js";

export default function DeliveryLocation() {
  const { shoppingKey } = useStore();
  const key = shoppingKey("gymdrobe-delivery-pincode");
  const dialog = useRef(null);
  const [pin, setPin] = useState(() => savedPincode(key));
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    const refresh = () => setPin(savedPincode(key));
    refresh();
    window.addEventListener("gymdrobe-delivery-changed", refresh);
    return () => window.removeEventListener("gymdrobe-delivery-changed", refresh);
  }, [key]);

  function submit(event) {
    event.preventDefault();
    if (!validPincode(draft)) return setInvalid(true);
    savePincode(key, draft);
    dialog.current.close();
  }

  return <>
    <button className="market-address" type="button" aria-haspopup="dialog" onClick={() => {
      setDraft(pin);
      setInvalid(false);
      dialog.current.showModal();
    }}>
      <MapPin size={16} aria-hidden />
      <span>{pin ? "Deliver to " + pin : "Select delivery location"}</span>
      <ChevronDown size={14} aria-hidden />
    </button>
    <dialog className="market-pin" aria-labelledby="market-pin-title" ref={dialog}>
      <div><strong id="market-pin-title">Select delivery location</strong>
        <button type="button" aria-label="Close" onClick={() => dialog.current.close()}><X size={19} /></button>
      </div>
      <form onSubmit={submit} noValidate>
        <input type="text" inputMode="numeric" autoComplete="postal-code" maxLength={6}
          aria-label="Delivery PIN" aria-invalid={invalid} value={draft} placeholder="Enter 6-digit PIN"
          onChange={event => { setDraft(event.target.value.replace(/\D/g, "")); setInvalid(false); }} />
        <button type="submit">Save PIN</button>
      </form>
      {invalid && <p role="alert">Enter a valid six-digit Indian PIN.</p>}
      <p>Check delivery for each item on its product page. Confirm the full address at checkout.</p>
      <div><Link to="/addresses">Saved addresses</Link>
        {pin && <button type="button" onClick={() => { clearPincode(key); dialog.current.close(); }}>Remove PIN</button>}
      </div>
    </dialog>
  </>;
}
