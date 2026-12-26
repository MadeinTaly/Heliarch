// The round button over a preview: the whole tank, or the view from in the water. Terrariums have only the first.
export function lookButton(button, t) {
  let view = null, inside = false;
  const show = () => { button.hidden = !view?.wet; button.title = button.ariaLabel = t(inside ? 'See the whole tank' : 'See it from in the water'); button.ariaPressed = String(inside); };
  button.type = 'button'; button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12c5-7 15-7 20 0-5 7-15 7-20 0z"/><circle cx="12" cy="12" r="3"/></svg>';
  button.onclick = () => { inside = !inside; view.setInside(inside); show(); }; show();
  return (next) => { view = next; show(); };
}
