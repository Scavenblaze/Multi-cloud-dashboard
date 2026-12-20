"use client";

import { useEffect } from "react";

/** Scrolls to the element with this id when the URL asks for it (e.g. /settings#your-account). Needed because the
 *  browser and Next.js look for the anchor before a streamed page's content has arrived. */
export function ScrollToHash({ id }: { id: string }) {
  useEffect(() => {
    if (location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView();
  }, [id]);
  return null;
}
