import { useState, useEffect } from "react";
const labels = {discovery_opened:"Opened discovery",category_selected:"Selected a category",brand_selected:"Selected a brand",
  need_selected:"Selected a need",workout_selected:"Selected a workout",refinement_applied:"Applied a refinement",
  refinement_removed:"Removed a refinement",search_submitted:"Submitted a search",search_no_results:"Searches with no matching product",price_filter_selected:"Selected a price range",product_viewed:"Viewed a product",
  wishlist_added:"Added to wishlist",cart_added:"Added to bag",checkout_started:"Started checkout"};
export default function AdminShoppingInsights({token}) {
  const [period,setPeriod] = useState("30"), [state,setState] = useState({}), [retry,setRetry] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    setState({});
    const base = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/,"");
    fetch(base+"/marketing/admin/shopping-insights?days="+period,{headers:{Authorization:"Bearer "+token},
      cache:"no-store",signal:controller.signal}).then(async response=>{
      if (!response.ok) throw Error();
      const data = await response.json(); if (!controller.signal.aborted) setState({report:data.result});
    }).catch(()=>{if (!controller.signal.aborted) setState({error:true});});
    return ()=>controller.abort();
  },[token,period,retry]);
  const report = state.report;
  return <section className="gd-admin-panel"><h2>Shopping interests</h2>
    <label>Reporting period <select value={period} onChange={e=>setPeriod(e.target.value)}>{[7,30,90].map(n=><option value={n} key={n}>{n} days</option>)}</select></label>
    {state.error ? <p role="alert">Couldn’t load shopping insights. <button onClick={()=>setRetry(n=>n+1)}>Retry</button></p> :
      !report ? <p role="status">Loading insights…</p> : !report.visitors ? <p>Insufficient data. No consented shopping activity in this period.</p> :
      <><p>{report.visitors} observed visitors with shopping analytics permission. {report.grantedSubjects} current grant records.</p>
        {report.viewedPriceBands?.length > 0 && <div><h3>Price ranges of products viewed</h3>
          <p>Based on catalogue prices at the time of each view.</p>
          <ul>{report.viewedPriceBands.map(row => <li key={row._id}>{
            ({"under-500":"Under ₹500","500-to-under-1000":"₹500 to under ₹1,000","1000-to-under-2500":"₹1,000 to under ₹2,500","2500-and-above":"₹2,500 and above"})[row._id]
          } · {row.count}</li>)}</ul></div>}
        {report.priceFilters?.length > 0 && <div><h3>Explicit price filters</h3><ul>{report.priceFilters.map(row =>
          <li key={JSON.stringify(row._id)}>₹{row._id.min} {row._id.max == null ? "and above" : "to ₹"+row._id.max} · {row.count}</li>)}</ul></div>}
        {report.accounts && <div><h3>Signed-in account exclusions and orders</h3>
          <p>Across {report.accounts.observedAccounts} observed accounts in this period.</p>
          <ul>{[["viewWithoutOrder","Viewed a product without an order"],["cartWithoutOrder","Added to bag without an order"],
            ["wishlistWithoutOrder","Saved to wishlist without an order"],["checkoutWithoutOrder","Started checkout without an order"],
            ["purchasers","Verified purchasers to exclude"],["orders","Active orders"],["cancelled","Cancelled orders"]]
            .map(([key,label])=><li key={key}>{label} · {report.accounts[key]}</li>)}</ul>
          <p>Collected ₹{(report.accounts.collectedPaise/100).toLocaleString("en-IN")} · Refunded ₹{(report.accounts.refundedPaise/100).toLocaleString("en-IN")}</p>
          <p>Reconciled INR amounts on orders created during the selected period after permission was granted.</p>
        </div>}
        {[["events","Shopping actions"],["funnel","Visitors at each shopping step"],["categories","Most-viewed categories"],
          ["products","Most-viewed products"],["choices","Needs, workouts and refinements"],["repeatedCategories","Categories viewed in multiple sessions"]]
          .map(([key,title])=>report[key]?.length ? <div key={key}><h3>{title}</h3><ul>{report[key].map(row=>
            <li key={row._id}>{row.label || labels[row._id] || String(row._id).replaceAll("-"," ")} · {row.count}</li>)}</ul></div> : null)}</>}
  </section>;
}

export function AdminAdvertisingDiagnostics({token}) {
  const [opened,setOpened] = useState(false), [state,setState] = useState({});
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    if (!opened) return;
    const controller = new AbortController();
    const base = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/,"");
    setState({});
    fetch(base+"/marketing/admin/diagnostics",{headers:{Authorization:"Bearer "+token},cache:"no-store",signal:controller.signal})
      .then(async r=>{if(!r.ok) throw Error();const data=await r.json();if(!controller.signal.aborted)setState({data:data.diagnostics});})
      .catch(()=>{if(!controller.signal.aborted)setState({error:true});});
    return ()=>controller.abort();
  },[opened,token,retry]);
  const diagnostics=state.data;
  return <section className="gd-admin-panel"><h2>Meta delivery</h2>
    <button type="button" aria-expanded={opened} onClick={()=>setOpened(!opened)}>{opened ? "Close diagnostics" : "View diagnostics"}</button>
    {opened && (state.error ? <p role="alert">Couldn’t load diagnostics. <button onClick={()=>setRetry(n=>n+1)}>Retry</button></p> :
      !diagnostics ? <p role="status">Loading delivery results…</p> :
      <><p>{diagnostics.configuration.testMode ? "Test mode" : "Live mode"} · Past seven days</p>
        {diagnostics.eventCounts.length ? <ul>{diagnostics.eventCounts.map(row=>
          <li key={row.eventName+row.state}>{row.eventName} · {row.state} · {row.count}</li>)}</ul> : <p>No events recorded for this dataset and mode.</p>}
        <p>Catalogue feed · {diagnostics.catalog.rowCount} rows · {diagnostics.catalog.available ? "available" : "unavailable"}</p>
        {diagnostics.catalog.lastError && <p>Catalogue error · {diagnostics.catalog.lastError}</p>}
        {diagnostics.worker.lastError && <p>Worker error · {diagnostics.worker.lastError}</p>}
      </>)}
  </section>;
}
