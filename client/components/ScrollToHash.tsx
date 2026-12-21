import { useEffect } from "react";

/** Scrolls to the element with this id when the URL asks for it (e.g. /settings#your-account). Needed because the
 *  browser looks for the anchor when the URL loads, before the page's data has arrived and the element exists. */
export function ScrollToHash({ id }: { id: string }) {
  useEffect(() => {
    if (location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView();
  }, [id]);
  return null;
}
