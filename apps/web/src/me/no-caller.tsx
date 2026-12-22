import { CopyButton } from "../components/copy-button.js";

export function NoCaller({
  sub,
  message,
  onRetry,
}: {
  readonly sub: string;
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <section className="me me-narrow" aria-labelledby="me-title">
      <h1 id="me-title">My access</h1>
      <div className="card">
        <h2>Not set up yet</h2>
        <p>{message}</p>
        <p className="field">Your user ID</p>
        <output className="secret">{sub}</output>
        <div className="card-actions">
          <CopyButton
            value={sub}
            label="Copy user ID"
            failed="Copy failed. Select the ID and copy it."
          />
          <button type="button" className="button" onClick={onRetry}>
            Check again
          </button>
        </div>
      </div>
    </section>
  );
}
