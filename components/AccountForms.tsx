"use client";

import { changePasswordAction, createUserAction, updateUserAction, type FormState } from "@/app/actions";
import { useFormAction } from "./useFormAction";

function Result({ state }: { state: FormState }) {
  if (state?.error) return <span className="error-text" role="alert" style={{ margin: 0 }}>{state.error}</span>;
  if (state?.ok) return <span className="saved" role="status" key={state.at}>{state.ok}</span>;
  return null;
}

export interface AccountRow {
  email: string;
  name: string;
  role: "admin" | "user";
  lastLogin: string;
  isYou: boolean;
  isOwner: boolean;
}

/** One account. Mirrors the server's rules (assertMayChange in lib/auth.ts): nobody gets controls on the owner's row,
 *  only the owner gets them on admin rows, and only the owner sees the role picker. Your own row is always the owner's
 *  or an admin's, so it never has controls either. */
function AccountRowForm({ a, viewerIsOwner }: { a: AccountRow; viewerIsOwner: boolean }) {
  const { state, pending, onSubmit } = useFormAction(updateUserAction, null);
  const editable = !a.isOwner && (a.role === "user" || viewerIsOwner);
  const badge = a.isOwner ? "Owner" : a.role === "admin" ? "Admin" : null;
  let note: string | null = null;
  if (a.isOwner) note = a.isYou ? "Change your password under Your account." : "Only the owner can change this account.";
  else if (!editable) note = "Only the owner can change admin accounts.";
  return (
    <li className="account-row">
      <form onSubmit={onSubmit}>
        <input type="hidden" name="email" value={a.email} />
        <div className="account-row-main">
          <div style={{ minWidth: 0 }}>
            <div className="strong">
              {a.name} {badge ? <span className="pill" style={{ marginLeft: 4 }}>{badge}</span> : null}
              {a.isYou ? <span className="pill" style={{ marginLeft: 4 }}>You</span> : null}
            </div>
            <div className="small muted">{a.email} · {a.lastLogin}</div>
            {note ? <div className="small muted">{note}</div> : null}
          </div>
          {editable ? (
            <div className="actions">
              {viewerIsOwner ? (
                <>
                  <select key={`${a.role}-${state?.at ?? 0}`} name="role" defaultValue={a.role} aria-label={`Role for ${a.email}`}>
                    <option value="user">User</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button className="btn btn-sm" name="_intent" value="role" disabled={pending}>Save role</button>
                </>
              ) : null}
              <button
                className="btn btn-sm btn-danger"
                name="_intent"
                value="remove"
                formNoValidate
                disabled={pending}
                onClick={(e) => {
                  if (!confirm(`Remove ${a.email}? They won't be able to sign in.`)) e.preventDefault();
                }}
              >
                Remove
              </button>
            </div>
          ) : null}
        </div>
        {editable ? (
          <details className="disclosure" style={{ marginTop: 8 }}>
            <summary>Set a new password</summary>
            <div className="actions">
              <input name="password" type="password" autoComplete="new-password" minLength={10} placeholder="At least 10 characters" aria-label={`New password for ${a.email}`} />
              <button className="btn btn-sm" name="_intent" value="password" disabled={pending}>Set password</button>
            </div>
          </details>
        ) : null}
        <div style={{ marginTop: 6 }}><Result state={state} /></div>
      </form>
    </li>
  );
}

export function AccountList({ accounts, viewerIsOwner }: { accounts: AccountRow[]; viewerIsOwner: boolean }) {
  return (
    <ul className="account-list">
      {accounts.map((a) => (
        <AccountRowForm key={a.email} a={a} viewerIsOwner={viewerIsOwner} />
      ))}
    </ul>
  );
}

export function AddAccountForm({ canAddAdmins }: { canAddAdmins: boolean }) {
  const { state, pending, onSubmit } = useFormAction(createUserAction, null);
  return (
    <form onSubmit={onSubmit} key={state?.ok ? state.at : "new"}>
      <div className="settings-grid">
        <label className="field">
          Name
          <input name="name" required />
        </label>
        <label className="field">
          Email
          <input name="email" type="email" required autoComplete="off" />
        </label>
        <label className="field">
          Role
          <select name="role" defaultValue="user">
            <option value="user">User: can view everything</option>
            {canAddAdmins ? <option value="admin">Admin: can also change things</option> : null}
          </select>
        </label>
        <label className="field">
          Temporary password
          <input name="password" type="password" minLength={10} required autoComplete="new-password" placeholder="At least 10 characters" />
        </label>
      </div>
      <div className="settings-actions">
        <button className="btn btn-primary" disabled={pending}>{pending ? "Adding…" : "Add account"}</button>
        <Result state={state} />
      </div>
    </form>
  );
}

export function ChangePasswordForm() {
  const { state, pending, onSubmit } = useFormAction(changePasswordAction, null);
  return (
    <form onSubmit={onSubmit} key={state?.ok ? state.at : "pw"}>
      <div className="settings-grid">
        <label className="field">
          Current password
          <input name="current" type="password" autoComplete="current-password" required />
        </label>
        <span />
        <label className="field">
          New password
          <input name="next" type="password" autoComplete="new-password" minLength={10} required />
        </label>
        <label className="field">
          Repeat new password
          <input name="confirm" type="password" autoComplete="new-password" minLength={10} required />
        </label>
      </div>
      <div className="settings-actions">
        <button className="btn btn-primary" disabled={pending}>{pending ? "Changing…" : "Change password"}</button>
        <Result state={state} />
      </div>
    </form>
  );
}
