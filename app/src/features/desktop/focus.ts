/** Puts the cursor in the chat's text box once the Coach screen is showing. */
export function focusComposer() {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLTextAreaElement>('[data-testid="composer-input"]');
      field?.focus({ preventScroll: true });
      field?.setSelectionRange(field.value.length, field.value.length);
    }),
  );
}
