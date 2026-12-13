// The server is authoritative for candidate selection and sign-off. Derive only
// what the action will do from its latest preview, including a zero-ready queue.
export function publicationAction(plan, form, selected = [], approval = "") {
  const count = selected.length || plan?.candidates || 0;
  const waiting =
    plan?.rows.filter((row) => !row.published && row.issues.length).length || 0;
  const releasing = !!(
    form.autoPublish &&
    form.releaseWhenReady &&
    !selected.length
  );
  const authorized =
    !plan?.liveChange || (!!plan?.token && approval === plan.token);
  const submit = !!(
    plan?.token &&
    authorized &&
    (count || (waiting && releasing))
  );
  const label = selected.length
    ? `Publish selected (${count})`
    : count
      ? `Fix & Publish Remaining Products (${count})`
      : "Fix & Publish Remaining Products";
  return { count, waiting, submit, releasing, label };
}
