import { lazy, Suspense } from "react";

const ProductOptions = lazy(() => import("./ProductOptions.jsx"));

export default function QuickAddOptions(props) {
  return <Suspense fallback={<p role="status">Loading purchase options…</p>}>
    <ProductOptions {...props} />
  </Suspense>;
}
