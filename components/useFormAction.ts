"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";

// Submits through useActionState without React's automatic form reset, so typed values survive an error.
export function useFormAction<S>(action: (prev: Awaited<S>, form: FormData) => Promise<S>, initial: Awaited<S>) {
  const [state, dispatch, pending] = useActionState(action, initial);
  const [intent, setIntent] = useState<string | null>(null);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const form = new FormData(e.currentTarget, submitter);
    setIntent(submitter?.value ?? null);
    startTransition(() => dispatch(form));
  };
  return { state, pending, intent, onSubmit };
}
