/** Visual marker for required fields. Screen readers get `required` on the input. */
export function RequiredMark() {
  return (
    <span className="text-destructive" aria-hidden="true">
      {" *"}
    </span>
  );
}
