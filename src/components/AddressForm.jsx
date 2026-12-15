import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import { matchCities, matchStates, validIndianState } from "../data/indiaLocations.js";
import { lookupIndianPincode, postalAutofill, searchIndianPostOffices } from "../services/indiaPostalLookup.js";
import "./AddressAutocomplete.css";

const fields = [
  ["pincode", "Pincode", "postal-code", "text", 6],
  ["locality", "Locality / post office", "address-level3", "text", 100],
  ["district", "District", "off", "text", 100],
  ["city", "City", "address-level2", "text", 100],
  ["state", "State", "address-level1", "text", 100],
  ["fullName", "Full name", "name", "text", 100],
  ["phone", "Mobile number", "tel-national", "tel", 16],
  ["email", "Email", "email", "email", 150],
  ["addressLine", "House number, building and street", "address-line1", "text", 200],
  ["landmark", "Landmark (optional)", "address-line2", "text", 150],
];
const wide = new Set(["pincode", "addressLine", "email", "landmark"]);
const optional = new Set(["landmark", "district", "locality"]);
const suggestions = new Set(["city", "state", "locality"]);

function fieldValue(name, input) {
  if (name !== "phone" && name !== "pincode") return input;
  const digits = input.replace(/\D/g, "");
  if (name === "phone" && digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  return digits;
}

export default function AddressForm({value = {}, onChange, errors = {}}) {
  const prefix = useId();
  const [focused, setFocused] = useState("");
  const [active, setActive] = useState(-1);
  const [remoteCities, setRemoteCities] = useState([]);
  const [postal, setPostal] = useState({pin: "", rows: [], status: ""});
  const [suggestionPosition, setSuggestionPosition] = useState({height: 240, above: false});
  const fieldRefs = useRef({});
  const auto = useRef({});
  const edited = useRef(new Set());
  const latest = useRef(null);
  latest.current = {value, onChange};
  const city = String(value.city || "");
  const state = String(value.state || "");
  const pin = String(value.pincode || "");
  const locality = String(value.locality || "").trim().toLowerCase();
  const rows = postal.pin === pin ? postal.rows : [];
  const invalidState = Boolean(state.trim()) && !validIndianState(state);
  const invalidPin = pin.length === 6 && !/^[1-9]\d{5}$/.test(pin);

  function getOptions() {
    if (focused === "locality") {
      return rows.filter(row => row.locality.toLowerCase().includes(locality))
        .map(row => ({
          label: row.locality, subtitle: [row.district, row.state].filter(Boolean).join(" · "), row
        }));
    }
    if (focused === "state") return matchStates(state).map(label => ({label}));
    if (focused === "city") {
      const towns = matchCities(city, state, remoteCities).map(row => ({
        label: row.city, subtitle: row.state, state: row.state
      }));
      // Let the customer confirm their postal town when the directory
      // supplies only a district that may also be the town's name.
      if (!city && value.district) towns.push({label: value.district, subtitle: "Use district as city"});
      return towns;
    }
    return [];
  }
  const options = getOptions();

  useEffect(() => {
    const input = fieldRefs.current.state?.querySelector("input");
    input?.setCustomValidity(invalidState ? "Choose a valid Indian state or union territory." : "");
  }, [state, invalidState]);

  useEffect(() => {
    setRemoteCities([]);
    if (focused !== "city" || city.trim().length < 3 || pin) return;
    const controller = new AbortController();
    const task = setTimeout(() => {
      searchIndianPostOffices(city, {signal: controller.signal})
        .then(result => {
          if (!controller.signal.aborted) setRemoteCities(result.map(row => ({
            city: row.city || row.locality, state: row.state, aliases: [row.district]
          })));
        }).catch(() => {}); // Built-in city suggestions and typing remain available.
    }, 280);
    return () => { clearTimeout(task); controller.abort(); };
  }, [city, focused, pin]);

  useEffect(() => {
    if (!/^[1-9]\d{5}$/.test(pin)) {
      setPostal({pin, rows: [], status: ""});
      return;
    }
    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && String(latest.current.value.pincode) === pin;
    setPostal({pin, rows: [], status: "Finding your area…"});
    const task = setTimeout(async () => {
      let matches;
      try {
        matches = await lookupIndianPincode(pin, {signal: controller.signal});
      } catch {
        if (isCurrent()) setPostal({pin, rows: [], status: "Postal lookup unavailable. Enter your address manually."});
        return;
      }
      if (!isCurrent()) return;
      setPostal({
        pin, rows: matches,
        status: !matches.length ? "PIN code not found. Check it or enter your address manually."
          : matches.length > 1 ? `${matches.length} post offices found. Choose your locality and check the city.`
            : "Check the details below. You can edit them."
      });
      const current = latest.current;
      const update = postalAutofill(matches, current.value, edited.current);
      if (Object.keys(update).length) {
        auto.current = update;
        current.onChange({...current.value, ...update});
      }
    }, 200);
    return () => { clearTimeout(task); controller.abort(); };
  }, [pin]);

  useEffect(() => {
    if (!focused) return;
    const vv = window.visualViewport;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const node = fieldRefs.current[focused];
        if (!node) return;
        const bounds = node.getBoundingClientRect();
        const visibleTop = vv ? vv.offsetTop : 0;
        const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
        const below = Math.max(0, visibleBottom - bounds.bottom - 8);
        const above = Math.max(0, bounds.top - visibleTop - 8);
        const placeAbove = below < 110 && above > below;
        const height = Math.max(0, Math.min(240, placeAbove ? above : below));
        setSuggestionPosition(previous =>
          previous.height === height && previous.above === placeAbove
            ? previous : {height, above: placeAbove});
      });
    };
    measure();
    vv?.addEventListener("resize", measure);
    vv?.addEventListener("scroll", measure);
    window.addEventListener("scroll", measure, {passive: true});
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      vv?.removeEventListener("resize", measure);
      vv?.removeEventListener("scroll", measure);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [focused, city, state, locality, pin, postal]);

  useEffect(() => {
    if (active >= 0) fieldRefs.current[focused]?.querySelector('[aria-selected="true"]')?.scrollIntoView({block: "nearest"});
  }, [active, focused]);

  function change(name, input, option) {
    const next = {...value, [name]: fieldValue(name, input)};
    if (name === "pincode" && next.pincode !== pin) {
      // Clear only locations filled for the previous PIN. Customer edits
      // (including browser autofill) always take precedence.
      for (const [key, previous] of Object.entries(auto.current)) {
        if (next[key] === previous) next[key] = "";
      }
      auto.current = {};
      edited.current.clear();
    } else {
      delete auto.current[name];
      edited.current.add(name);
    }
    if (option?.row) {
      const update = postalAutofill([option.row], next, edited.current);
      Object.assign(next, update);
      Object.assign(auto.current, update);
    }
    if (option?.state && !next.state && validIndianState(option.state)) {
      next.state = option.state;
      auto.current.state = option.state;
    }
    onChange(next);
    setActive(-1);
    setFocused(!option && suggestions.has(name) ? name : "");
  }

  function handleKey(event, name) {
    if (event.nativeEvent.isComposing) return;
    const count = options.length;
    if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      if (!focused || count) event.preventDefault();
      setFocused(name);
      if (count) setActive(i => event.key === "ArrowDown" ? (i+1)%count : (i < 1 ? count-1 : i-1));
    } else if (event.key === "Enter" && options[active]) {
      event.preventDefault();
      change(name, options[active].label, options[active]);
    } else if (event.key === "Escape") {
      setFocused("");
      setActive(-1);
    }
  }

  const pinMessage = invalidPin ? "Enter a valid six-digit Indian PIN code."
    : postal.pin === pin && postal.status ? postal.status : "Enter six digits to find your area.";
  return <div className="address-form">
    {fields.map(([name, label, autoComplete, type, maxLength]) => {
      const id = `${prefix}-${name}`;
      const error = errors[name];
      const isCombo = suggestions.has(name);
      const expanded = focused === name && options.length > 0 && suggestionPosition.height > 44;
      const inputMode = name === "pincode" ? "numeric" : name === "phone" ? "tel" : name === "email" ? "email" : undefined;
      const mismatchedState = name === "state" && state && rows.length &&
        !rows.some(row => row.state.toLowerCase() === state.toLowerCase().trim());
      const message = name === "pincode" ? pinMessage
        : name === "state" && invalidState ? "Choose an Indian state or union territory."
          : mismatchedState ? "Check that this state matches your PIN code." : "";
      return <div className={`field field-${name}${wide.has(name) ? " field-wide" : ""}${isCombo || name === "pincode" ? " gd-address-location" : ""}`}
        key={name} ref={node => {fieldRefs.current[name] = node;}}
        onBlur={event => {if (!event.currentTarget.contains(event.relatedTarget)) setFocused(current => current === name ? "" : current);}}>
        <label htmlFor={id}>{label}</label>
        {name === "pincode" && <span className="gd-address-country">India</span>}
        <div className="gd-address-input-wrap">
          <input id={id} name={name} type={type}
            role={isCombo ? "combobox" : undefined}
            aria-autocomplete={isCombo ? "list" : undefined}
            aria-expanded={isCombo ? expanded : undefined}
            aria-controls={expanded ? `${id}-suggestions` : undefined}
            aria-activedescendant={expanded && options[active] ? `${id}-option-${active}` : undefined}
            value={String(value[name] ?? "")} autoComplete={autoComplete}
            autoCapitalize={name === "email" ? "none" : undefined}
            autoCorrect={name === "email" ? "off" : undefined}
            required={!optional.has(name)}
            placeholder={name === "locality" ? (rows.length > 1 ? "Search or type" : "Optional") : name === "district" ? "Optional" : name === "city" ? "City or town" : undefined}
            maxLength={maxLength} inputMode={inputMode}
            pattern={name === "pincode" ? "[1-9][0-9]{5}" : undefined}
            aria-invalid={Boolean(error) || (name === "state" && invalidState) || (name === "pincode" && invalidPin)}
            aria-describedby={error ? `${id}-error` : message ? `${id}-hint` : undefined}
            onFocus={() => {if (isCombo) setFocused(name); setActive(-1);}}
            onChange={event => change(name, event.target.value)}
            onKeyDown={isCombo ? event => handleKey(event, name) : undefined}
            onInput={name === "state" ? event => event.currentTarget.setCustomValidity("") : undefined}
          />
          {(name === "state" || (name === "locality" && rows.length > 1)) && <ChevronDown size={16} strokeWidth={1.6} aria-hidden="true"/>}
          {name === "pincode" && <MapPin size={16} strokeWidth={1.6} aria-hidden="true"/>}
        </div>
        {expanded && <ul id={`${id}-suggestions`} className={`gd-address-suggestions${suggestionPosition.above ? " is-above" : ""}`}
          role="listbox" aria-label={label} style={{maxHeight: `${suggestionPosition.height}px`}}>
          {options.map((item, index) =>
            <li role="presentation" key={`${item.label}-${index}`}>
              <button type="button" tabIndex={-1} role="option" id={`${id}-option-${index}`}
                aria-selected={index === active}
                onPointerDown={event => event.preventDefault()}
                onClick={() => change(name, item.label, item)}>
                <span>{item.label}</span>{item.subtitle && <small>{item.subtitle}</small>}
              </button>
            </li>
          )}
        </ul>}
        {message && !error && <p className="gd-address-hint" id={`${id}-hint`} role="status">{message}</p>}
        {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
      </div>;
    })}
  </div>;
}
